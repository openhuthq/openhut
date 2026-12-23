import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { isIP } from 'node:net'
import { rootCertificates } from 'node:tls'
import { db } from '../platform/db.ts'
import { orgScope } from '../platform/org-scope.ts'
import { seal, unseal } from '../platform/secrets.ts'

const CA_KEY_SETTING = 'vault_ca_key'
const CA_CERT_SETTING = 'vault_ca_cert'
const CA_CN = 'OpenHut Vault Root CA'
const CA_TTL_MS = 10 * 365 * 24 * 60 * 60_000
const LEAF_TTL_MS = 24 * 60 * 60_000
const CLOCK_SKEW_MS = 5 * 60_000
const MAX_LEAF_CACHE = 500

// OIDs
const OID_ECDSA_SHA256 = '1.2.840.10045.4.3.2'
const OID_CN = '2.5.4.3'
const OID_O = '2.5.4.10'
const OID_SKI = '2.5.29.14'
const OID_KEY_USAGE = '2.5.29.15'
const OID_SAN = '2.5.29.17'
const OID_BASIC_CONSTRAINTS = '2.5.29.19'
const OID_AKI = '2.5.29.35'
const OID_EXT_KEY_USAGE = '2.5.29.37'
const OID_SERVER_AUTH = '1.3.6.1.5.5.7.3.1'

type RootCa = { key: KeyObject; certPem: string; ski: Buffer; subjectDer: Buffer }
type CachedLeaf = { key: string; cert: string; expiresAt: number }

let rootPromise: Promise<RootCa> | undefined
const leafCache = new Map<string, CachedLeaf>()

export const vaultCa = {
  async certPem(): Promise<string> {
    return (await loadRoot()).certPem
  },

  /** Full CA bundle combining Node's Mozilla root store and OpenHut's Vault Root CA. */
  async bundlePem(): Promise<string> {
    const cert = await vaultCa.certPem()
    return `${rootCertificates.join('\n')}\n${cert}`
  },

  async leafFor(host: string): Promise<{ key: string; cert: string }> {
    const clean = host.toLowerCase().replace(/^\[|\]$/g, '')
    const now = Date.now()
    const cached = leafCache.get(clean)
    if (cached && cached.expiresAt > now + 60_000) return { key: cached.key, cert: cached.cert }

    const root = await loadRoot()
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer
    const leafSki = skiOf(spki)
    const notBefore = new Date(now - CLOCK_SKEW_MS)
    const notAfter = new Date(now + LEAF_TTL_MS)

    const extensions = [
      extension(OID_BASIC_CONSTRAINTS, true, seq([])),
      extension(OID_KEY_USAGE, true, bitString(Buffer.from([0x80]), 7)), // digitalSignature
      extension(OID_EXT_KEY_USAGE, false, seq([oid(OID_SERVER_AUTH)])),
      extension(OID_SKI, false, octetString(leafSki)),
      extension(OID_AKI, false, seq([contextPrimitive(0, root.ski)])),
      extension(OID_SAN, false, seq([sanEntry(clean)])),
    ]

    const certPem = signCert({
      issuerDer: root.subjectDer,
      subjectDer: nameDer({ cn: clean }),
      spki,
      notBefore,
      notAfter,
      extensions,
      signingKey: root.key,
    })

    const entry: CachedLeaf = {
      key: privateKey.export({ format: 'pem', type: 'pkcs8' }) as string,
      cert: certPem,
      expiresAt: notAfter.getTime(),
    }
    if (leafCache.size >= MAX_LEAF_CACHE) {
      const oldest = leafCache.keys().next().value
      if (oldest) leafCache.delete(oldest)
    }
    leafCache.set(clean, entry)
    return { key: entry.key, cert: entry.cert }
  },

  resetForTests(): void {
    rootPromise = undefined
    leafCache.clear()
  },
}

function loadRoot(): Promise<RootCa> {
  if (!rootPromise) {
    rootPromise = initRoot().catch((err) => {
      rootPromise = undefined
      throw err
    })
  }
  return rootPromise
}

async function initRoot(): Promise<RootCa> {
  const rows = await orgScope.everywhere(() =>
    db.selectFrom('setting').select(['name', 'value']).where('name', 'in', [CA_KEY_SETTING, CA_CERT_SETTING]).execute(),
  )
  const storedKey = rows.find((r) => r.name === CA_KEY_SETTING)?.value
  const storedCert = rows.find((r) => r.name === CA_CERT_SETTING)?.value
  const subjectDer = nameDer({ cn: CA_CN, o: 'OpenHut' })

  if (storedKey && storedCert) {
    const key = createPrivateKey(unseal(storedKey))
    const spki = createPublicKey(key).export({ format: 'der', type: 'spki' }) as Buffer
    return { key, certPem: storedCert, ski: skiOf(spki), subjectDer }
  }

  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  const ski = skiOf(spki)
  const now = Date.now()

  const extensions = [
    extension(OID_BASIC_CONSTRAINTS, true, seq([derBool(true)])),
    extension(OID_KEY_USAGE, true, bitString(Buffer.from([0x06]), 1)), // keyCertSign (bit 5) + cRLSign (bit 6)
    extension(OID_SKI, false, octetString(ski)),
  ]

  const certPem = signCert({
    issuerDer: subjectDer,
    subjectDer,
    spki,
    notBefore: new Date(now - CLOCK_SKEW_MS),
    notAfter: new Date(now + CA_TTL_MS),
    extensions,
    signingKey: privateKey,
  })
  const keyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }) as string

  await orgScope.everywhere(async () => {
    for (const [name, value] of [[CA_KEY_SETTING, seal(keyPem)], [CA_CERT_SETTING, certPem]] as const) {
      await db.insertInto('setting').values({ name, value }).onConflict((c) => c.columns(['org_id', 'name']).doNothing()).execute()
    }
  })

  // Re-read in case another process raced to initialize first.
  const finalRows = await orgScope.everywhere(() =>
    db.selectFrom('setting').select(['name', 'value']).where('name', 'in', [CA_KEY_SETTING, CA_CERT_SETTING]).execute(),
  )
  const winningKey = finalRows.find((r) => r.name === CA_KEY_SETTING)?.value
  const winningCert = finalRows.find((r) => r.name === CA_CERT_SETTING)?.value
  if (winningKey && winningCert) {
    const key = createPrivateKey(unseal(winningKey))
    const finalSpki = createPublicKey(key).export({ format: 'der', type: 'spki' }) as Buffer
    return { key, certPem: winningCert, ski: skiOf(finalSpki), subjectDer }
  }
  return { key: privateKey, certPem, ski, subjectDer }
}

function signCert({ issuerDer, subjectDer, spki, notBefore, notAfter, extensions, signingKey }: {
  issuerDer: Buffer
  subjectDer: Buffer
  spki: Buffer
  notBefore: Date
  notAfter: Date
  extensions: Buffer[]
  signingKey: KeyObject
}): string {
  const algId = seq([oid(OID_ECDSA_SHA256)])
  const serial = randomBytes(16)
  serial[0] &= 0x7f
  if (serial[0] === 0) serial[0] = 1

  const tbs = seq([
    contextConstructed(0, derInt(Buffer.from([2]))), // v3
    derInt(serial),
    algId,
    issuerDer,
    seq([asnTime(notBefore), asnTime(notAfter)]),
    subjectDer,
    spki,
    contextConstructed(3, seq(extensions)),
  ])

  const sig = sign('sha256', tbs, { key: signingKey, dsaEncoding: 'der' })
  const certDer = seq([tbs, algId, bitString(sig, 0)])
  const b64 = certDer.toString('base64').match(/.{1,64}/g)?.join('\n') ?? ''
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
}

function skiOf(spki: Buffer): Buffer {
  // Hash the SubjectPublicKey BIT STRING payload (or SPKI DER directly, RFC 7093 compliant).
  return createHash('sha256').update(spki).digest().subarray(0, 20)
}

function sanEntry(host: string): Buffer {
  const family = isIP(host)
  if (family === 4) {
    return contextPrimitive(7, Buffer.from(host.split('.').map(Number)))
  }
  if (family === 6) {
    return contextPrimitive(7, ipv6ToBytes(host))
  }
  return contextPrimitive(2, Buffer.from(host, 'ascii'))
}

function ipv6ToBytes(ip: string): Buffer {
  const [left, right = ''] = ip.split('::')
  const l = left ? left.split(':').filter(Boolean) : []
  const r = right ? right.split(':').filter(Boolean) : []
  const fill = ip.includes('::') ? Array(8 - l.length - r.length).fill('0') : []
  const parts = [...l, ...fill, ...r].map((h) => parseInt(h, 16))
  const out = Buffer.alloc(16)
  for (let i = 0; i < 8; i++) out.writeUInt16BE(parts[i] ?? 0, i * 2)
  return out
}

function nameDer({ cn, o }: { cn: string; o?: string }): Buffer {
  const rdns: Buffer[] = []
  if (o) rdns.push(derSet([seq([oid(OID_O), utf8String(o)])]))
  rdns.push(derSet([seq([oid(OID_CN), utf8String(cn)])]))
  return seq(rdns)
}

function extension(extOid: string, critical: boolean, valueDer: Buffer): Buffer {
  return seq(critical ? [oid(extOid), derBool(true), octetString(valueDer)] : [oid(extOid), octetString(valueDer)])
}

function asnTime(date: Date): Buffer {
  const year = date.getUTCFullYear()
  const pad = (n: number) => String(n).padStart(2, '0')
  const tail = `${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  if (year >= 1950 && year <= 2049) {
    return tlv(0x17, Buffer.from(`${pad(year % 100)}${tail}`, 'ascii')) // UTCTime
  }
  return tlv(0x18, Buffer.from(`${year}${tail}`, 'ascii')) // GeneralizedTime
}

function oid(dotted: string): Buffer {
  const parts = dotted.split('.').map(Number)
  const bytes: number[] = [parts[0] * 40 + parts[1]]
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i]
    const stack: number[] = [v & 0x7f]
    v >>>= 7
    while (v > 0) {
      stack.push((v & 0x7f) | 0x80)
      v >>>= 7
    }
    for (let j = stack.length - 1; j >= 0; j--) bytes.push(stack[j])
  }
  return tlv(0x06, Buffer.from(bytes))
}

const seq = (items: Buffer[]): Buffer => tlv(0x30, Buffer.concat(items))
const derSet = (items: Buffer[]): Buffer => tlv(0x31, Buffer.concat(items))
const derInt = (bytes: Buffer): Buffer => tlv(0x02, bytes[0] & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
const derBool = (v: boolean): Buffer => tlv(0x01, Buffer.from([v ? 0xff : 0x00]))
const bitString = (bytes: Buffer, unusedBits: number): Buffer => tlv(0x03, Buffer.concat([Buffer.from([unusedBits]), bytes]))
const octetString = (bytes: Buffer): Buffer => tlv(0x04, bytes)
const utf8String = (text: string): Buffer => tlv(0x0c, Buffer.from(text, 'utf8'))
const contextPrimitive = (tag: number, bytes: Buffer): Buffer => tlv(0x80 | tag, bytes)
const contextConstructed = (tag: number, inner: Buffer): Buffer => tlv(0xa0 | tag, inner)

function tlv(tag: number, content: Buffer): Buffer {
  const len = content.length
  if (len < 0x80) return Buffer.concat([Buffer.from([tag, len]), content])
  const lenBytes: number[] = []
  let n = len
  while (n > 0) {
    lenBytes.unshift(n & 0xff)
    n >>>= 8
  }
  return Buffer.concat([Buffer.from([tag, 0x80 | lenBytes.length, ...lenBytes]), content])
}
