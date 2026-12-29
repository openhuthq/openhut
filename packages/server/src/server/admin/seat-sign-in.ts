import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync } from 'node:fs'
import { chmod, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SeatSignIn } from '@openhut/common/admin/admin.ts'
import { config } from '../platform/config.ts'
import { log } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { newToken } from '../platform/secrets.ts'

const OPEN_MS = 10 * 60_000
const PROMPT_MS = 30_000
const TOKEN_MS = 120_000
const DOWNLOAD_MS = 120_000
const ENTER_AFTER_MS = 500
const LINK = /\x1b\]8;[^;]*;(https:\/\/claude\.(?:com|ai)\/[^\x1b\x07\s]*oauth\/authorize\?[^\x1b\x07\s]+)/
const TOKEN = /sk-ant-oat01-[\w-]{20,}/
const FAILED = /OAuth error[^\n]*|wasn't accepted[^\n]*/i
const SPARE_BYTES = 1.5 * 1024 ** 3
const MAC_PTY = 'log_user 1; set timeout -1; fconfigure stdin -blocking 0 -translation binary; spawn -noecho sh -c $env(OPENHUT_RUN); fileevent stdin readable { set d [read stdin]; if {[eof stdin]} { exit 0 }; send -- $d }; expect eof'
const open = new Map<string, OpenSignIn>()

export const seatSignIn = {
  async start(): Promise<SeatSignIn> {
    const bin = await claudeHost()
    const dir = mkdtempSync(join(tmpdir(), 'openhut-seat-'))
    const run = `stty cols 4000 rows 60; exec '${bin}' setup-token`
    const env = { PATH: config.path, HOME: dir, CLAUDE_CONFIG_DIR: dir, BROWSER: '/bin/true', TERM: 'xterm-256color', DISABLE_AUTOUPDATER: '1' }
    const proc = terminal({ dir, env, run })
    for (const id of [...open.keys()].slice(0, Math.max(0, open.size - roomFor() + 1))) close(id)
    const signIn: OpenSignIn = { id: newToken('seat'), proc, dir, out: '', state: '' }
    proc.stdout.on('data', (chunk: Buffer) => { signIn.out += chunk.toString('utf8') })
    proc.stderr.on('data', (chunk: Buffer) => { signIn.out += chunk.toString('utf8') })
    proc.on('exit', () => close(signIn.id))
    proc.on('error', (error) => {
      signIn.out += `\n${error.message}`
      close(signIn.id)
    })
    open.set(signIn.id, signIn)
    setTimeout(() => close(signIn.id), OPEN_MS).unref()
    const url = await waitFor({ signIn, ms: PROMPT_MS, find: (out) => signInLink(out) })
    if (!url) {
      log.warn({ event: 'seat.sign_in_failed', step: 'link', output: plain(signIn.out).slice(-500) })
      close(signIn.id)
      throw new HttpError(503, 'Couldn\'t start the Claude sign-in. Try again in a minute.')
    }
    signIn.state = stateOf(url)
    return { id: signIn.id, object: 'seat_sign_in', status: 'open', url }
  },

  async complete({ id, code }: { id: string; code: string }): Promise<string> {
    const signIn = signInFor({ id, code })
    if (!signIn) throw new HttpError(404, 'That sign-in timed out. Start again to get a new code.')
    const before = signIn.out.length
    signIn.proc.stdin.write(code.trim())
    await new Promise((resolve) => setTimeout(resolve, ENTER_AFTER_MS))
    signIn.proc.stdin.write('\r')
    const token = await waitFor({ signIn, ms: TOKEN_MS, find: (out) => seatToken(out.slice(before)) ?? (FAILED.test(plain(out.slice(before))) ? 'failed' : undefined) })
    const said = plain(signIn.out.slice(before)).replace(TOKEN, '[token]').replace(/\*{6,}/g, '[code]')
    close(signIn.id)
    if (token && token !== 'failed') {
      log.info({ event: 'seat.signed_in' })
      return token
    }
    log.warn({ event: 'seat.sign_in_failed', step: 'code', output: said.slice(-2000) })
    throw new HttpError(400, refusal(said), { param: 'code' })
  },
}

// Every open sign-in is a running Claude, about 250 MB. On Cloud all teams share them, and one too many ends the oldest.
export const roomFor = (free = freemem()): number => free > SPARE_BYTES ? 20 : 3

export async function claudeHost(download = config.claudeHostDownload, dir = join(config.dataDir, 'bin')): Promise<string> {
  if (!download) return config.claudeHostBin
  const bin = join(dir, `claude-${download.sha256}`)
  if (existsSync(bin)) return bin
  const body = await fetch(download.url, { signal: AbortSignal.timeout(DOWNLOAD_MS) }).then(async (res) => res.ok ? Buffer.from(await res.arrayBuffer()) : undefined).catch(() => undefined)
  if (!body || createHash('sha256').update(body).digest('hex') !== download.sha256) {
    log.warn({ event: 'seat.download_failed', url: download.url })
    throw new HttpError(503, 'Couldn\'t download Claude for the sign-in. Try again in a minute.')
  }
  await mkdir(dir, { recursive: true })
  for (const old of await readdir(dir)) if (old.startsWith('claude-')) await rm(join(dir, old), { force: true })
  await writeFile(`${bin}.part`, body)
  await chmod(`${bin}.part`, 0o755)
  await rename(`${bin}.part`, bin)
  return bin
}

function terminal({ dir, env, run }: { dir: string; env: Record<string, string>; run: string }): ChildProcessWithoutNullStreams {
  if (process.platform === 'darwin') return spawn('/usr/bin/expect', ['-c', MAC_PTY], { cwd: dir, env: { ...env, OPENHUT_RUN: run } })
  return spawn('script', ['-qfec', run, '/dev/null'], { cwd: dir, env })
}

function signInFor({ id, code }: { id: string; code: string }): OpenSignIn | undefined {
  const state = code.trim().split('#')[1]
  return [...open.values()].find((signIn) => state && signIn.state === state) ?? open.get(id)
}

export function refusal(said: string): string {
  const reason = FAILED.exec(said)?.[0]?.replace(/Press Enter to retry\.?/, '').trim()
  if (!reason) return 'Claude didn\'t answer. Start again to get a new code.'
  if (/code|accepted/i.test(reason)) return 'Claude didn\'t accept that code. It may be incomplete, expired or already used. Start again to get a new one.'
  return `Claude said: ${reason.replace(/^OAuth error:\s*/i, '').replace(/\.$/, '')}. Start again to get a new code.`
}

export const stateOf = (url: string): string => new URL(url).searchParams.get('state') ?? ''

export const signInLink = (out: string): string | undefined => LINK.exec(out)?.[1]

export const seatToken = (out: string): string | undefined => TOKEN.exec(plain(out))?.[0]

const plain = (out: string): string => out.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, '').replace(/\r/g, '')

function waitFor({ signIn, ms, find }: { signIn: OpenSignIn; ms: number; find: (out: string) => string | undefined }): Promise<string | undefined> {
  return new Promise((resolve) => {
    const check = () => {
      const found = find(signIn.out)
      if (found) done(found)
    }
    const done = (value: string | undefined) => {
      clearTimeout(timer)
      signIn.proc.stdout.off('data', check)
      signIn.proc.off('exit', exited)
      signIn.proc.off('error', exited)
      resolve(value)
    }
    const exited = () => done(find(signIn.out))
    const timer = setTimeout(() => done(undefined), ms)
    signIn.proc.stdout.on('data', check)
    signIn.proc.on('exit', exited)
    signIn.proc.on('error', exited)
    check()
  })
}

function close(id: string): void {
  const signIn = open.get(id)
  if (!signIn) return
  open.delete(id)
  signIn.proc.kill()
  rm(signIn.dir, { recursive: true, force: true, maxRetries: 20 }).catch((error: Error) => log.warn({ event: 'seat.cleanup_failed', error: error.message }))
}

type OpenSignIn = { id: string; proc: ChildProcessWithoutNullStreams; dir: string; out: string; state: string }
