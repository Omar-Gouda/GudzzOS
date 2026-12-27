import { z } from 'zod'

/** Browser PushSubscription.toJSON() shape, including its standard nullable expiry field. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(value => new URL(value).protocol === 'https:', 'Push endpoint must use HTTPS'),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().min(20).max(256), auth: z.string().min(8).max(128) }).strict(),
}).strict()
