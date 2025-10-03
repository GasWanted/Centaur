import { withRedis } from './_lib/redis.js';

await withRedis(async (r) => {
  const meta = await r.hgetall('token_metadata');
  console.log(meta);
});
