import { lookup as lookupAll, type LookupAddress, type LookupOptions } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { Agent, buildConnector } from 'undici'
import { BOT_API_PORT } from '@openhut/runtime/contract.ts'
import { config } from './config.ts'

export const BOTS_RANGE = '10.200.0.0'
export const botSubnet = (net: number): string => `10.200.${net}`
export const botApiUrl = (net: number): string => config.agentApi ?? `http://${botSubnet(net)}.2:${BOT_API_PORT}`

const BLOCKED = blockList()
const connector = buildConnector({ lookup: guardedLookup, timeout: 10_000 })
const guard = new Agent({ connect: guardedConnect, headersTimeout: 30_000, bodyTimeout: 60_000 })

export const refused = (ip: string): boolean => BLOCKED.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')

export async function checkedAddress(host: string): Promise<string> {
  const ip = isIP(host) ? host : (await lookup(host)).address
  if (refused(ip)) throw refusal(ip)
  return ip
}

export function guardedFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, dispatcher: guard } as RequestInit)
}

function guardedConnect(options: buildConnector.Options, callback: buildConnector.Callback): void {
  const host = options.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && refused(host)) return callback(refusal(host), null)
  connector(options, callback)
}

export function guardedLookup(hostname: string, options: LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void): void {
  lookupAll(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, [])
    const bad = addresses.find((each) => refused(each.address))
    if (bad) return callback(refusal(bad.address), [])
    if (options.all) return callback(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

function refusal(ip: string): Error {
  return new Error(`Refused address ${ip}: OpenHut never connects to this server, its bots or ${config.cloud ? 'private' : 'link-local'} addresses. Use the service's own address.`)
}

function blockList(): BlockList {
  const list = new BlockList()
  for (const [net, bits] of [['127.0.0.0', 8], ['0.0.0.0', 8], ['169.254.0.0', 16], [BOTS_RANGE, 16]] as const) list.addSubnet(net, bits, 'ipv4')
  for (const [net, bits] of [['::1', 128], ['::', 128], ['fe80::', 10]] as const) list.addSubnet(net, bits, 'ipv6')
  if (!config.cloud) return list
  for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]] as const) list.addSubnet(net, bits, 'ipv4')
  list.addSubnet('fc00::', 7, 'ipv6')
  return list
}
