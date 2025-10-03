import type { Context } from 'grammy';
import { state } from '../general/state.js';
// Token lookup helpers are provided by the Redis client module
import { extractCanonicalTypeFromKey, TokenInfo } from '../../../redis/client.js';
import { formatSellPreview } from '../general/format.js';
import { env } from '../../../config.js';
import { APT_TOKEN } from '../../../aptos/apps/general/constants.js';
import { BotContext } from '../../types.js';

/**
 * Convert a raw numeric amount into a human amount using token decimals.
 *
 * Contract:
 * - If val is an integer string (e.g., "123456"), treat it as atomic units and scale by 10^decimals
 * - Otherwise, try Number(val) directly (covers SDKs that already return human floats)
 * - Returns 0 for invalid inputs
 */
function toHuman(val: string | number, tokenDecimals: number): number {
  const s = String(val);
  // If it's an integer string, treat it as atomic units and scale by decimals
  if (/^\d+$/.test(s)) return Number(s) / 10 ** tokenDecimals;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Convert a human-readable token amount into atomic units using token decimals.
 *
 * Notes:
 * - Uses Number math with rounding. This is sufficient for typical 6–10 decimals and modest inputs.
 * - For very large amounts or precision-critical flows, prefer BigInt/decimal libraries.
 */
function toAtomic(human: number, tokenDecimals: number): number {
  if (!Number.isFinite(human) || human <= 0) return 0;
  const factor = 10 ** tokenDecimals;
  // Round to nearest integer of atomic units to avoid tiny FP drift (e.g., 0.1 * 1e6)
  const val = Math.round(human * factor);
  return val;
}

/**
 * Build a swap preview for selling a token with APT using Hyperion estimates.
 *
 * High-level flow:
 * 1) Bootstrap context and tracing helpers
 * 2) Load TokenList (symbol ↔ metadata), open a short-lived Redis client for pool metadata
 * 3) Try to pick a best APT↔SYMBOL pool:
 *    - Prefer precomputed priority entries in Redis (fast path)
 *    - Otherwise, scan known pools by TVL to find a plausible pair
 * 4) Construct candidate lists of fromTypes (APT variants) and toTypes (SYMBOL variants)
 * 5) Probe Hyperion for routes:
 *    - Quick sanity filtering by estimating 1 APT → SYMBOL to discard weak pairs
 *    - Fast probe to find a working to-amount route, then run inverse estimateFromAmount for desiredOut (token)
 *    - If inverse fails or looks suspicious, fall back to a doubling + binary search using estimateToAmount
 * 6) Close Redis, compute fee info from pool IDs, prettify labels, compute fees, enforce min trade, store state
 * 7) Reply with a formatted preview message and confirmation keyboard
 */
export async function buildPreview(
  btx: BotContext,
  ctx: Context,
  userId: number,
  tokenSymbol?: string,
  tokenAddress?: string,
  amountIn?: number,
): Promise<void> {

  // We'll use direct Redis helpers for token metadata lookups
  // Use the shared Redis client from BotContext to avoid extra connections
  const r = btx.redis.raw;
  let toType: string | undefined;
  let fromType: string | undefined;
  let estimate: { amountOut: string; amountIn: string; path: string[] } | undefined;
  let tokenAddresses: string[] = [];
  let tokenDecimals = 6; // default, USDC.
  // Derive args to support both call shapes
  const sym: string | undefined = tokenSymbol;
  const addrArg: string | undefined = typeof tokenAddress === 'string' && (tokenAddress.startsWith('0x') || tokenAddress.includes('::')) ? tokenAddress : undefined;

  try {

    // Default toType to canonical APT; can be overridden later if needed
    toType = APT_TOKEN.faType;

    // Initialize token list for either symbol or address lookup.
    let tokens: TokenInfo[] | null = [];

    // If token symbol is specified attempt to get the priority token for the symbol.
    if (sym) {

      // Use priority token from Redis (indexer decides the best match). Extract only target token type and address.
      let priorityFound = false;
      try {

        // First attempt to get it directly, assuming the user entered the correct symbol.
        const priority = await btx.redis.getPriorityTokenForSymbol(sym);
        if (priority) {
          priorityFound = true;

          // Resolve a type string for routing (Coin/Fungible Asset type fields only)
          fromType = priority.faType;

          // Apply decimals if available
          if (priority.decimals !== undefined) {
            const d = Number(priority.decimals);
            if (Number.isFinite(d) && d > 0) tokenDecimals = d;
          }
        }
      } catch (err) {
        btx.logger?.warn?.({ err }, 'buildPreview: failed during priority lookup');
      }

      // If priority lookup failed, tell the user their symbol was bad.
      if (!priorityFound) {
        await ctx.reply(`Token symbol "${sym}" not found. Try a different symbol or provide a direct token address.`);
        return;
      }

    } else if (addrArg) {
      // If token address is specified, get all tokens matching that address, there should only be one.
      // We can use that address directly to trade, no need to filter for pools.
      tokens = await btx.redis.getTokensByAddress(addrArg);
      if (!tokens || tokens.length === 0) {
        await ctx.reply(`Token not found for address "${addrArg}". Try a different address or provide a symbol instead.`);
        return;
      }
      // Resolve a canonical type for routing from token metadata (prefer explicit fields)
      const resolvedFromAddr = (tokens[0].faType || tokens[0].assetType || tokens[0].coinType) as string | undefined;
      if (resolvedFromAddr) {
        fromType = resolvedFromAddr;
      } else {
        await ctx.reply(`Address "${addrArg}" is not a supported token type. Example address: 0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b or try a symbol.`);
        return;
      }
      // Apply decimals if available
      const d = Number(tokens[0].decimals);
      if (Number.isFinite(d) && d > 0) tokenDecimals = d;
    }
  } catch (err) {
    btx.logger?.warn?.({ err }, 'buildPreview: failed during priority lookup');
  }

  // Convert desired token-out amount into atomic units (multiply by 10^decimals)
  const amountInAtomic = toAtomic(amountIn ?? 0, tokenDecimals);


  console.log("ESTIMATE INPUT:", { amountInAtomic, fromType, toType });
  // Attempt to estimate to amount based on the from/to amounts, only if inputs are ready
  if (toType && fromType && amountInAtomic) {
    estimate = await btx.aptosClient.hyperion.estimateToAmount(
      { amount: amountInAtomic, from: fromType, to: toType, safeMode: false },
    );
    console.log("ESTIMATE RESULT:", estimate);
  }

  if (!toType || !fromType || !estimate) {
    await ctx.reply(`Could not prepare estimate for ${toType ?? 'token'}. Try a different token or amount.`);
    return;
  }

  // Derive fee info from Redis via pool ids in path
  const feeInfo: { poolId: string; feeRate?: string }[] = [];
  try {
    for (const pid of (estimate.path || [])) {
      const key = `hyperion:pool:${pid}`;
      const p = await r.hgetall(key);
      if (Object.keys(p).length) feeInfo.push({ poolId: pid, feeRate: (p as any).pool?.feeRate || (p as any).feeRate });
      else feeInfo.push({ poolId: pid });
    }
  } catch (e) {
    // Use the bot logger; avoid crashing the whole flow on fee info failure
    btx.logger.warn({ err: e }, 'Failed to load fee info from Redis');
  }

  // If toType is a plain address (FA), include it for display/links
  if (
    toType &&
    toType.startsWith('0x') &&
    !toType.includes('::') &&
    !tokenAddresses.includes(toType)
  ) {
    tokenAddresses.push(toType);
  }

  // Display labels (SELL): Token To is canonical APT; Token From is the token being sold
  const APT_CANON = '0x1::aptos_coin::AptosCoin';
  const toTypeDisplay: string = APT_CANON;
  let fromTypeDisplay: string | undefined = fromType;
  // If fromType is a plain address (FA), try to resolve a canonical coin/asset type for display using the symbol
  if (!fromTypeDisplay?.includes('::') && sym) {
    try {
      const t = await btx.redis.getPriorityTokenForSymbol(sym);
      const preferred = t?.faType || t?.assetType || t?.coinType;
      if (typeof preferred === 'string' && preferred.includes('::')) {
        fromTypeDisplay = preferred;
      }
    } catch {
      // non-fatal; keep existing fromType
    }
  }

  // Humanize estimated APT out (estimate.amountOut can be atomic or human)
  const aptOutHuman = (() => {
    const s = String(estimate.amountOut);
    if (/^\d+$/.test(s)) return Number(s) / 1e8;
    const n = Number(estimate.amountOut);
    return Number.isFinite(n) ? n : 0;
  })();

  // Fee math for SELL: fee is taken from APT proceeds
  const feeBps = Number(env.HYPERION_BPS_FEE ?? 0);
  const feePct = Number.isFinite(feeBps) && feeBps > 0 ? (feeBps / 10000) : 0;
  const aptNetHuman = Math.max(0, aptOutHuman * (1 - feePct));
  const aptFeeHuman = Math.max(0, aptOutHuman - aptNetHuman);

  // Build preview text
  const preview = formatSellPreview({
    tokenSymbol: sym || 'TOKEN',
    amountApt: aptOutHuman,
    toType: toTypeDisplay,
    fromType: fromTypeDisplay || fromType!,
    estimate,
    feeInfo,
    tokenAddresses,
    tokenDecimals,
    feeBps,
    aptFeeHuman,
    aptTotalHuman: aptNetHuman,
  });

  // Enforce minimum trade size before showing confirmation
  const MIN_APT = Number(env.SELL_MIN_APT ?? 2.5);
  const belowMin = !Number.isFinite(aptNetHuman) || aptNetHuman < MIN_APT;
  if (belowMin) {
    const shown = Number.isFinite(aptNetHuman) ? aptNetHuman : 0;
    const shownStr = shown
      .toFixed(4)
      .replace(/\.0+$/, '')
      .replace(/(\.\d*?)0+$/, '$1');
    await ctx.reply(
      `Minimum trade size is ${MIN_APT} APT. Your net proceeds would be ${shownStr} APT after fee. Please increase the amount and try again.`,
    );
    return;
  }

  // Persist preview state and send message
  state.set(userId, {
    tokenSymbol: sym,
    tokenAddress: addrArg,
    amountIn: amountIn,             // Token amount to sell (human input)
    amountOut: aptOutHuman,         // Estimated APT to receive (human)
    toType,
    fromType,
    estimate,
    tokenDecimalsTo: 8,               // Decimals for APT (receiving)
    tokenDecimalsFrom: tokenDecimals, // Decimals for token being sold
  });

  await ctx.reply(preview, {
    parse_mode: 'HTML',
    reply_markup: (await import('./keyboards.js')).confirmKeyboard(),
  });
}
