import * as z from 'zod/mini'

export const PASS_HEADER = 'x-openhut-pass'

export const CreatePass = z.object({ path: z.string().check(z.startsWith('/api/'), z.maxLength(2000)) })

export const Pass = z.object({ object: z.literal('pass'), pass: z.string() })
