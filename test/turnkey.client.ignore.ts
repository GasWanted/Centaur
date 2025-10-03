import { describe, it, expect } from 'vitest';
import { turnkeyClient } from '../src/turnkey/client.js';
import { env } from '../src/config.js';

// LIVE integration test (no mocks) hitting real Turnkey API.
// This will create and then delete a sub-organization & wallet.
// Opt-in with RUN_LIVE_TURNKEY=1 and required Turnkey env vars set.

const requiredVars = [
  'TURNKEY_ORGANIZATION_ID',
  'TURNKEY_PRIVATE_KEY',
  'TURNKEY_PUBLIC_KEY',
  'TURNKEY_API_KEY_NAME',
];

const hasAll = requiredVars.every((k) => (env as any)[k]);
const testFn = hasAll ? it : it.skip;

describe('TurnkeyClient (live)', () => {
  testFn('create & delete sub-organization with wallet', async () => {
    const handle = `it_${Date.now().toString(36)}`;
    const createResult = await turnkeyClient.createSubOrganizationAndWallet(handle);
    // Basic assertions
    expect(createResult.sub_organization_id).toBeTruthy();
    expect(createResult.wallet_id).toBeTruthy();
    expect(createResult.addresses.length).toBeGreaterThanOrEqual(0);

    // eslint-disable-next-line no-console
    console.log('Created sub org:', createResult);

    // Cleanup
    if (createResult.sub_organization_id) {
      const del = await turnkeyClient.deleteSubOrganization(createResult.sub_organization_id);
      expect(del.deleted_sub_organization_id).toBe(createResult.sub_organization_id);
      // eslint-disable-next-line no-console
      console.log('Deleted sub org:', del);
    }
  }, 120_000);
});
