import { Aptos, AptosConfig, Network } from '@aptos-labs/ts-sdk';
import https from 'node:https';
import { URL } from 'node:url';

// Best-practice balance query for Aptos Coin standard:
// - List account coin balances via getAccountCoinsData
// - Fetch coin info to resolve symbol/decimals
// - Filter by symbol 'USDC' (case-insensitive) or by full coin type if provided
//
// Usage:
//   pnpm tsx scripts/get-usdc-balance.ts                           # Default account + filter symbol 'USDC'
//   pnpm tsx scripts/get-usdc-balance.ts <account>                 # Filter symbol 'USDC'
//   pnpm tsx scripts/get-usdc-balance.ts <account> <coin_type>     # Exact coin type override
//
const DEFAULT_ACCOUNT = '0xf64d0f9364df58409aebd28fb5a311e862c9b28bc2f5ad30ad59fdbf2f10f4a3';

async function main() {
    const account = process.argv[2] || DEFAULT_ACCOUNT;
    const coinTypeArg = process.argv[3]; // optional full coin type like 0x...::module::USDC

    const config = new AptosConfig({ network: Network.MAINNET });
    const aptos = new Aptos(config);
    const coinCount = await aptos.getAccountCoinsCount({ accountAddress: account });
    const usdcBalance = await aptos.getAccountCoinAmount({
        accountAddress: account,
        faMetadataAddress: '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b',
    });
    console.log(`USDC Balance for account ${account}: ${usdcBalance}`);
    console.log('Account:', account);
    console.log('Coin Count:', coinCount);
    console.log("CHICKEN");

    // GraphQL indexer helper: use SDK if available, else fetch directly
    const queryIndexer = async (query: string, variables: Record<string, any>) => {
        // Endpoint per network
        const endpoint =
            config.network === Network.MAINNET
                ? 'https://api.mainnet.aptoslabs.com/v1/graphql'
                : config.network === Network.TESTNET
                    ? 'https://api.testnet.aptoslabs.com/v1/graphql'
                    : config.network === Network.DEVNET
                        ? 'https://api.devnet.aptoslabs.com/v1/graphql'
                        : 'https://api.mainnet.aptoslabs.com/v1/graphql';
        // Node https-based POST to avoid relying on global fetch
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
                            headers: {
                                'content-type': 'application/json',
                            },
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
        return data;
    };

    // Normalize hex address for robust comparisons (strip 0x, lowercase, trim leading zeros)
    const normHex = (h?: string) =>
        String(h || '')
            .toLowerCase()
            .replace(/^0x/, '')
            .replace(/^0+/, '');

    // Try FA (Fungible Asset) via indexer first (owner-wide), then filter locally
    try {
        const resAll: any = await queryIndexer(
            `query CoinsData($owner_address: String, $limit: Int, $offset: Int) {\n  current_fungible_asset_balances(\n    where: {owner_address: {_eq: $owner_address}}\n    limit: $limit\n    offset: $offset\n  ) {\n    amount\n    asset_type\n    metadata { name decimals symbol token_standard }\n  }\n}`,
            { owner_address: account, limit: 500, offset: 0 },
        );
        const rows: any[] = resAll?.current_fungible_asset_balances || [];
        // Debug: show how many FA rows we got
        console.log(`[debug] FA rows count: ${rows.length}`);
        if (rows.length) {
            const assetArg = coinTypeArg && !coinTypeArg.includes('::') ? coinTypeArg : undefined;
            const target = assetArg ? normHex(assetArg) : undefined;
            const matches = rows.filter((r) =>
                target ? normHex(String(r?.asset_type || '')) === target : String(r?.metadata?.symbol || '').toUpperCase() === 'USDC',
            );
            // Debug: show matched count and sample
            console.log(`[debug] FA matches count: ${matches.length}`);
            if (target) {
                const sample = rows.find((r) => normHex(String(r?.asset_type || '')) === target);
                if (sample) {
                    console.log('[debug] Matched sample:', JSON.stringify(sample));
                } else {
                    console.log('[debug] No exact asset_type match found in rows');
                }
            }
            if (matches.length) {
                for (const b of matches) {
                    const at: string = b?.asset_type || '';
                    const amtStr: string = String(b?.amount ?? '0');
                    const decimals = Number(b?.metadata?.decimals ?? 6);
                    const symbol = String(b?.metadata?.symbol ?? 'USDC');
                    const human = Number(amtStr) / Math.pow(10, decimals);
                    console.log(`FA AssetType: ${at}`);
                    console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                    console.log('Balance (atomic):', amtStr);
                    console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                }
                return;
            }
        }
    } catch { }

    // If user provided a bare 0x... address, treat it as FA asset_type and query exactly that
    if (coinTypeArg && !coinTypeArg.includes('::')) {
        const assetType = `0x${normHex(coinTypeArg)}`;
        try {
            const resExact: any = await queryIndexer(
                `query ($owner: String!, $at: String!) {\n  current_fungible_asset_balances(\n    where: { owner_address: { _eq: $owner }, asset_type: { _eq: $at } }\n  ) {\n    asset_type\n    amount\n    metadata { symbol decimals }\n  }\n}`,
                { owner: account, at: assetType },
            );
            console.log('[debug] exact FA response:', JSON.stringify(resExact));
            const rows: any[] = resExact?.current_fungible_asset_balances || [];
            if (rows.length) {
                for (const b of rows) {
                    const at: string = b?.asset_type || assetType;
                    const amtStr: string = String(b?.amount ?? '0');
                    const decimals = Number(b?.metadata?.decimals ?? 6);
                    const symbol = String(b?.metadata?.symbol ?? 'USDC');
                    const human = Number(amtStr) / Math.pow(10, decimals);
                    console.log(`FA AssetType: ${at}`);
                    console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                    console.log('Balance (atomic):', amtStr);
                    console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                }
                return;
            }
        } catch { }
        // Owner-wide list fallback and filter equality
        try {
            const resAll2: any = await queryIndexer(
                `query CoinsData($owner_address: String, $limit: Int, $offset: Int) {\n  current_fungible_asset_balances(\n    where: {owner_address: {_eq: $owner_address}}\n    limit: $limit\n    offset: $offset\n  ) {\n    amount\n    asset_type\n    metadata { name decimals symbol token_standard }\n  }\n}`,
                { owner_address: account, limit: 500, offset: 0 },
            );
            const rows2: any[] = resAll2?.current_fungible_asset_balances || [];
            const match = rows2.find((r) => String(r?.asset_type || '').toLowerCase() === assetType.toLowerCase());
            if (match) {
                const amtStr: string = String(match?.amount ?? '0');
                const decimals = Number(match?.metadata?.decimals ?? 6);
                const symbol = String(match?.metadata?.symbol ?? 'USDC');
                const human = Number(amtStr) / Math.pow(10, decimals);
                console.log(`FA AssetType: ${assetType}`);
                console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                console.log('Balance (atomic):', amtStr);
                console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                return;
            }
        } catch { }
        // No exact FA row found; print zero with metadata as last resort
        try {
            const mdRes: any = await queryIndexer(
                `query ($at: String!) {\n  current_fungible_asset_metadata(where: { asset_type: { _eq: $at } }) {\n    asset_type\n    symbol\n    decimals\n  }\n}`,
                { at: assetType },
            );
            const mdRow = (mdRes?.current_fungible_asset_metadata || [])[0];
            const symbol = String(mdRow?.symbol ?? 'USDC');
            const decimals = Number(mdRow?.decimals ?? 6);
            console.log(`FA AssetType: ${assetType}`);
            console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
            console.log('Balance (atomic):', '0');
            console.log('Balance (human):', (0).toFixed(Math.min(decimals, 8)));
            return;
        } catch { }
    }

    // Helper to print a coin balance in human units using coin info.decimals
    const printCoinBalance = async (coinType: string, atomicStr: string) => {
        let decimals = 6; // default if info missing
        let symbol = 'UNKNOWN';
        try {
            const info: any = await (aptos as any).getCoinInfoByCoinType?.({ coinType });
            if (info) {
                const d = Number((info as any)?.decimals ?? (info as any)?.data?.decimals);
                if (Number.isFinite(d)) decimals = d;
                symbol = (info as any)?.symbol ?? (info as any)?.data?.symbol ?? symbol;
            }
        } catch { }
        const human = Number(atomicStr) / Math.pow(10, decimals);
        console.log(`Coin: ${coinType}`);
        console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
        console.log('Balance (atomic):', atomicStr);
        console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
    };

    // ...

    if (coinTypeArg && coinTypeArg.includes('::')) {
        // Exact coin type path provided
        const atomic: any = await aptos.getAccountCoinAmount({
            accountAddress: account,
            coinType: coinTypeArg as `${string}::${string}::${string}`,
        });
        await printCoinBalance(coinTypeArg, String(atomic));
        return;
    }

    // Note: Skipping SDK-based FA balances API due to inconsistent shapes/values; relying on Indexer below.
    const assetArg = coinTypeArg && !coinTypeArg.includes('::') ? coinTypeArg : undefined; // object address

    // Fallback to Indexer GraphQL search by FA asset_type using ilike on normalized hex
    if (assetArg) {
        const owner = account;
        const norm = normHex(assetArg);
        const exact = `0x${norm}`;
        // Owner-wide list then filter locally
        try {
            const resOwner: any = await queryIndexer(
                `query CoinsData($owner_address: String, $limit: Int, $offset: Int) {\n  current_fungible_asset_balances(\n    where: {owner_address: {_eq: $owner_address}}\n    limit: $limit\n    offset: $offset\n  ) {\n    amount\n    asset_type\n    metadata { name decimals symbol token_standard }\n  }\n}`,
                { owner_address: owner, limit: 200, offset: 0 },
            );
            const rowsAll: any[] = resOwner?.current_fungible_asset_balances || [];
            if (Array.isArray(rowsAll) && rowsAll.length) {
                const targetNorm = normHex(exact);
                const filtered = rowsAll.filter((r: any) => normHex(String(r?.asset_type || '')) === targetNorm);
                if (filtered.length) {
                    for (const b of filtered) {
                        const at: string = b?.asset_type || '';
                        const amtStr: string = String(b?.amount ?? '0');
                        const decimals = Number(b?.metadata?.decimals ?? 6);
                        const symbol = String(b?.metadata?.symbol ?? 'USDC');
                        const human = Number(amtStr) / Math.pow(10, decimals);
                        console.log(`FA AssetType: ${at}`);
                        console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                        console.log('Balance (atomic):', amtStr);
                        console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                    }
                    return;
                }
            }
        } catch { }
        // Try exact equality first
        try {
            const resExact: any = await queryIndexer(
                `query ($owner: String!, $at: String!) {\n  current_fungible_asset_balances(\n    where: { owner_address: { _eq: $owner }, asset_type: { _eq: $at } }\n  ) {\n    owner_address\n    asset_type\n    amount\n    metadata { symbol decimals }\n  }\n}`,
                { owner, at: exact },
            );
            const rowsExact: any[] = resExact?.current_fungible_asset_balances || [];
            if (rowsExact.length) {
                for (const b of rowsExact) {
                    const at: string = b?.asset_type || '';
                    const amtStr: string = String(b?.amount ?? '0');
                    let decimals = Number(b?.asset_decimals ?? b?.metadata?.decimals ?? 6);
                    let symbol = String(b?.asset_symbol ?? b?.metadata?.symbol ?? 'USDC');
                    const human = Number(amtStr) / Math.pow(10, decimals);
                    console.log(`FA AssetType: ${at}`);
                    console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                    console.log('Balance (atomic):', amtStr);
                    console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                }
                return;
            }
        } catch { }
        const patternVariants = [
            `%${norm}%`,
            `%0x${norm}%`,
            `%${norm.replace(/^0+/, '')}%`,
        ];
        for (const pat of patternVariants) {
            try {
                const res: any = await queryIndexer(
                    `query ($owner: String!, $pattern: String!) {\n  current_fungible_asset_balances(\n    where: { owner_address: { _eq: $owner }, asset_type: { _ilike: $pattern } }\n    order_by: { amount: desc }\n    limit: 5\n  ) {\n    owner_address\n    asset_type\n    amount\n    metadata { symbol decimals }\n  }\n}`,
                    { owner, pattern: pat },
                );
                const rows: any[] = res?.current_fungible_asset_balances || [];
                if (rows.length) {
                    for (const b of rows) {
                        const at: string = b?.asset_type || '';
                        const amtStr: string = String(b?.amount ?? '0');
                        let decimals = Number(b?.asset_decimals ?? b?.metadata?.decimals ?? 6);
                        let symbol = String(b?.asset_symbol ?? b?.metadata?.symbol ?? 'USDC');
                        const human = Number(amtStr) / Math.pow(10, decimals);
                        console.log(`FA AssetType: ${at}`);
                        console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
                        console.log('Balance (atomic):', amtStr);
                        console.log('Balance (human):', human.toFixed(Math.min(decimals, 8)));
                    }
                    return;
                }
            } catch { }
        }

        // Final FA fallback: fetch metadata and print zero balance for visibility
        try {
            let md: any = undefined;
            try {
                md = await (aptos as any).getFungibleAssetMetadataByAssetType?.({ assetType: exact });
            } catch { }
            if (!md) {
                try {
                    const resMd: any = await queryIndexer(
                        `query ($at: String!) {\n  current_fungible_asset_metadata(where: { asset_type: { _eq: $at } }) {\n    asset_type\n    symbol\n    decimals\n  }\n}`,
                        { at: exact },
                    );
                    const rowsMd: any[] = resMd?.current_fungible_asset_metadata || [];
                    if (rowsMd.length) md = rowsMd[0];
                } catch { }
            }
            const symbol = String(md?.symbol ?? 'USDC');
            const decimals = Number(md?.decimals ?? 6);
            console.log(`FA AssetType: ${exact}`);
            console.log(`Symbol: ${symbol}, Decimals: ${decimals}`);
            console.log('Balance (atomic):', '0');
            console.log('Balance (human):', (0).toFixed(Math.min(decimals, 8)));
            return;
        } catch { }
    }

    // Fallback: discover all Coin balances and pick the USDC entry (Coin standard)
    const coinsList: any[] = await (aptos as any).getAccountCoinsData?.({ accountAddress: account });
    if (!Array.isArray(coinsList)) {
        // Try indexer-based coin query by issuer/module address when a bare address was provided
        if (assetArg) {
            const owner = account;
            const issuer = `0x${normHex(assetArg)}`;
            try {
                const res: any = await queryIndexer(
                    `query ($owner: String!, $issuer: String!) {\n  current_coin_balances(\n    where: { owner_address: { _eq: $owner }, coin_type: { _ilike: $issuer% } }\n    order_by: { amount: desc }\n    limit: 10\n  ) {\n    coin_type\n    amount\n  }\n}`,
                    { owner, issuer },
                );
                const rows: any[] = res?.current_coin_balances || [];
                if (rows.length) {
                    for (const row of rows) {
                        const ct: string = row?.coin_type || '';
                        const amtStr: string = String(row?.amount ?? '0');
                        await printCoinBalance(ct, amtStr);
                    }
                    return;
                }
            } catch { }
        }
        console.error('Failed to fetch account coin balances');
        process.exit(1);
    }
    const coinCandidates: Array<{ coinType: string; amount: string; symbol: string; decimals: number }> = [];
    for (const c of coinsList) {
        const coinType: string = c?.coinType || c?.coin_type || c?.type || '';
        const amtStr: string = String(c?.amount ?? c?.balance ?? c?.value ?? '0');
        if (!coinType) continue;
        try {
            const info: any = await (aptos as any).getCoinInfoByCoinType?.({ coinType });
            const symbol: string = String((info?.symbol ?? info?.data?.symbol ?? '') || '').toUpperCase();
            const decimalsRaw = info?.decimals ?? info?.data?.decimals;
            const decimals = Number.isFinite(Number(decimalsRaw)) ? Number(decimalsRaw) : 6;
            if (symbol === 'USDC') {
                coinCandidates.push({ coinType, amount: amtStr, symbol, decimals });
            }
        } catch { }
    }

    if (coinCandidates.length === 0) {
        console.log('No USDC balance found via FA or Coin standards.');
        console.log('Hint: Provide exact asset type (FA) or coin type path as the second argument for precise query.');
        process.exit(2);
    }

    for (const c of coinCandidates) {
        const human = Number(c.amount) / Math.pow(10, c.decimals);
        console.log(`USDC CoinType: ${c.coinType}`);
        console.log('Balance (atomic):', c.amount);
        console.log('Balance (USDC):', human.toFixed(Math.min(c.decimals, 8)));
    }
}

main().catch((err) => {
    console.error('Error:', err?.message || err);
    process.exit(1);
});
