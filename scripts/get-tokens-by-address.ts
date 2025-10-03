import { withRedis } from './_lib/redis.js';

const addr = process.argv[2] || '0x1::aptos_coin::AptosCoin';

await withRedis(async (r) => {
  const keys = await r.smembers(`tokens_by_address:${addr}`);
  const tokens = await Promise.all(keys.map(k => r.hgetall(k)));
  console.log(tokens);
});
