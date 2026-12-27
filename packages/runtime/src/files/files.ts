import { GUEST, home, scratchSpec } from '../host.ts'
import type { BotFile, BotFiles, Runner } from '../computers/computer.ts'
import { botHome, skillsFound } from './home.ts'

export { MAX_FILE_BASE64 } from './uploads.ts'
export type { Kind } from './home.ts'
export const kindOf = botHome.kindOf

type Run = Runner

// Boat retains only the last 8 MiB of command output. Leave room for base64 and the file stamp.
const PIECE = 4 << 20
const READ = 'f=$1; [ -f "$f" ] && [ ! -L "$f" ] || exit 3; stamp=$(stat -c "%s %i %y" "$f") || exit 3; [ "${stamp%% *}" -le "$2" ] || exit 4; echo "$stamp"; dd if="$f" bs="$3" skip="$4" count=1 status=none | base64 -w0'
const WRITE = 'set -e; mkdir -p "$(dirname "$1")"; base64 -d > "$1.part"; mv -f "$1.part" "$1"'
const STAT = 'for f; do [ -f "$f" ] && [ ! -L "$f" ] && printf "%s %s\\n" "$(stat -c %s "$f")" "$f"; done; true'
const SKILLS = 'cd "$1" 2>/dev/null || exit 0; find . -mindepth 2 -maxdepth 4 -type f -name SKILL.md | sort | head -n 900 | while IFS= read -r f; do printf "%s %s\\n" "${f#./}" "$(head -c 4096 "$f" | base64 -w0)"; done; [ -f .bundled_manifest ] && [ ! -L .bundled_manifest ] && printf "M %s\\n" "$(head -c 64000 .bundled_manifest | base64 -w0)"; true'

// The bot's home is a folder on this disk. A skill folder is deleted from inside a computer, as the bot, so root never walks it.
export function hostFiles(run: Run): BotFiles {
  return {
    skills: async (id) => botHome.skills(id),
    read: async (file) => botHome.read(file),
    write: async (file) => botHome.write(file),
    stat: async (files) => botHome.stat(files),
    async delete({ id, paths }) {
      const uploads = paths.filter((path) => botHome.kindOf(path) === 'upload')
      const rest = paths.filter((path) => !uploads.includes(path))
      const removed = uploads.length ? botHome.removeUploads({ id, paths: uploads }) : []
      for (const path of rest) await removeInside({ run, id, path })
      return [...removed, ...rest]
    },
  }
}

// The bot's home lives in its own computer. Files from before that are still on this disk, so a read or a lookup that finds nothing tries there.
export function computerFiles(run: Run): BotFiles {
  return {
    async skills(id) {
      const { code, stdout } = await script({ run, id, body: SKILLS, args: [`${GUEST}/skills`] })
      if (code !== 0) throw new Error(`couldn't list skills (exit ${code})`)
      let manifest = ''
      const heads = stdout.split('\n').flatMap((line) => {
        const at = line.lastIndexOf(' ')
        if (at <= 0) return []
        const body = Buffer.from(line.slice(at + 1), 'base64').toString('utf8')
        if (line.slice(0, at) === 'M') { manifest = body; return [] }
        return [{ file: line.slice(0, at), head: body }]
      })
      return skillsFound({ heads, manifest })
    },
    async read({ id, path }) {
      const limit = botHome.limitOf(path)
      const pieces: Buffer[] = []
      let stamp: string | undefined
      for (let offset = 0; ; offset += PIECE) {
        const { code, stdout } = await script({ run, id, body: READ, args: [`${GUEST}/${path}`, String(limit), String(PIECE), String(pieces.length)] })
        if (code === 3 && !offset) return botHome.read({ id, path })
        if (code === 4) throw new Error(`that file is over ${limit >> 20} MB`)
        if (code !== 0) throw new Error(`couldn't read ${path} (exit ${code})`)
        const newline = stdout.indexOf('\n')
        const current = stdout.slice(0, newline)
        const size = Number(current.split(' ')[0])
        const bytes = Buffer.from(stdout.slice(newline + 1), 'base64')
        if (newline < 1 || !Number.isSafeInteger(size) || size > limit || bytes.length !== Math.min(PIECE, size - offset) || (stamp !== undefined && stamp !== current)) {
          throw new Error(`incomplete or changed file: ${path}`)
        }
        if (offset + bytes.length === size) return offset ? Buffer.concat([...pieces, bytes], size) : bytes
        stamp = current
        pieces.push(bytes)
      }
    },
    async write({ id, path, body }) {
      if (!body.length || body.length > botHome.limitOf(path)) throw new Error('missing or oversized file')
      const { code } = await script({ run, id, body: WRITE, args: [`${GUEST}/${path}`], input: body.toString('base64') })
      if (code !== 0) throw new Error(`couldn't save ${path} (exit ${code})`)
      return path
    },
    async stat({ id, paths }) {
      if (!paths.length) return []
      const { stdout } = await script({ run, id, body: STAT, args: paths.map((path) => `${GUEST}/${path}`) })
      const inBox = stdout.split('\n').flatMap((line): BotFile[] => {
        const at = line.indexOf(' ')
        const size = Number(line.slice(0, at))
        return at > 0 && Number.isFinite(size) ? [{ path: line.slice(at + 1 + GUEST.length + 1), size }] : []
      })
      const found = new Set(inBox.map((file) => file.path))
      return [...inBox, ...botHome.stat({ id, paths: paths.filter((path) => !found.has(path)) })]
    },
    async delete({ id, paths }) {
      for (const path of paths) await removeInside({ run, id, path })
      return paths
    },
  }
}

async function removeInside({ run, id, path }: { run: Run; id: string; path: string }): Promise<void> {
  const { code } = await run({ spec: guestSpec(id, 'rm'), command: ['-rf', '--', `${GUEST}/${path}`] })
  if (code !== 0) throw new Error(`couldn't delete ${path} (rm exited with ${code})`)
}

function script({ run, id, body, args, input }: { run: Run; id: string; body: string; args: string[]; input?: string }) {
  return run({ spec: guestSpec(id, 'sh'), command: ['-c', body, 'sh', ...args], input })
}

function guestSpec(id: string, entrypoint: string) {
  return { ...scratchSpec({ id, mounts: [{ host: home(id), guest: GUEST, readOnly: false }], tmpfs: [] }), entrypoint, command: [] }
}
