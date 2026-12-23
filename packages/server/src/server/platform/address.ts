import { renameSync, writeFileSync } from 'node:fs'
import { config } from './config.ts'
import { HttpError } from './http-error.ts'
import { settings } from './settings.ts'
import { orgScope } from './org-scope.ts'

const UPSTREAM = `encode zstd gzip\n\treverse_proxy openhut:${config.port} {\n\t\tlb_try_duration 180s\n\t\tlb_try_interval 250ms\n\t}`

export const publicAddress = (): string => config.cloud ? `${config.cloud}/${orgScope.slugOf(orgScope.current())}` : settings.address() || `http://127.0.0.1:${config.port}`

export const stableAddress = (): string => config.cloud ? `${config.cloud}/${orgScope.current()}` : publicAddress()

export const basePath = (): string => new URL(publicAddress()).pathname.replace(/\/+$/, '')

export const sitePath = (path: string): string => `${basePath()}${path}`

export const cookieName = (name: string): string => basePath() ? `${name}_${basePath().slice(1).replace(/[^a-z0-9]+/gi, '_')}` : name

export const addressOf = (url: string): string => {
  const parsed = new URL(url)
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`
}

export const servedByProxy = (address = settings.address()): boolean => config.behindProxy || Boolean(address && new URL(address).port)

export function checkAddress(url: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : undefined
  if (parsed?.protocol !== 'https:' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(parsed.hostname) || /^[\d.]+$/.test(parsed.hostname)) {
    throw new HttpError(400, 'Enter the HTTPS address people will open, like https://bots.example.com. Its DNS must point at this server, or add the port your own HTTPS proxy serves it on, like https://box.tailnet.ts.net:8443.', { param: 'address' })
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
  writeFileSync(`${config.caddyfile}.next`, caddyfile(settings.address()))
  renameSync(`${config.caddyfile}.next`, config.caddyfile)
}

export function caddyfile(address: string | undefined): string {
  const local = `:${config.port} {\n\t${UPSTREAM}\n}\n`
  if (config.behindProxy) return `{\n\tauto_https off\n}\n\n${local}`
  if (!address || servedByProxy(address)) return `{\n\tauto_https off\n}\n\n:80 {\n\t${UPSTREAM}\n}\n\n${local}`
  return `${new URL(address).host} {\n\t${UPSTREAM}\n}\n\n${local}`
}
