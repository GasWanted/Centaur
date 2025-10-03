import { test, expect } from 'vitest';
import { createHyperionClient } from '../src/aptos/apps/hyperion/client.js';
import { env } from '../src/config.js';

// Minimal live test: query how much APT is required to receive 10 UUSDC using estimateFromAmount.
// No pool discovery or candidate scanning — just APT coin type -> provided UUSDC FA address.

const hasKey = !!env.APTOS_GEOMI_MAINNET_INDEXER_API_KEY;

(hasKey ? test : test.skip)('hyperion estimateFromAmount APT -> UUSDC for 10 UUSDC', async () => {
  const client = createHyperionClient();

  const APT = '0x000000000000000000000000000000000000000000000000000000000000000a';
  const UUSDC_FA = '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b';

  const res = await client.estimateFromAmount({
    amount: 10000000,        // 10 UUSDC out (human units; token has 6 decimals)
    from: APT,         // APT input (coin type)
    to: UUSDC_FA,      // target UUSDC (FA address / type id as accepted by API)
    safeMode: true,    // optional: conservative routing; flip to false if you want best-effort
  });

  // Parse APT-in to human units if it looks like an atomic integer (APT has 8 decimals)
  const parseApt = (val: string | number): number => {
    const s = String(val);
    if (/^\d+$/.test(s)) return Number(s) / 1e8;
    const n = Number(s);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const aptIn = parseApt(res.amountIn);
  console.log("APT IN:", aptIn, "for 10 UUSDC out");
  console.log("Route:", (res.path || []).join(' -> '));
  // Basic sanity: should require a positive amount of APT
  expect(Number.isFinite(aptIn) && aptIn > 0).toBe(true);

  // Helpful debug logs (visible when running with `vitest --reporter=verbose`)
  // console.log('APT in (human):', aptIn, 'route:', (res.path || []).join(' -> '));
}, 30000);
