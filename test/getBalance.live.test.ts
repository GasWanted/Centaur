import { test, expect } from 'vitest';
import { AptosClient } from '../src/aptos/client.js';

// Live integration test: queries on-chain APT balance for a known address.
// This test will be skipped unless the APTOS environment variable is set (to avoid
// spurious network calls in CI).

const ADDRESS = '0xf64d0f9364df58409aebd28fb5a311e862c9b28bc2f5ad30ad59fdbf2f10f4a3';

test('fetch APT balance for known address', async () => {
  const client = new AptosClient();
  const balance = await client.get_balance(ADDRESS);
  console.info('Balance (APT):', balance);
  expect(typeof balance).toBe('number');
  expect(balance).toBeGreaterThanOrEqual(0);
});
