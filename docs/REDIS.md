# Centaur Indexer (TypeScript)

## Setup

1. Copy .env and set key

```
REDIS_URL=redis://localhost:6379/0
APTOS_GEOMI_MAINNET_INDEXER_API_KEY=your_key_here
```

## Environment

Required variables:

- REDIS_URL: Redis connection string (e.g., redis://localhost:6379/0)
- APTOS_GEOMI_MAINNET_INDEXER_API_KEY: Hyperion API key for Aptos mainnet

You can place them in a local .env file or pass via docker-compose.

Example .env:

```
REDIS_URL=redis://localhost:6379/0
APTOS_GEOMI_MAINNET_INDEXER_API_KEY=your_key_here
```

## Local development

Install deps and run in watch mode (pnpm):

```
pnpm install
pnpm run dev
```

Build and run:

```
pnpm run build
pnpm start
```

Run one ingestion cycle:

```
pnpm run load:once
```

## Docker

docker-compose.yml runs a Redis service and the indexer.

Ensure your shell has APTOS_GEOMI_MAINNET_INDEXER_API_KEY exported or set it in an .env file that docker-compose can read.

```
docker compose up --build
```

Compose uses environment map style:

```
environment:
	REDIS_URL: redis://redis:6379/0
	APTOS_GEOMI_MAINNET_INDEXER_API_KEY: ${APTOS_GEOMI_MAINNET_INDEXER_API_KEY}
```

Healthchecks validate Redis connectivity.

## Redis schema and queries

Keys written by the indexer:

- token:{SYMBOL}:{TYPE} (hash)
	- Fields: assetType, faType, coinType, name, symbol, decimals, hyperfluidSymbol, logoUrl, websiteUrl, coingeckoId, coinMarketcapId, bridge, isBanned
- tokens_by_symbol:{SYMBOL} (set)
	- Members: token keys (token:{SYMBOL}:{TYPE})
- tokens_by_address:{TYPE} (set)
	- Members: token keys for a given assetType/faType/coinType
- all_token_symbols (set)
	- Members: all discovered token symbols
- token_metadata (hash)
	- Fields: total_tokens, total_pools, last_updated, source
- hyperion:pool:{POOL_ID} (hash)
	- Fields: id, tvlUSD, feeAPR, dailyVolumeUSD, feeRate, feeTier, token1Key, token2Key, ...

### Quick commands (pnpm)

Prebuilt scripts are available:

- List symbols: `pnpm run scripts:list-symbols`
- Tokens by symbol: `pnpm run scripts:get-tokens-by-symbol -- USDC`
- Tokens by address/type: `pnpm run scripts:get-tokens-by-address -- 0x1::aptos_coin::AptosCoin`
- List pools: `pnpm run scripts:list-pools`
- Metadata: `pnpm run scripts:get-metadata`
- Best APT-USDC pool: `pnpm run scripts:apt-usdc-best-pool`

### TypeScript examples

Connect to Redis:

```ts
import Redis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379/0';
const redis = new Redis(REDIS_URL);

await redis.ping();
```

List all symbols:

```ts
const symbols = await redis.smembers('all_token_symbols');
```

Get tokens by symbol (full token objects):

```ts
const keys = await redis.smembers('tokens_by_symbol:USDC');
const tokens = await Promise.all(keys.map(k => redis.hgetall(k)));
```

Get tokens by on-chain type/address (assetType/faType/coinType):

```ts
const addr = '0x1::aptos_coin::AptosCoin';
const keys = await redis.smembers(`tokens_by_address:${addr}`);
const tokens = await Promise.all(keys.map(k => redis.hgetall(k)));
```

List pools and resolve their token symbols:

```ts
const poolKeys = await redis.keys('hyperion:pool:*');
const pools = [] as any[];
for (const k of poolKeys) {
	const p = await redis.hgetall(k);
	const t1 = p.token1Key ? await redis.hgetall(p.token1Key) : null;
	const t2 = p.token2Key ? await redis.hgetall(p.token2Key) : null;
	pools.push({ key: k, token1: t1?.symbol, token2: t2?.symbol, ...p });
}
```

Find the highest TVL pool between APT and USDC (example heuristic):

```ts
// pick canonical APT
const aptKey = (await redis.smembers('tokens_by_symbol:APT'))[0];
const apt = await redis.hgetall(aptKey);
const aptType = apt.assetType || apt.faType || apt.coinType;

// all USDC variants
const usdcKeys = await redis.smembers('tokens_by_symbol:USDC');
const usdcTypes = await Promise.all(usdcKeys.map(async k => {
	const t = await redis.hgetall(k);
	return { key: k, type: t.assetType || t.faType || t.coinType };
}));

// scan pools and keep ones that reference an APT token and a USDC token
const poolsKeys = await redis.keys('hyperion:pool:*');
const usdcTypeSet = new Set(usdcTypes.map(t => t.type));
let best: any = null;
for (const k of poolsKeys) {
	const p = await redis.hgetall(k);
	const t1 = await redis.hgetall(p.token1Key);
	const t2 = await redis.hgetall(p.token2Key);
	const types = [t1, t2].map(t => t.assetType || t.faType || t.coinType);
	const hasAPT = types.includes(aptType);
	const hasUSDC = types.some(t => t && usdcTypeSet.has(t));
	if (hasAPT && hasUSDC) {
		const tvl = Number(p.tvlUSD || '0');
		if (!best || tvl > best.tvl) best = { key: k, tvl, p };
	}
}

console.log(best);
```

TVL-priority APT-USDC example:

```ts
import { withRedis } from './_lib/redis.js';

await withRedis(async (r) => {
  // ...see scripts/apt-usdc-best-pool.ts
});
```
