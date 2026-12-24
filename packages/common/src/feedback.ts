import * as z from 'zod/mini'

export const Feedback = z.object({
  category: z.enum(['bug', 'confusion', 'suggestion']),
  message: z.string().check(z.trim(), z.minLength(1), z.maxLength(1000), z.regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+$/)),
})
