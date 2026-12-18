import * as z from 'zod/mini'
import { Timestamp } from '../api.ts'

export const PhoneSignIn = z.object({
  object: z.literal('phone_sign_in'),
  url: z.string(),
  expiresAt: Timestamp,
  expiresIn: z.number(),
})
export type PhoneSignIn = z.infer<typeof PhoneSignIn>

export const Phone = z.object({
  id: z.string(),
  object: z.literal('phone'),
  device: z.string(),
  signedInAt: Timestamp,
})
export type Phone = z.infer<typeof Phone>
