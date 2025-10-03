import { createRedisClient } from '../../src/redis/client.js';
export async function withRedis<T>(fn: (r: ReturnType<typeof createRedisClient>) => Promise<T>) {
  const r = createRedisClient();
  try { return await fn(r); } finally { r.disconnect(); }
}
