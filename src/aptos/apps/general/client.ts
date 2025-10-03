import { Aptos, AptosConfig, Network, AccountAddressInput, generateSigningMessageForTransaction } from '@aptos-labs/ts-sdk';
import https from 'node:https';
import { URL } from 'node:url';
import type { AccountAuthenticator } from '@aptos-labs/ts-sdk';
import type { Logger } from 'pino';
import { APTOS_COIN } from './constants.js';
import { getHyperionClient, HyperionClient } from '../hyperion/client.js';

export class GeneralAptosClient {
	private readonly logger: Logger;
	private readonly aptos: Aptos;
	private readonly config: AptosConfig;
	/** Shared Hyperion client instance available via aptos.hyperion */
	public readonly hyperion: HyperionClient;

	constructor(logger: Logger) {
		this.logger = logger;
		this.config = new AptosConfig({ network: Network.MAINNET });
		this.aptos = new Aptos(this.config);
		// Initialize and expose a shared Hyperion client instance
		this.hyperion = getHyperionClient();
		this.logger.debug(
			{ network: this.config.network, fullnode: (this.config as any).fullnode },
			'Initialized Aptos client',
		);
	}

	getConfig(): AptosConfig {
		return this.config;
	}

	/** Return the balance (in Octas) for an account address. */
	async getBalance(accountAddress: AccountAddressInput): Promise<number> {
		try {
			const amount: any = await this.aptos.getAccountCoinAmount({ accountAddress, coinType: APTOS_COIN });
			const num = Number(amount);
			return Number.isNaN(num) ? 0 : num; // still defensive
		} catch (err: any) {
			this.logger.error({ err, accountAddress }, 'getBalance failed');
			throw new Error(`Failed to fetch APT balance for ${accountAddress}: ${err?.message || err}`);
		}
	}

	/** Get account coin amount (atomic integer as string) */
	async getAccountCoinAmount(accountAddress: AccountAddressInput, faMetadataAddress: string): Promise<string> {
		try {
			const amount: any = await this.aptos.getAccountCoinAmount({ accountAddress, faMetadataAddress });
			return String(amount);
		} catch (err: any) {
			this.logger.error({ err, accountAddress, faMetadataAddress }, 'getAccountCoinAmount failed');
			throw new Error(`Failed to fetch coin amount for ${accountAddress} and ${faMetadataAddress}: ${err?.message || err}`);
		}
	}

	// -------------------------- Indexer helpers and FA balances --------------------------

	/** Post a GraphQL query to the Aptos indexer using HTTPS (no global fetch dependency). Returns the data field. */
	private async queryIndexer<T = any>(query: string, variables: Record<string, any>): Promise<T> {
		const endpoint = 'https://api.mainnet.aptoslabs.com/v1/graphql';

		const postJson = (urlStr: string, payload: any): Promise<any> =>
			new Promise((resolve, reject) => {
				try {
					const url = new URL(urlStr);
					const req = https.request(
						{
							method: 'POST',
							hostname: url.hostname,
							path: url.pathname + url.search,
							protocol: url.protocol,
							headers: { 'content-type': 'application/json' },
						},
						(res) => {
							let data = '';
							res.setEncoding('utf8');
							res.on('data', (chunk) => (data += chunk));
							res.on('end', () => {
								try {
									const json = JSON.parse(data || '{}');
									resolve(json?.data ?? json);
								} catch (e) {
									reject(e);
								}
							});
						},
					);
					req.on('error', reject);
					req.write(JSON.stringify(payload));
					req.end();
				} catch (e) {
					reject(e);
				}
			});

		const data = await postJson(endpoint, { query, variables });
		return data as T;
	}

	/** Normalize hex address (strip 0x, lowercase, trim leading zeros). */
	private normHex(h?: string): string {
		return String(h || '').toLowerCase().replace(/^0x/, '').replace(/^0+/, '');
	}

	/** List FA balances for an owner via indexer. */
	async getFungibleAssetBalances(owner: AccountAddressInput): Promise<Array<{ amount: string; asset_type: string; symbol?: string; decimals?: number }>> {
		try {
			const res: any = await this.queryIndexer(
				`query CoinsData($owner_address: String, $limit: Int, $offset: Int) {\n  current_fungible_asset_balances(\n    where: {owner_address: {_eq: $owner_address}}\n    limit: $limit\n    offset: $offset\n  ) {\n    amount\n    asset_type\n    metadata { name decimals symbol token_standard }\n  }\n}`,
				{ owner_address: owner, limit: 500, offset: 0 },
			);
			const rows: any[] = res?.current_fungible_asset_balances || [];
			return rows.map((r) => ({
				amount: String(r?.amount ?? '0'),
				asset_type: String(r?.asset_type || ''),
				symbol: r?.metadata?.symbol,
				decimals: typeof r?.metadata?.decimals === 'number' ? r.metadata.decimals : undefined,
			}));
		} catch (err) {
			this.logger.error({ err, owner }, 'getFungibleAssetBalances failed');
			return [];
		}
	}

	/** Get a specific FA balance by exact asset_type for an owner. Returns undefined if none. */
	async getFungibleAssetBalanceByAssetType(owner: AccountAddressInput, assetType: string): Promise<{ amount: string; asset_type: string; symbol?: string; decimals?: number } | undefined> {
		const at = `0x${this.normHex(assetType)}`;
		try {
			const res: any = await this.queryIndexer(
				`query ($owner: String!, $at: String!) {\n  current_fungible_asset_balances(\n    where: { owner_address: { _eq: $owner }, asset_type: { _eq: $at } }\n  ) {\n    asset_type\n    amount\n    metadata { symbol decimals }\n  }\n}`,
				{ owner, at },
			);
			const rows: any[] = res?.current_fungible_asset_balances || [];
			const row = rows[0];
			if (!row) return undefined;
			return {
				amount: String(row?.amount ?? '0'),
				asset_type: String(row?.asset_type || at),
				symbol: row?.metadata?.symbol,
				decimals: typeof row?.metadata?.decimals === 'number' ? row.metadata.decimals : undefined,
			};
		} catch (err) {
			this.logger.error({ err, owner, assetType }, 'getFungibleAssetBalanceByAssetType failed');
			return undefined;
		}
	}

	/** Convenience: Get USDC FA balance by asset_type if provided, else by symbol match among owner balances. */
	async getUSDCFaBalance(owner: AccountAddressInput, faAssetType?: string): Promise<{ amountAtomic: string; amount: string; decimals: number; assetType: string } | undefined> {
		if (faAssetType) {
			const row = await this.getFungibleAssetBalanceByAssetType(owner, faAssetType);
			if (row) {
				const decimals = typeof row.decimals === 'number' ? row.decimals : 6;
				const human = (Number(row.amount) / Math.pow(10, decimals)).toFixed(Math.min(decimals, 8));
				return { amountAtomic: row.amount, amount: human, decimals, assetType: row.asset_type };
			}
		}
		const list = await this.getFungibleAssetBalances(owner);
		const match = list.find((r) => String(r.symbol || '').toUpperCase() === 'USDC');
		if (!match) return undefined;
		const decimals = typeof match.decimals === 'number' ? match.decimals : 6;
		const human = (Number(match.amount) / Math.pow(10, decimals)).toFixed(Math.min(decimals, 8));
		return { amountAtomic: match.amount, amount: human, decimals, assetType: match.asset_type };
	}

	/** Build a raw transaction from a sender and an entry function payload */
	async buildRawTransaction(sender: AccountAddressInput, data: any): Promise<any> {
		try {
			return await this.aptos.transaction.build.simple({ sender, data });
		} catch (err: any) {
			this.logger.error({ err }, 'buildRawTransaction failed');
			throw err;
		}
	}

	/** Generate the Aptos signing message bytes for a raw transaction */
	generateSigningMessage(rawTxn: any): Uint8Array {
		return generateSigningMessageForTransaction(rawTxn);
	}

	/** Submit a raw transaction with an AccountAuthenticator */
	async submitSignedTransaction(rawTxn: any, senderAuthenticator: AccountAuthenticator): Promise<any> {
		try {
			return await this.aptos.transaction.submit.simple({ transaction: rawTxn, senderAuthenticator });
		} catch (err: any) {
			this.logger.error({ err }, 'submitSignedTransaction failed');
			throw err;
		}
	}

	/** Wait for a transaction to be confirmed (success or failure). */
	async waitForTransaction(
		transactionHash: string,
		opts: { timeoutMs?: number; intervalMs?: number } = {}
	): Promise<any> {
		const timeoutMs = opts.timeoutMs ?? 90_000;
		const intervalMs = opts.intervalMs ?? 1_000;
		const start = Date.now();
		// eslint-disable-next-line no-constant-condition
		while (true) {
			try {
				const tx: any = await (this.aptos as any).getTransactionByHash?.({ transactionHash });
				if (tx) {
					// If pending type, keep waiting
					const t = String(tx.type || '').toLowerCase();
					if (t.includes('pending')) {
						// continue
					} else {
						return tx; // finalized, success may be checked by caller via tx.success
					}
				}
			} catch (e: any) {
				// If not found yet, continue polling; otherwise log and break
				// Many nodes return 404/NotFound for a bit before index catches up
				const msg = String(e?.message || '');
				if (!/not\s*found|404/i.test(msg)) {
					this.logger.warn({ e: msg, transactionHash }, 'waitForTransaction: unexpected error');
				}
			}
			if (Date.now() - start > timeoutMs) {
				throw new Error(`Timed out waiting for transaction ${transactionHash}`);
			}
			await new Promise((r) => setTimeout(r, intervalMs));
		}
	}

	/** Get account coin amount (atomic integer as string) */
	async getCoinBalanceAtomic(accountAddress: AccountAddressInput, coinType: string): Promise<string> {
		try {
			const amt: any = await this.aptos.getAccountCoinAmount({ accountAddress, coinType: coinType as `${string}::${string}::${string}` });
			// Return as string to avoid precision loss
			return String(amt);
		} catch (err: any) {
			this.logger.error({ err, accountAddress, coinType }, 'getCoinBalanceAtomic failed');
			throw err;
		}
	}

	/** Get human-readable balance using coin decimals. Returns { amountAtomic, amount, decimals }.
	 * If decimals not provided, uses a simple heuristic: APT=8 decimals, otherwise 6.
	 */
	async getCoinBalanceHuman(accountAddress: AccountAddressInput, coinType: string, decimalsHint?: number): Promise<{ amountAtomic: string; amount: string; decimals: number; }> {
		const atomic = await this.getCoinBalanceAtomic(accountAddress, coinType);
		const decimals = Number.isFinite(decimalsHint) && typeof decimalsHint === 'number'
			? decimalsHint
			: (coinType === '0x1::aptos_coin::AptosCoin' ? 8 : 6);
		const divisor = 10 ** decimals;
		const num = Number(atomic) / (divisor || 1);
		// Use fixed decimals, trim trailing zeros
		const amount = (divisor ? num.toFixed(Math.min(decimals, 8)) : String(num)).replace(/\.0+$/, '').replace(/(\.[0-9]*?)0+$/, '$1');
		return { amountAtomic: atomic, amount, decimals };
	}
}

export function createGeneralAptosClient(logger: Logger): GeneralAptosClient {
	return new GeneralAptosClient(logger);
}

