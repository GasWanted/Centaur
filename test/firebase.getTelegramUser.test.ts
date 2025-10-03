import { describe, it, expect, beforeAll } from 'vitest';
import { firebaseClient } from '../src/firebase/client.js';

// Live integration test (no mocks). Requires FIREBASE_SERVICE_KEY env var (base64 JSON).
// If env not present, test is skipped.

const TARGET_USER_ID = 386754366; // Provided user id

const hasServiceKey = !!process.env.FIREBASE_SERVICE_KEY;

if (!hasServiceKey) {
  // Emit a visible notice so it's clear why the test (and its console logs) don't run.
  // This will still appear even though the test case itself is skipped.
  // eslint-disable-next-line no-console
  console.warn('[firebase.getTelegramUser.test] Skipping live test: FIREBASE_SERVICE_KEY not set');
}

describe('FirebaseClient.getTelegramUser (live)', () => {
  beforeAll(() => {
    if (!hasServiceKey) {
      // Skip authentication if no key; individual tests will skip.
      return;
    }
    firebaseClient.authenticate();
  });

  const testFn = hasServiceKey ? it : it.skip;
  testFn('retrieves or creates user then retrieves it', async () => {

    let [found, record] = await firebaseClient.getTelegramUser(TARGET_USER_ID);
    console.log(found);
    console.log(record);
    expect(found).toBe(true);
    expect(record?.telegram_user_id).toBe(TARGET_USER_ID);
  }, 30_000);
});
