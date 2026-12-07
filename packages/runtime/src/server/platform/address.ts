import { renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { settings } from './settings.ts'
import { orgScope } from './org-scope.ts'

const UPSTREAM = `reverse_proxy 127.0.0.1:${config.port}`

export const publicAddress = (): string => config.cloud ? `${config.cloud}/${orgScope.slugOf(orgScope.current())}` : settings.address() || `http://127.0.0.1:${config.port}`

export const stableAddress = (): string => config.cloud ? `${config.cloud}/${orgScope.current()}` : publicAddress()

export const basePath = (): string => new URL(publicAddress()).pathname.replace(/\/+$/, '')

export const sitePath = (path: string): string => `${basePath()}${path}`

export const cookieName = (name: string): string => basePath() ? `${name}_${basePath().slice(1).replace(/[^a-z0-9]+/gi, '_')}` : name

export const addressOf = (url: string): string => {
  const parsed = new URL(url)
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`
}

export function checkAddress(url: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : undefined
  if (parsed?.protocol !== 'https:' || parsed.port || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(parsed.hostname) || /^[\d.]+$/.test(parsed.hostname)) {
    throw new HttpError(400, 'Enter the HTTPS address people will open, like https://agents.example.com. Its DNS must point at this server.', { param: 'address' })
  }
  return parsed.origin
}

export async function clearAddress(): Promise<void> {
  await settings.setAddress('')
  writeCaddyfile()
}

export async function saveAddress(origin: string): Promise<void> {
  await settings.setAddress(origin)
  writeCaddyfile()
}

export function writeCaddyfile(): void {
  const path = join(config.dataDir, 'Caddyfile')
  writeFileSync(`${path}.next`, caddyfile(settings.address()))
  renameSync(`${path}.next`, path)
}

export function caddyfile(address: string | undefined): string {
  if (!address) return `{\n\tauto_https off\n}\n\n:80 {\n\t${UPSTREAM}\n}\n`
  return `${new URL(address).host} {\n\t${UPSTREAM}\n}\n`
}
