const leaving: ((botId: string) => Promise<void>)[] = []

export const removal = {
  on(leave: (botId: string) => Promise<void>): void {
    leaving.push(leave)
  },

  all: (): readonly ((botId: string) => Promise<void>)[] => leaving,
}
