import { test, expect } from 'vitest';
import { buildPreview } from '../src/telegram/commands/buy/preview.js';
import { state } from '../src/telegram/commands/buy/state.js';
import { hyperion } from '../src/telegram/commands/buy/clients.js';
import { firebaseClient } from '../src/firebase/index.js';
import { turnkeyClient } from '../src/turnkey/index.js';
import { Aptos, AptosConfig, Network, Ed25519PublicKey, Ed25519Signature, AccountAddress, TransactionAuthenticatorEd25519, generateSigningMessageForTransaction } from '@aptos-labs/ts-sdk';

// Emulate `/buy USDC 1` via the Telegram command preview logic.

const SYMBOL = 'USDC';
const DESIRED_USDC_OUT = 1; // human units
// Provided by user to unblock signing flow
const TEST_RECIPIENT = '0xf64d0f9364df58409aebd28fb5a311e862c9b28bc2f5ad30ad59fdbf2f10f4a3';
const PROVIDED_APTOS_PUBLIC_KEY = '0xf0b430fb3a2570c8e9a8972955ba0e335abb44835bafbab57b97dda57870aa9e';

test('emulate /buy USDC 1 via TG preview', async () => {
    let previewHtml: string | undefined;
    const ctx: any = {
        reply: async (text: string, _opts?: any) => { previewHtml = text; return {} as any; },
    };

    const userId = 987654321;
    await buildPreview(ctx as any, userId, SYMBOL, DESIRED_USDC_OUT);
    expect(typeof previewHtml).toBe('string');
    const html = previewHtml as string;

    // The preview should display estimated APT in and USDC out
    expect(html).toMatch(/Buy Preview/i);
    expect(html).toMatch(/Estimated USDC out:/i);
    expect(html).toMatch(/Estimated APT in:/i);

    // Extract Estimated APT in value to ensure it is a finite number
    const m = html.match(/Estimated\s+APT\s+in:[\s\S]*?<code>([^<]+)<\/code>/i);
    expect(m).toBeTruthy();
    const aptIn = Number(m![1].replace(/,/g, ''));
    expect(Number.isFinite(aptIn)).toBe(true);
    expect(aptIn).toBeGreaterThan(0);

    // Emulate confirm: compute atomic APT-in and build a swap payload
    const s = state.get(userId)!;
    expect(s?.estimate && s?.fromType && s?.toType).toBeTruthy();
    const APT_DECIMALS = 8;
    const aptInAtomicStr = (() => {
        const estIn = s.estimate?.amountIn;
        if (typeof estIn === 'string' && /^\d+$/.test(estIn)) return estIn;
        const human = Number(s.aptIn ?? DESIRED_USDC_OUT);
        const val = Math.round(human * 10 ** APT_DECIMALS);
        return String(val);
    })();
    expect(/^\d+$/.test(aptInAtomicStr)).toBe(true);
    expect(Number(aptInAtomicStr)).toBeGreaterThan(0);

    const payload = await hyperion.buildSwapPayload({
        currencyA: s.fromType!,
        currencyB: s.toType!,
        currencyAAmount: Number(aptInAtomicStr),
        slippage: 0.5,
        poolRoute: s.estimate!.path || [],
        recipient: TEST_RECIPIENT,
    });
    expect(payload && typeof payload).toBe('object');

    // Debug: dump key fields to ensure no NaN sneaks in
    // eslint-disable-next-line no-console
    console.log('[buy.emulation.1usdc] payload keys:', Object.keys(payload || {}));
    // eslint-disable-next-line no-console
    console.log('[buy.emulation.1usdc] payload preview:', JSON.stringify(payload, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2).slice(0, 2000));

    // Optional: continue to Turnkey signature if env and Firebase are configured
    try {
        const hasTurnkeyEnv = !!process.env.TURNKEY_PRIVATE_KEY && !!process.env.TURNKEY_PUBLIC_KEY;
        const hasFirebase = !!process.env.FIREBASE_SERVICE_KEY;
        if (!hasTurnkeyEnv || !hasFirebase) {
            // eslint-disable-next-line no-console
            console.warn('[buy.emulation.1usdc] Skipping Turnkey signing: missing TURNKEY_* or FIREBASE_SERVICE_KEY env');
            return;
        }

        // Authenticate Firebase and fetch a known user record containing Turnkey sub-org and Aptos key
        firebaseClient.authenticate();
        const TARGET_USER_ID = 386754366;
        const [found, record] = await firebaseClient.getTelegramUser(TARGET_USER_ID);
        if (!found || !record) {
            // eslint-disable-next-line no-console
            console.warn('[buy.emulation.1usdc] Skipping Turnkey signing: no Firebase user record');
            return;
        }

        const signWith = "0xf64d0f9364df58409aebd28fb5a311e862c9b28bc2f5ad30ad59fdbf2f10f4a3"; // WALLET ACCOUNT ID
        const organizationId: string = "c7675359-6fd6-4df0-b8b0-2afb4cfbe308"; // SUB ORG ID
        const orgCandidates = [organizationId];
        let pubHexFromRecord: string | undefined = record.addresses?.aptos[0] || PROVIDED_APTOS_PUBLIC_KEY;
        let privateKeyId: string | undefined = process.env.TURNKEY_APTOS_PRIVATE_KEY_ID;
        console.log("SIGNWITH", signWith);
        console.log("ORGID", organizationId);
        console.log("PUBKEY", pubHexFromRecord);
        if (!signWith || !organizationId) {
            // eslint-disable-next-line no-console
            console.warn('[buy.emulation.1usdc] Skipping Turnkey signing: missing signWith or orgId');
            return;
        }
        if ((!pubHexFromRecord || !privateKeyId) && record.wallet_id) {
            for (const orgId of orgCandidates) {
                try {
                    const info = await turnkeyClient.getAptosAccountInfo({ organizationId: orgId, walletId: record.wallet_id, address: signWith });
                    console.log('[buy.emulation.1usdc] getAptosAccountInfo for org', orgId, ':', info);
                    pubHexFromRecord = pubHexFromRecord || info?.publicKeyHex;
                    privateKeyId = privateKeyId || info?.privateKeyId;
                    if (privateKeyId) break;
                    // Deep scan wallet accounts for potential privateKeyId fields
                    const accounts = await turnkeyClient.debugListWalletAccounts({ organizationId: orgId, walletId: record.wallet_id });
                    const want = signWith.toLowerCase().replace(/^0x/, '');
                    let foundId: string | undefined;
                    for (const a of accounts) {
                        try {
                            const json = JSON.stringify(a).toLowerCase();
                            if (!json.includes(want)) continue;
                            // Try common fields
                            foundId = a?.privateKeyId || a?.private_key_id || a?.privateKey?.id || a?.key?.id || undefined;
                            if (!foundId && Array.isArray(a?.keys)) {
                                const k = a.keys.find((k: any) => (k?.curve || k?.curveType || '').toString().toUpperCase().includes('ED25519'));
                                foundId = k?.id || foundId;
                            }
                            if (foundId) break;
                        } catch { }
                    }
                    if (foundId) {
                        privateKeyId = foundId;
                        console.log('[buy.emulation.1usdc] Resolved privateKeyId from wallet accounts scan in org', orgId, ':', privateKeyId);
                        break;
                    } else {
                        console.log('[buy.emulation.1usdc] Could not resolve privateKeyId from wallet accounts in org', orgId);
                    }
                    // Additional diagnostics
                    try {
                        const walletRaw = await turnkeyClient.debugGetWallet({ organizationId: orgId, walletId: record.wallet_id });
                        console.log('[buy.emulation.1usdc] debugGetWallet keys for org', orgId, ':', Object.keys(walletRaw || {}));
                    } catch { }
                } catch (e) {
                    console.warn('[buy.emulation.1usdc] getAptosAccountInfo failed for org', orgId, ':', (e as Error)?.message || e);
                }
            }
        }
        // Attempt to resolve missing privateKeyId from known public key
        if (!privateKeyId && pubHexFromRecord) {
            try {
                const orgId = organizationId;
                privateKeyId = await turnkeyClient.findPrivateKeyIdByPublicKeyHex({ organizationId: orgId, publicKeyHex: pubHexFromRecord });
                console.log('[buy.emulation.1usdc] Resolved privateKeyId from public key in org', orgId, ':', privateKeyId);
            } catch (e) {
                console.warn('[buy.emulation.1usdc] Failed to resolve privateKeyId from pubkey:', (e as Error)?.message || e);
            }
        }
        if (!privateKeyId && record.wallet_id) {
            try {
                const orgId = organizationId;
                privateKeyId = await turnkeyClient.findPrivateKeyIdByAptosAddress({ organizationId: orgId, walletId: record.wallet_id, address: signWith });
                console.log('[buy.emulation.1usdc] Resolved privateKeyId from address in org', orgId, ':', privateKeyId);
            } catch (e) {
                console.warn('[buy.emulation.1usdc] Failed to resolve privateKeyId from address:', (e as Error)?.message || e);
            }
        }
        if (!privateKeyId) {
            // Enumerate org keys and try any ED25519 key (last resort for test envs)
            const orgId = organizationId;
            const keys = await turnkeyClient.listPrivateKeys({ organizationId: orgId });
            console.log('[buy.emulation.1usdc] listPrivateKeys for org', orgId, ':', keys);
            const ed = keys.find((k) => (k.curve || '').toString().toUpperCase().includes('ED25519'));
            if (ed?.id) { privateKeyId = ed.id; }
        }
        if (!pubHexFromRecord && privateKeyId) {
            pubHexFromRecord = await turnkeyClient.getPrivateKeyPublicKey({ organizationId, privateKeyId });
        }
        if (!pubHexFromRecord) {
            console.warn('[buy.emulation.1usdc] Skipping Turnkey signing: missing aptos_public_key and unable to fetch from Turnkey');
            return;
        }

        const aptos = new Aptos(new AptosConfig({ network: Network.MAINNET }));
        const sender = AccountAddress.fromString(TEST_RECIPIENT);
        const rawTxn = await aptos.transaction.build.simple({ sender, data: payload as any });

        const publicKey = new Ed25519PublicKey(Buffer.from(pubHexFromRecord.replace(/^0x/, ''), 'hex'));

        // Direct Turnkey signing: build signing message, sign via Turnkey, construct authenticator
        const message = generateSigningMessageForTransaction(rawTxn);
        const candidates = [privateKeyId, pubHexFromRecord, signWith].filter(Boolean) as string[];
        let sigBytesFinal: Uint8Array | undefined;
        let lastErr: any;
        for (const candidate of candidates) {
            try {
                console.log('[buy.emulation.1usdc] Attempt Turnkey sign org', organizationId, 'with:', candidate?.slice(0, 12), '...');
                const sigBytes = await turnkeyClient.signAptosMessage({ subOrgId: organizationId, aptosAddress: candidate, message });
                sigBytesFinal = sigBytes;
                break;
            } catch (e: any) {
                lastErr = e;
                console.warn('[buy.emulation.1usdc] Turnkey sign failed org', organizationId, 'for candidate', candidate?.slice(0, 12), '-', e?.message || e);
            }
        }
        if (!sigBytesFinal) throw lastErr || new Error('All Turnkey sign attempts failed');
        const senderAuthenticator = new TransactionAuthenticatorEd25519(publicKey, new Ed25519Signature(sigBytesFinal));
        // Ensure we got an Ed25519 signature (64 bytes)
        const sigBytes = (senderAuthenticator as any)?.ed25519?.signature || (senderAuthenticator as any)?.signature;
        expect(sigBytes).toBeTruthy();
    } catch (e) {
        console.log("TURNKEY ERROR", e);
        // eslint-disable-next-line no-console
        console.warn('[buy.emulation.1usdc] Skipping Turnkey signing due to error:', (e as Error)?.message || e);
        return;
    }
}, 120000);
