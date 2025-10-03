import pino from 'pino';
import { HyperionSDK } from '@hyperionxyz/sdk';
// initHyperionSDK is runtime-exported but not declared in root types; import anyway and suppress TS complaints.
// @ts-ignore
import { initHyperionSDK } from '@hyperionxyz/sdk';
import { Network } from '@aptos-labs/ts-sdk';
import { env } from '../../../config.js';

export interface HyperionSwapEstimate {
  amountOut: string; // output token amount (raw integer string)
  amountIn: string;  // input token amount (raw integer string)
  path: string[];    // pool route
}

export interface HyperionSwapParams {
  currencyA: string;      // token type (FA type)
  currencyB: string;      // token type (FA type)
  currencyAAmount?: number | string; // optional if using amountIn path (atomic integer)
  currencyBAmount?: number | string; // optional if using amountOut path (atomic integer)
  slippage: number;       // e.g. 0.1 = 0.1%
  poolRoute: string[];    // route from estimate
  recipient: string;      // address (can be empty for sender)
}


export class HyperionClient {
  private readonly logger = pino({ name: 'hyperion' });
  private sdk: HyperionSDK;

  constructor(apiKey?: string) {
    this.sdk = initHyperionSDK({
      network: Network.MAINNET,
      APTOS_API_KEY: apiKey || env.APTOS_GEOMI_MAINNET_INDEXER_API_KEY
    });
    this.logger.debug('Hyperion SDK initialized');
  }

  async fetchAllPools() {
    return this.sdk.Pool.fetchAllPools();
  }

  /**
   * Estimate output amount (and path) for a swap from -> to given input amount (estToAmount)
   */
  async estimateToAmount(params: { amount: number; from: string; to: string; safeMode?: boolean }): Promise<HyperionSwapEstimate> {
    const { amount, from, to, safeMode = false } = params;
    const res = await this.sdk.Swap.estToAmount({ amount, from, to, safeMode });
    return res; // already matches interface keys
  }

  /**
   * Estimate input amount (and path) for a swap from -> to given output amount (estFromAmount)
  */
  async estimateFromAmount(params: { amount: number; from: string; to: string; safeMode?: boolean }): Promise<HyperionSwapEstimate> {
    const { amount, from, to, safeMode = false } = params;
    const rest = await this.sdk.Swap.estFromAmount({ amount, from, to, safeMode });
    return rest;
  }

  /**
   * Build a swap transaction payload once you have path and amounts.
   * Provide either currencyAAmount or currencyBAmount.
   */
  async buildSwapPayload(params: HyperionSwapParams) {
    const payload = await this.sdk.Swap.swapTransactionPayload(params as any);
    // Defensive fix: some SDK versions may return `null` for optional numeric args
    // which breaks Aptos ts-sdk BigInt conversion. Sanitize by replacing nulls with 0
    // and coercing numeric values to safe integers.
    try {
      if (payload && Array.isArray((payload as any).functionArguments)) {
        const args = (payload as any).functionArguments.map((arg: any) => {
          if (arg === null || arg === undefined) return 0; // default to 0 for optional u64
          if (typeof arg === 'number') {
            // Ensure integers only; Aptos u64 cannot accept floats
            if (!Number.isFinite(arg)) return 0;
            return Math.trunc(arg);
          }
          return arg;
        });
        return { ...(payload as any), functionArguments: args } as any;
      }
    } catch (e) {
      this.logger.warn({ err: (e as Error)?.message }, 'Failed to sanitize Hyperion payload');
    }
    return payload;
  }
}

// Singleton instance
let hyperionInstance: HyperionClient | null = null;

/**
 * Get or create the Hyperion client singleton instance.
 * This ensures we only create one client throughout the application.
 */
export function getHyperionClient(apiKey?: string): HyperionClient {
  if (!hyperionInstance) {
    hyperionInstance = new HyperionClient(apiKey);
  }
  return hyperionInstance;
}

// For explicit initialization during app startup
export function initHyperionClient(apiKey?: string): HyperionClient {
  hyperionInstance = new HyperionClient(apiKey);
  return hyperionInstance;
}

// Only for testing - allows resetting the singleton
export function resetHyperionClient(): void {
  hyperionInstance = null;
}
