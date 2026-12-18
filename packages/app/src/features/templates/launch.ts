export type Launch<Made> = {
  create: () => Promise<Made>
  show: (made: Made) => void
  start: (made: Made) => Promise<unknown>
  kickoff?: (made: Made) => void
  failed: (error: unknown, made: Made) => void
}

export async function launch<Made>({ create, show, start, kickoff, failed }: Launch<Made>): Promise<Made> {
  const made = await create()
  show(made)
  void start(made).catch((error: unknown) => failed(error, made))
  kickoff?.(made)
  return made
}
