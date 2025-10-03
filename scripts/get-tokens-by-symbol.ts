import { withRedis } from './_lib/redis.js';

const sym = process.argv[2] || 'USDC';

await withRedis(async (r) => {
  const keys = await r.smembers(`tokens_by_symbol:${sym.toUpperCase()}`);
  const tokens = await Promise.all(keys.map(k => r.hgetall(k)));
  console.log(tokens);
});
