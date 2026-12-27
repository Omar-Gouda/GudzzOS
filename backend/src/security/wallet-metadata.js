import { z } from 'zod'

/** Allowlist for synced card references; intentionally rejects PAN, CVV, and unknown keys. */
export const walletMetadataSchema = z.object({
  holderName: z.string().trim().min(1).max(100),
  lastFour: z.string().regex(/^\d{4}$/),
  expiryMonth: z.string().regex(/^(0[1-9]|1[0-2])$/),
  expiryYear: z.string().regex(/^\d{4}$/),
  billingLabel: z.string().max(48).default(''),
}).strict()

export const isSafeWalletMetadata = value => walletMetadataSchema.safeParse(value).success
