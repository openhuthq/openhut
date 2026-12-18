import type { CreditSummary } from '@openhut/common/usage.ts'

export type Hosted = {
  compute: { read(input: { agentId: string; claim?: boolean }): Promise<number | undefined>; settle(): Promise<void>; boot(): Promise<void> }
  credits: { summary(shown: number): Promise<CreditSummary | null> }
  computers: { answer(call: { computer: { id: string; address: string }; request: Record<string, unknown>; body?: string }): Promise<object> }
}

export const hosted = async (): Promise<Hosted | undefined> => undefined
