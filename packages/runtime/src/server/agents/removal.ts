const leaving: ((agentId: string) => Promise<void>)[] = []

export const removal = {
  on(leave: (agentId: string) => Promise<void>): void {
    leaving.push(leave)
  },

  all: (): readonly ((agentId: string) => Promise<void>)[] => leaving,
}
