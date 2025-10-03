import { test, expect } from 'vitest';
import { createRedisClient } from '../src/redis/client.js';

test('redis: find at least one USDC-related pool', async () => {
  const r = createRedisClient();
  try {
    const usdcKeys = await r.smembers('tokens_by_symbol:USDC');
    if (!usdcKeys.length) {
      // Skip gracefully when dataset isn't loaded
      // @ts-ignore
      return test.skip('No USDC tokens found in Redis; skipping');
    }
    const usdcTypes = new Set<string>();
    for (const k of usdcKeys) {
      const t = await r.hgetall(k);
      const tpe = (t as any).assetType || (t as any).faType || (t as any).coinType;
      if (tpe) usdcTypes.add(tpe);
    }

    const poolKeys = await r.keys('hyperion:pool:*');
    let found = false;
    for (const pk of poolKeys) {
      const p = await r.hgetall(pk);
      const t1 = (p as any).token1Key ? await r.hgetall((p as any).token1Key) : null;
      const t2 = (p as any).token2Key ? await r.hgetall((p as any).token2Key) : null;
      const t1Type = t1 && ((t1 as any).assetType || (t1 as any).faType || (t1 as any).coinType);
      const t2Type = t2 && ((t2 as any).assetType || (t2 as any).faType || (t2 as any).coinType);
      if (t1Type && usdcTypes.has(t1Type) || t2Type && usdcTypes.has(t2Type)) {
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  } finally {
    r.disconnect();
  }
}, 15000);
