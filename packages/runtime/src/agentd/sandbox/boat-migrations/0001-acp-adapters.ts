import { readFileSync } from 'node:fs'
import type { Migration } from './index.ts'

const CLAUDE = { version: '2.1.311', x64: '86dc1fcc69498159eaf15f446613e847010f9036bfbbdffd4c49350be8489ada', arm64: '2e2496c9a8065df93acb0fca2d341f59a6b8777649b2e025ab8c9bcd5eef61f3' }
const CODEX_ACP = { version: '0.16.0', x64: 'c6ce736412e926e72211b64dc7a65234bd2a09af61de2ff35a98f8d2ca7a42d17e2f83b0ffbab31dd0736e81a11dd733d63acb79d7d97911430361258fc4cb30', arm64: 'f0769919654f56cd4deb2a8898b08a96795c61361cf41302121695264d0e37d972a1f84af663810401d09dd282e1272aab924b5074083b26fcfa3c0751ede149' }
const CLAUDE_ACP = ['package.json', 'package-lock.json'].map((name) => [name, readFileSync(new URL(`../../../../../../install/claude-agent-acp/${name}`, import.meta.url)).toString('base64')] as const)

export const acpAdapters: Migration = {
  id: '0001-acp-adapters',
  description: 'Install claude, claude-agent-acp and codex-acp for the ACP harnesses',
  needed: (spec) => spec.labels['openhut.harness'] !== 'hermes',
  script: [
    `[ "$(cat $ROOT/opt/openhut-adapters 2>/dev/null)" != 4659120c53ec ] || exit 0 # installed by 0.6.1264's launch`,
    `case $(uname -m) in x86_64) N=x64 C=${CLAUDE.x64} X=${CODEX_ACP.x64} ;; *) N=arm64 C=${CLAUDE.arm64} X=${CODEX_ACP.arm64} ;; esac`,
    `curl -fsSL --retry 4 --retry-all-errors "https://downloads.claude.ai/claude-code-releases/${CLAUDE.version}/linux-$N/claude" -o /tmp/claude`,
    `printf '%s  %s\\n' "$C" /tmp/claude | sha256sum -c - >/dev/null && install -D -m 755 /tmp/claude $ROOT/usr/local/bin/claude && rm -f /tmp/claude`,
    `curl -fsSL --retry 4 --retry-all-errors "https://registry.npmjs.org/@zed-industries/codex-acp-linux-$N/-/codex-acp-linux-$N-${CODEX_ACP.version}.tgz" -o /tmp/codex-acp.tgz`,
    `printf '%s  %s\\n' "$X" /tmp/codex-acp.tgz | sha512sum -c - >/dev/null`,
    `tar -xzf /tmp/codex-acp.tgz -C /tmp package/bin/codex-acp && install -D -m 755 /tmp/package/bin/codex-acp $ROOT/opt/codex-acp/codex-acp && rm -rf /tmp/codex-acp.tgz /tmp/package`,
    `rm -rf $ROOT/opt/claude-agent-acp && mkdir -p $ROOT/opt/claude-agent-acp`,
    ...CLAUDE_ACP.map(([name, body]) => `echo ${body} | base64 -d > $ROOT/opt/claude-agent-acp/${name}`),
    `mountpoint -q $ROOT/proc || mount -t proc proc $ROOT/proc`,
    `mountpoint -q $ROOT/dev || mount --rbind /dev $ROOT/dev`,
    `chroot $ROOT sh -c 'cd /opt/claude-agent-acp && HOME=/tmp npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error >/dev/null && chmod -R a+rX /opt/claude-agent-acp && rm -rf /tmp/.npm'`,
  ],
}
