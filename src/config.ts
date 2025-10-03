import 'dotenv/config';
import { z } from 'zod';

// Zod schema for environment variables. Adjust optional() as integrations are implemented.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  TELEGRAM_BOT_TOKEN: z.string().min(10, 'TELEGRAM_BOT_TOKEN is required'),

  // Turnkey (optional for now)
  TURNKEY_ENDPOINT: z.string().url().optional().or(z.literal('')),
  TURNKEY_PRIVATE_KEY: z.string().optional(), // hex scalar for stamping (legacy naming)
  TURNKEY_PUBLIC_KEY: z.string().optional(),
  TURNKEY_ORGANIZATION_ID: z.string().optional(),
  TURNKEY_API_PRIVATE_KEY: z.string().optional(), // newer sdk key naming
  TURNKEY_API_PUBLIC_KEY: z.string().optional(),
  TURNKEY_API_KEY_NAME: z.string().optional(),
  TURNKEY_VERBOSE: z.string().optional(),

  // Firebase service account (base64 JSON)
  FIREBASE_SERVICE_KEY: z.string().optional(),

  // Aptos related
  APTOS: z.string().optional(),
  APTOS_FULLNODE: z.string().url().optional(),
  APTOS_TESTING_PRIVATE_KEY: z.string().optional(),
  APTOS_GEOMI_TESTNET_INDEXER_API_KEY: z.string().optional(),
  APTOS_GEOMI_MAINNET_INDEXER_API_KEY: z.string().optional(),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379/0'),

  // Hyperion
  HYPERION_INVITATION_CODE: z.string().optional(),
  HYPERION_BEARER_TOKEN: z.string().optional(),

  // Buy flow
  BUY_MIN_APT: z.coerce.number().default(3),
  SELL_MIN_APT: z.coerce.number().default(2.5),

  HYPERION_BPS_FEE: z.coerce.number().default(0),
  FEE_COLLECTOR_APTOS_ADDRESS: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // Minimal console usage here; caller can decide how to handle.
  console.error('Invalid environment variables', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export type Env = typeof env;
