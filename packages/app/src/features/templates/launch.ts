export type Launch<Made> = {
  create: () => Promise<Made>
  show: (made: Made) => void
  start: (made: Made) => Promise<unknown>
  kickoff?: (made: Made) => void
  failed: (error: unknown) => void
}

export async function launch<Made>({ create, show, start, kickoff, failed }: Launch<Made>): Promise<Made> {
  const made = await create()
  show(made)
  void start(made).catch(failed)
  kickoff?.(made)
  return made
}
