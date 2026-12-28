import { randomBytes } from 'node:crypto'
import { fileInHome } from '@openhut/common/threads/thread.ts'
import { agentd } from '../../computers/runtime.ts'
import { bot } from '../../core/bot.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { quoted } from '../coders/adapter.ts'
import { cleanPath, MAX_BYTES, MAX_FILES, tooBig, tooMany } from './service.ts'

type Place = { botId: string; threadId?: string; path: string }
type HomeFile = { path: string; body: Buffer }
const MISSING = 3
const LINK = 4
const MANY = 5
const BIG = 6
const FULL = 7
const NO_LINK = `[ "$(realpath "$p")" = "$(pwd -P)/\${p#./}" ] || { echo "$p"; exit ${LINK}; }`

const pack = () => `[ -e "$p" ] || exit ${MISSING}
${NO_LINK}
mkdir -p .openhut && find "$p" \\( -name '.*' -o -name node_modules \\) -prune -o \\( -type f -o -type l \\) -print > "$out.list" || exit 1
[ "$(wc -l < "$out.list")" -le ${MAX_FILES} ] || exit ${MANY}
left=${MAX_BYTES}
while IFS= read -r f; do
  case "$f" in "$p"|"$p"/*) ;; *) echo 'A name in it has a line break.' >&2; exit 1 ;; esac
  [ ! -L "$f" ] || { echo "$f" >&2; exit ${LINK}; }
  size=$(wc -c < "$f") || exit 1
  left=$((left - size))
  [ "$left" -ge 0 ] || exit ${BIG}
  printf '%s %s\\n' $((size)) "$f"
  head -c $((size)) "$f"
done < "$out.list" > "$out"`

export const isHidden = (path: string): boolean => path.split('/').some((part) => part.startsWith('.') || part === 'node_modules')

export async function filesFrom({ path, ...at }: Place): Promise<{ folder: boolean; files: HomeFile[] }> {
  const inside = inHome(path)
  const out = `.openhut/publish-${randomBytes(8).toString('hex')}`
  try {
    await run({ ...at, path, command: `p=${quoted(inside)}; out=${out}\n${pack()}` })
    const packed = await bot.content.read(at.botId, { kind: 'file', name: out })
    const files = packed ? unpack(packed) : []
    if (!files.length) throw new HttpError(400, `${path} has no files to publish.`, { param: 'from' })
    const folder = files[0]!.path !== inside
    return { folder, files: files.map((file) => ({ path: cleanPath(file.path.slice(folder ? inside.length + 1 : inside.lastIndexOf('/') + 1)), body: file.body })) }
  } finally {
    await agentd.exec({ id: at.botId, command: `rm -f ${out} ${out}.list` }).catch(() => undefined)
  }
}

export async function filesTo({ path, files, ...at }: Place & { files: HomeFile[] }): Promise<void> {
  const name = `openhut-${randomBytes(8).toString('hex')}.sh`
  const lines = files.map((file) => `f="$p"/${quoted(file.path)}; mkdir -p "$(dirname "$f")"; base64 -d > "$f" <<'END'\n${file.body.toString('base64')}\nEND`)
  const p = `p=${quoted(inHome(path))}`
  await run({ ...at, path, command: `${p}\n[ -z "$(ls -A "$p" 2>/dev/null)" ] || exit ${FULL}\nmkdir -p "$p" && ${NO_LINK}` })
  await bot.content.write({ id: at.botId, ref: { kind: 'upload', name }, body: ['set -e', p, ...lines].join('\n') })
  await run({ ...at, path, command: `sh uploads/${name}; code=$?; rm -f uploads/${name}; exit $code` })
}

async function run({ botId, threadId, path, command }: Place & { command: string }): Promise<void> {
  const { shell } = await import('../../loop/library.ts')
  const { code, output, timedOut } = await shell({ org: orgScope.current(), botId, threadId, command })
  const last = output.trim().split('\n').at(-1) ?? ''
  if (code === MISSING) throw new HttpError(404, `There’s no ${path} on your computer.`, { param: 'from' })
  if (code === LINK) throw new HttpError(400, `${last.replace('.', '~')} is a link. Put the real file there and try again.`)
  if (code === MANY) throw tooMany()
  if (code === BIG) throw tooBig()
  if (code === FULL) throw new HttpError(409, `${path} already has files. Pick a new folder.`, { param: 'to' })
  if (code !== 0 || timedOut) throw new HttpError(502, `Your computer couldn’t do that with ${path}. ${last}`)
}

function inHome(path: string): string {
  const inside = fileInHome((/^[~/]/.test(path) ? path : `~/${path}`).split('/').filter((part, index) => !index || (part && part !== '.')).join('/'))
  if (!inside || isHidden(inside)) throw new HttpError(400, `${path} isn’t a file or folder you can use here. Pick one in your home that isn’t hidden, like ~/launch-checklist.`)
  return `./${inside}`
}

function unpack(packed: Buffer): HomeFile[] {
  const files: HomeFile[] = []
  for (let at = 0; at < packed.length;) {
    const start = packed.indexOf('\n', at) + 1
    const [, size = '', path = ''] = /^(\d+) (.+)$/.exec(packed.toString('utf8', at, start - 1)) ?? []
    const end = start + Number(size)
    if (!path || end > packed.length) throw new HttpError(409, 'Those files changed while they were read. Try again.')
    files.push({ path, body: packed.subarray(start, end) })
    at = end
  }
  return files
}
