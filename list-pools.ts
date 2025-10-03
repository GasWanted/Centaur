import { withRedis } from './_lib/redis.js';

await withRedis(async (r) => {
  const poolKeys = await r.keys('hyperion:pool:*');
  const out: any[] = [];
  for (const k of poolKeys) {
    const p = await r.hgetall(k);
    const t1 = p.token1Key ? await r.hgetall(p.token1Key) : null;
    const t2 = p.token2Key ? await r.hgetall(p.token2Key) : null;
    out.push({ key: k, token1: t1?.symbol, token2: t2?.symbol, ...p });
  }
  console.log(out);
});
