import { withRedis } from './_lib/redis.js';

// Select the APT -> USDC pool with the highest TVL using Redis data only.

await withRedis(async (r) => {
  // Gather APT types (could be multiple variants)
  const aptKeys = await r.smembers('tokens_by_symbol:APT');
  if (!aptKeys.length) {
    console.error('No APT token found in Redis');
    process.exit(2);
  }
  const aptTypes = new Set<string>();
  for (const k of aptKeys) {
    const t = await r.hgetall(k);
    const tpe = (t as any).assetType || (t as any).faType || (t as any).coinType;
    if (tpe) aptTypes.add(tpe);
  }

  // Gather USDC types (multiple variants)
  const usdcKeys = await r.smembers('tokens_by_symbol:USDC');
  console.log('Found USDC token keys:', usdcKeys);
  if (!usdcKeys.length) {
    console.error('No USDC tokens found');
    process.exit(3);
  }
  const usdcTypes = new Set<string>();
  for (const k of usdcKeys) {
    const t = await r.hgetall(k);
    const tpe = (t as any).assetType || (t as any).faType || (t as any).coinType;
    if (tpe) usdcTypes.add(tpe);
  }

  // Scan pools and pick the one that pairs an APT type with a USDC type and has max TVL
  const poolKeys = await r.keys('hyperion:pool:*');
  let best: { poolKey: string; tvl: number; pool: any; token1?: any; token2?: any } | null = null;
  for (const pk of poolKeys) {
    const p = await r.hgetall(pk);
    const t1 = (p as any).token1Key ? await r.hgetall((p as any).token1Key) : null;
    const t2 = (p as any).token2Key ? await r.hgetall((p as any).token2Key) : null;
    const t1Type = t1 && ((t1 as any).assetType || (t1 as any).faType || (t1 as any).coinType);
    const t2Type = t2 && ((t2 as any).assetType || (t2 as any).faType || (t2 as any).coinType);
    if (!t1Type || !t2Type) continue;

    const hasAPT = aptTypes.has(t1Type) || aptTypes.has(t2Type);
    const hasUSDC = usdcTypes.has(t1Type) || usdcTypes.has(t2Type);
    if (!(hasAPT && hasUSDC)) continue;

    const tvl = Number((p as any).tvlUSD || '0');
    if (!best || tvl > best.tvl) {
      best = { poolKey: pk, tvl, pool: p, token1: t1, token2: t2 };
    }
  }

  if (!best) {
    console.error('No APT<->USDC pool found');
    process.exit(4);
  }

  console.log(JSON.stringify({
    poolKey: best.poolKey,
    tvlUSD: best.tvl,
    token1: { symbol: best.token1?.symbol, type: best.token1 && ((best.token1 as any).assetType || (best.token1 as any).faType || (best.token1 as any).coinType) },
    token2: { symbol: best.token2?.symbol, type: best.token2 && ((best.token2 as any).assetType || (best.token2 as any).faType || (best.token2 as any).coinType) },
  }, null, 2));
});
