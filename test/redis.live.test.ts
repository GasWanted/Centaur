import { test, expect } from 'vitest';
import { createRedisClient } from '../src/redis/client.js';

test('redis set/get roundtrip works', async () => {
  const r = createRedisClient();
  try {
    const pong = await r.ping();
    expect(pong).toBeTypeOf('string');

    const key = `test:key:${Date.now()}`;
    const value = `v-${Math.random()}`;
    await r.set(key, value, 'EX', 30);
    const got = await r.get(key);
    expect(got).toBe(value);
    await r.del(key);
  } finally {
    r.disconnect();
  }
}, 10000);
