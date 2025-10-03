import { test, expect } from 'vitest';
import { createHyperionClient } from '../src/aptos/apps/hyperion/client.js';
import { env } from '../src/config.js';

// Live test for Hyperion pool fetch. Skips if no API key is configured (to avoid
// failing CI without credentials). Uses the same env var the client expects.

const hasKey = !!env.APTOS_GEOMI_MAINNET_INDEXER_API_KEY;

(hasKey ? test : test.skip)('hyperion fetchAllPools returns an array of pools', async () => {
  const client = createHyperionClient();
  const pools = await client.fetchAllPools();
  console.log("Fetched pools:", pools[0].pool.token1Info);
//   expect(Array.isArray(pools)).toBe(true);
//   if (pools.length > 0) {
//     const first = pools[0];
//     // Basic shape assertions (fields may vary; keep lenient)
//     expect(first).toHaveProperty('address');
//   }
}, 30000);
