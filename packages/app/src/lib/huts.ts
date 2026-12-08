// `origin` is the hut's base URL: the origin plus its base path, no trailing slash
// (https://cloud.openhut.dev/acme). Older saves hold the bare origin.
export type Hut = { origin: string; name: string; website: string | null }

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
