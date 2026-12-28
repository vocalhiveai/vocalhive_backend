import { z } from 'zod';
import { adminPasswordSchema } from './iam.js';

/** Installation Wizard contracts (build.md section 10). All request schemas are strict. */

export const setupGeneralSchema = z
  .object({
    platformName: z.string().trim().min(1).max(100),
    adminUrl: z.string().trim().max(2048).pipe(z.url()),
    supportEmail: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    defaultCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('NGN'),
    timezone: z.string().trim().min(1).max(100),
    locale: z.string().trim().min(1).max(35),
    logo: z
      .object({
        contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
        base64: z.string().min(1).max(2_000_000),
      })
      .strict()
      .optional(),
  })
  .strict();
export type SetupGeneralInput = z.infer<typeof setupGeneralSchema>;

export const setupAdminAccountSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    password: adminPasswordSchema,
  })
  .strict();
export type SetupAdminAccountInput = z.infer<typeof setupAdminAccountSchema>;

export const setupIntegrationsSchema = z
  .object({
    paystackSecretKey: z.string().trim().min(1).max(500).optional(),
    paystackPublicKey: z.string().trim().min(1).max(500).optional(),
    murekaApiKey: z.string().trim().min(1).max(500).optional(),
    smtpHost: z.string().trim().min(1).max(255).optional(),
    smtpPort: z.coerce.number().int().min(1).max(65535).optional(),
    smtpSecure: z.boolean().optional(),
    smtpUser: z.string().trim().max(255).optional(),
    smtpPassword: z.string().min(1).max(500).optional(),
    smsProvider: z.string().trim().max(100).optional(),
    smsApiKey: z.string().trim().min(1).max(500).optional(),
    sentryDsn: z.string().trim().min(1).max(2000).optional(),
    fcmServerKey: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();
export type SetupIntegrationsInput = z.infer<typeof setupIntegrationsSchema>;

export const setupDemoDataSchema = z.object({ includeDemoData: z.boolean() }).strict();
export type SetupDemoDataInput = z.infer<typeof setupDemoDataSchema>;

export const SETUP_RATE_LIMIT_MAX = 120;
export const SETUP_RATE_LIMIT_WINDOW_SECONDS = 300;
