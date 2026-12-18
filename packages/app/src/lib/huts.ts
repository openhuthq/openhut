// `origin` is the hut's base URL: the origin plus its base path, no trailing slash
// (https://cloud.openhut.dev/acme). Older saves hold the bare origin.
export type Hut = { origin: string; name: string; website: string | null }

export const CLOUD = 'https://cloud.openhut.dev'

export function withHut({ huts, hut }: { huts: Hut[]; hut: Hut }): Hut[] {
  const bare = new URL(hut.origin).origin
  const kept = bare === hut.origin ? huts : huts.filter((each) => each.origin !== bare)
  return kept.some((each) => each.origin === hut.origin) ? kept.map((each) => each.origin === hut.origin ? hut : each) : [...kept, hut]
}

export function withoutHut({ huts, origin }: { huts: Hut[]; origin: string }): Hut[] {
  return huts.filter((each) => each.origin !== origin)
}

export function returnTo({ huts, instance, avoid }: { huts: Hut[]; instance: string | undefined; avoid?: string }): string | undefined {
  const usable = huts.filter((hut) => hut.origin !== avoid)
  return usable.find((hut) => hut.origin === instance)?.origin ?? usable[0]?.origin
}

export function ordered({ huts, here }: { huts: Hut[]; here: string | undefined }): Hut[] {
  return [...huts.filter((hut) => hut.origin === here), ...huts.filter((hut) => hut.origin !== here)]
}

// ponytail: the shell reports only host:port, so two cloud huts on one host match the first; send the full origin if that bites.
export function hutAt({ huts, host }: { huts: Hut[]; host: string }): Hut | undefined {
  return huts.find((hut) => new URL(hut.origin).host === host)
}

// ponytail: a hut with a base path lives on a shared host, which today only the cloud does.
export function placeOf(url: string): string {
  const at = new URL(url)
  return at.pathname.replace(/\/+$/, '') ? 'Cloud' : at.host
}

export function signInUrl(text: string): URL | undefined {
  const url = URL.canParse(text) ? new URL(text) : undefined
  if (!url || !['https:', 'http:'].includes(url.protocol) || !/^(\/[\w-]+)?\/api\/phone-codes\/[\w-]+$/.test(url.pathname)) return undefined
  return url
}

export function hutOf(signIn: URL): string {
  return signIn.origin + signIn.pathname.replace(/\/api\/phone-codes\/[\w-]+$/, '')
}

export function launchTo({ instance, search }: { instance: string | undefined; search: string }): string | undefined {
  if (instance) return `${instance}/`
  const asked = new URLSearchParams(search)
  return ['scan', 'add', 'unreachable', 'huts'].some((key) => asked.has(key)) ? undefined : `${CLOUD}/`
}
