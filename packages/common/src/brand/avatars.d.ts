export type AvatarState = 'idle' | 'activity' | 'thinking' | 'working' | 'waiting' | 'done' | 'sleep'
export const COLORS: readonly { name: string; value: string; accent: string }[]
export const HEADS: readonly { id: string; name: string; color: string; hz: number }[]
export const STATES: readonly { id: AvatarState; name: string; hint: string }[]
type Options = { head: string; color?: string; state?: AvatarState; size?: number; follow?: boolean; still?: boolean; pixelRatio?: number }
export function mount(host: HTMLElement, options: Options): { set(options: Partial<Options>): void; poke(): void; destroy(): void }
export function avatarImage(options: Pick<Options, 'head' | 'color' | 'state'> & { size: number; tile?: boolean; padding?: number }): string
