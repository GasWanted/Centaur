import { withRedis } from './_lib/redis.js';

await withRedis(async (r) => {
  const symbols = await r.smembers('all_token_symbols');
  console.log(symbols);
});
