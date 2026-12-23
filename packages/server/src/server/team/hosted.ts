import type { CreditSummary } from '@openhut/common/usage.ts'

export type Hosted = {
  compute: { read(input: { botId: string; claim?: boolean }): Promise<number | undefined>; settle(): Promise<void>; boot(): Promise<void> }
  credits: { summary(shown: number): Promise<CreditSummary | null> }
}

export const hosted = async (): Promise<Hosted | undefined> => undefined
