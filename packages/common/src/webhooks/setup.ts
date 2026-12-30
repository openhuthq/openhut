export type WebhookSetup = { webhookId: string; title: string; steps: string[]; openUrl?: string }

export const doneText = ({ title }: { title: string }): string => `Done: ${title}`

// Services that make their own secret, like Stripe, or take only an address get ours inside it.
export const oneLink = ({ address, secret }: { address: string; secret: string }): string => `${address}?secret=${encodeURIComponent(secret)}`

export const masked = (secret: string): string => `${secret.slice(0, 6)}••••••••${secret.slice(-4)}`
