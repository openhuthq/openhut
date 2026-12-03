export type Hut = { origin: string; name: string; website: string | null }

export function withHut({ huts, hut }: { huts: Hut[]; hut: Hut }): Hut[] {
  return huts.some((each) => each.origin === hut.origin) ? huts.map((each) => each.origin === hut.origin ? hut : each) : [...huts, hut]
}

export function withoutHut({ huts, origin }: { huts: Hut[]; origin: string }): Hut[] {
  return huts.filter((each) => each.origin !== origin)
}

export function returnTo({ huts, instance, avoid }: { huts: Hut[]; instance: string | undefined; avoid?: string }): string | undefined {
  const usable = huts.filter((hut) => hut.origin !== avoid)
  return usable.find((hut) => hut.origin === instance)?.origin ?? usable[0]?.origin
}
