import { Redis as IORedis } from 'ioredis';
import { env } from '../config.js';
import type { Logger } from 'pino';

export type RedisClient = import('ioredis').Redis;

// Shared token info shape aligned to Redis schema
export interface TokenInfo {
  // Redis set/hash key for this token entry (e.g., "token:USDC:0x...")
  key: string;
  symbol: string;
  name: string;
  tokenAddress?: string;
  faAddress?: string;
  decimals?: number | string;
  token_type?: { type: string };
  // generic fields to align with Redis schema objects
  assetType?: string;
  faType?: string;
  coinType?: string;
  hyperfluidSymbol?: string;
  logoUrl?: string;
  websiteUrl?: string;
  coingeckoId?: string;
  coinMarketcapId?: string;
  bridge?: string;
  isBanned?: string | boolean;
}

export function createRedisClient(url = env.REDIS_URL): RedisClient {
  return new IORedis(url);
}

export async function withRedis<T>(fn: (r: RedisClient) => Promise<T>, url = env.REDIS_URL): Promise<T> {
  const client = createRedisClient(url);
  try {
    return await fn(client);
  } finally {
    client.disconnect();
  }
}


export async function getTokenByAddress(r: RedisClient, address: string): Promise<TokenInfo | undefined> {
  const list = await getTokensByAddress(r, address);
  return list[0];
}

export async function getTokensByAddress(r: RedisClient, address: string): Promise<TokenInfo[]> {
  const key = `tokens_by_address:${address}`;
  const members = await r.smembers(key);
  const tokens: TokenInfo[] = [];
  for (const m of members) {
    const t = await r.hgetall(m);
    if (Object.keys(t).length) tokens.push({ key: m, ...t } as any as TokenInfo);
  }
  return tokens;
}

export async function getTokenByFaAddress(r: RedisClient, address: string): Promise<TokenInfo | undefined> {
  // Treat FA type as address keyed in tokens_by_address as well.
  return getTokenByAddress(r, address);
}

// Get the priority token for a symbol (fast path). Falls back for USDT→USDt.
export async function getPriorityTokenForSymbol(r: RedisClient, symbol: string): Promise<TokenInfo | null> {
  const symUC = symbol.toUpperCase();
  const priorityTokenKey = await r.get(`priority_token_by_symbol:${symUC}`);
  if (!priorityTokenKey) return null;
  const data = await r.hgetall(priorityTokenKey);
  if (!Object.keys(data).length) return null;
  return { key: priorityTokenKey, ...data } as any as TokenInfo;
}

// Get the priority pool for APT:SYMBOL pair from Redis, with token info and resolved types.
export async function getPriorityPoolForSymbol(r: RedisClient, symbol: string): Promise<{
  poolKey: string;
  t1Key?: string; t2Key?: string;
  t1?: TokenInfo; t2?: TokenInfo;
  t1Type?: string; t2Type?: string;
} | null> {
  const symUC = symbol.toUpperCase();
  const priorityPoolKey = await r.get(`priority_pool_by_pair:APT:${symUC}`);
  if (!priorityPoolKey) return null;
  const p = await r.hgetall(priorityPoolKey);
  const t1Key = (p as any).token1Key as string | undefined;
  const t2Key = (p as any).token2Key as string | undefined;
  const t1Raw = t1Key ? await r.hgetall(t1Key) : null;
  const t2Raw = t2Key ? await r.hgetall(t2Key) : null;
  const t1 = t1Raw && Object.keys(t1Raw).length ? ({ key: t1Key!, ...t1Raw } as any as TokenInfo) : undefined;
  const t2 = t2Raw && Object.keys(t2Raw).length ? ({ key: t2Key!, ...t2Raw } as any as TokenInfo) : undefined;
  const t1TypeField = t1 && ((t1 as any).assetType || (t1 as any).faType || (t1 as any).coinType);
  const t2TypeField = t2 && ((t2 as any).assetType || (t2 as any).faType || (t2 as any).coinType);
  const t1TypeKey = extractCanonicalTypeFromKey(t1Key);
  const t2TypeKey = extractCanonicalTypeFromKey(t2Key);
  const t1Type = (t1TypeKey || t1TypeField) as string | undefined;
  const t2Type = (t2TypeKey || t2TypeField) as string | undefined;
  if (!t1Type || !t2Type) return null;
  return { poolKey: priorityPoolKey, t1Key, t2Key, t1, t2, t1Type, t2Type };
}

export class RedisService {
  private client: RedisClient;
  private logger: Logger;

  constructor(logger: Logger, url = env.REDIS_URL) {
    this.logger = logger.child ? logger.child({ component: 'redis' }) as Logger : logger;
    this.client = new IORedis(url);
    this.logger.debug({ url }, 'Redis client initialized');
  }

  get raw(): RedisClient {
    return this.client;
  }

  async ping(): Promise<string> {
    const res = await this.client.ping();
    this.logger.debug({ res }, 'Redis PING');
    return res;
  }

  disconnect(): void {
    try { this.client.disconnect(); } catch { }
    this.logger.debug('Redis client disconnected');
  }

  // Given a symbol, return a list of tokens matching it.
  async getTokensBySymbol(symbol: string): Promise<TokenInfo[] | null> {
    const key = `tokens_by_symbol:${symbol.toUpperCase()}`;
    const members = await this.client.smembers(key);
    if (!members.length) return null;

    const result : TokenInfo[] = [];
    for (const k of members) {
      const data = await this.client.hgetall(k);
      result.push({ key: k, ...data } as any as TokenInfo);
    }
    return result;
  }

  // Given an address (token or FA), return a list of tokens matching it.
  async getTokensByAddress(address: string): Promise<TokenInfo[] | null> {
    const key = `tokens_by_address:${address}`;
    const members = await this.client.smembers(key);
    if (!members.length) return null;

    const result : TokenInfo[] = [];
    for (const k of members) {
      const data = await this.client.hgetall(k);
      result.push({ key: k, ...data } as any as TokenInfo);
    }

    return result;
  }

  // Get the priority token for a symbol from Redis fast-path. Falls back for USDT→USDt.
  async getPriorityTokenForSymbol(symbol: string): Promise<TokenInfo | null> {
    const symUC = symbol.toUpperCase();
    const priorityTokenKey = await this.client.get(`priority_token_by_symbol:${symUC}`);
    if (!priorityTokenKey) return null;
    const data = await this.client.hgetall(priorityTokenKey);
    if (!Object.keys(data).length) return null;
    return { key: priorityTokenKey, ...data } as any as TokenInfo;
  }
}

// ---------------- Misc helpers ----------------
/**
 * Extract the canonical Aptos type (module::struct::symbol) from a Redis key string.
 *
 * Expected input examples:
 * - "tokens_by_symbol:USDC:0x1::coin::USDC"
 * - "hyperion:token:0x1::aptos_coin::AptosCoin"
 * - any key where the canonical type appears after the second colon (:)
 *
 * Expected output:
 * - The substring after the second colon, e.g., "0x1::coin::USDC" or "0x1::aptos_coin::AptosCoin"
 * - If the input is undefined or does not contain at least two colons, returns undefined
 */
export function extractCanonicalTypeFromKey(k: string | undefined): string | undefined {
  if (!k) return undefined;
  const first = k.indexOf(':');
  if (first < 0) return undefined;
  const second = k.indexOf(':', first + 1);
  if (second < 0) return undefined;
  return k.slice(second + 1);
}

// /**
//  * Get all known type identifiers for a symbol from Redis.
//  *
//  * For a given symbol (e.g., 'USDC'), this collects:
//  * - type fields stored in each token hash (assetType, faType, coinType)
//  * - the canonical type parsed from each set member key (if embedded)
//  *
//  * Returns a de-duplicated array of type strings.
//  */
// export async function getTokensBySymbol(r: RedisClient, symbol: string): Promise<string[]> {
//   const symUC = symbol.toUpperCase();
//   const symKey = `tokens_by_symbol:${symUC}`;
//   const members = await r.smembers(symKey);
//   const out: string[] = [];
//   const push = (v?: string) => { if (typeof v === 'string' && v.length > 0) out.push(v); };
//   for (const m of members) {
//     const t = await r.hgetall(m);
//     push((t as any).assetType);
//     push((t as any).faType);
//     push((t as any).coinType);
//     push(extractCanonicalTypeFromKey(m));
//   }
//   return Array.from(new Set(out));
// }
