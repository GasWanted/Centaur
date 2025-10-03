// Default Aptos coin store type
export const APTOS_COIN = '0x1::aptos_coin::AptosCoin';

// Canonical APT token metadata used across the app to avoid dynamic lookups
export const APT_TOKEN = {
	key: 'token:APT:0x000000000000000000000000000000000000000000000000000000000000000a',
	name: 'Aptos Coin',
	assetType: '0x000000000000000000000000000000000000000000000000000000000000000a',
	hyperfluidSymbol: 'APT',
	websiteUrl: 'https://aptosfoundation.org',
	logoUrl: 'https://assets.hyperion.xyz/aptos-token/main/logos/APT.svg',
	coinType: APTOS_COIN,
	decimals: 8,
	isBanned: false,
	coingeckoId: 'aptos',
	faType: '0x000000000000000000000000000000000000000000000000000000000000000a',
	coinMarketcapId: '21794',
	symbol: 'APT',
} as const;