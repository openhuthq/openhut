import { isBrand, type BrandName } from '../config/brand-icons.ts'

export type LinkRef = { brand: BrandName | undefined; label: string }

export function linkRef(href: string): LinkRef | undefined {
  if (!URL.canParse(href) || !/^https?:/.test(href)) return undefined
  const url = new URL(href)
  const host = url.hostname.replace(/^www\./, '')
  const parts = url.pathname.split('/').filter(Boolean)
  const brand = host.endsWith('google.com') ? googleBrand({ host, parts }) : host.split('.').find(isBrand)
  if (brand === 'github' && parts.length >= 4 && /^(pull|issues)$/.test(parts[2] ?? '')) return { brand, label: `${parts[1]}#${parts[3]}` }
  const issue = parts.find((part) => /^[A-Z][A-Z0-9]+-\d+$/.test(part))
  if (issue) return { brand, label: issue }
  return { brand, label: shortUrl(href) }
}

const GOOGLE: Record<string, BrandName> = { mail: 'gmail', drive: 'drive', chat: 'google_chat', contacts: 'google_contacts' }

function googleBrand({ host, parts }: { host: string; parts: string[] }): BrandName {
  if (host === 'docs.google.com' && parts[0] === 'spreadsheets') return 'google'
  return GOOGLE[host.split('.')[0] ?? ''] ?? 'google_sign_in'
}

export function shortUrl(href: string) {
  const short = href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  return short.length > 40 ? `${short.slice(0, 38)}…` : short
}
