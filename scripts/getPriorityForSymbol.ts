import { withRedis } from './_lib/redis.js';

const args = process.argv.slice(2).filter((a) => a !== '--');
const symbol = args[0];
if (!symbol) {
  console.error('Usage: tsx scripts/getPriorityForSymbol.ts <SYMBOL>');
  process.exit(1);
}

await withRedis(async (r) => {
  const baseKey = `priority:APT:${symbol}`;
  const hash = await r.hgetall(baseKey);
  const tokenKey = await r.get(`priority_token_by_symbol:${symbol}`);
  const poolKey = await r.get(`priority_pool_by_pair:APT:${symbol}`);

  const token = tokenKey ? await r.hgetall(tokenKey) : null;
  const pool = poolKey ? await r.hgetall(poolKey) : null;

  console.log(JSON.stringify({ symbol, baseKey, tokenKey, poolKey, token, pool, hash }, null, 2));
});
