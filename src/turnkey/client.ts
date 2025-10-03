import pino from 'pino';
import { Turnkey } from "@turnkey/sdk-server";
import type { TurnkeyApiClient } from "@turnkey/sdk-server";
import { env } from '../config.js';
import { sign } from 'crypto';

export interface CreateSubOrgAndWalletResult {
  sub_organization_id: string | undefined;
  wallet_id: string | undefined;
  wallet_name: string;
  addresses: string[];
  root_user_ids: string[];
}

export class TurnkeyClient {
  private readonly logger = pino({ name: 'turnkey', level: env.NODE_ENV === 'production' ? 'info' : 'debug' });
  private readonly endpoint: string = (env.TURNKEY_ENDPOINT && env.TURNKEY_ENDPOINT.length > 0) ? env.TURNKEY_ENDPOINT : 'https://api.turnkey.com';
  private readonly organizationId?: string = env.TURNKEY_ORGANIZATION_ID;
  private readonly privateKeyId?: string = env.TURNKEY_PRIVATE_KEY;
  private readonly publicKeyId?: string = env.TURNKEY_PUBLIC_KEY;

  private turnkeyClient: Turnkey;
  private api: TurnkeyApiClient;

  constructor() {
    if (!this.privateKeyId || !this.publicKeyId) {
      this.logger.warn('TURNKEY_PRIVATE_KEY or TURNKEY_PUBLIC_KEY not set; Turnkey client will fail');
      throw new Error('TURNKEY_PRIVATE_KEY and TURNKEY_PUBLIC_KEY are required');
    }

    if (!this.organizationId) {
      this.logger.warn('TURNKEY_ORGANIZATION_ID not set; some operations will fail');
      throw new Error('TURNKEY_ORGANIZATION_ID is required');
    }

    this.turnkeyClient = new Turnkey({
      apiBaseUrl: "https://api.turnkey.com",
      apiPrivateKey: this.privateKeyId,
      apiPublicKey: this.publicKeyId,
      defaultOrganizationId: "7febb398-ebf1-41f2-bfef-04674c7e89b3",
    });

    this.api = this.turnkeyClient.apiClient();
  }

  /** Poll an activity until completion or failure. Returns the raw `activity.result`. */
  private async pollActivity(
    activityId: string,
    organizationId: string,
    timeoutMs = 60_000,
    intervalMs = 1_000,
  ): Promise<any> {
  
    const start = Date.now();
    let attempt = 0;
    while (true) {
      attempt += 1;
      const payload = { organizationId, activityId } as const;
      try {
        const json = await this.api.getActivity(payload as any);
        const activity = (json as any).activity ?? {};
        const status = activity.status;
        if (env.TURNKEY_VERBOSE) this.logger.debug({ activityId, status, attempt }, 'Poll activity');
        if (status === 'ACTIVITY_STATUS_COMPLETED') {
          return activity.result ?? {};
        }
        if (status === 'ACTIVITY_STATUS_FAILED') {
          throw new Error(`Activity failed: ${JSON.stringify(activity.result)}`);
        }
      } catch (e: any) {
        this.logger.error({ error: e?.message || e, attempt }, 'Error polling for activity');
      }
      if (Date.now() - start > timeoutMs) {
        throw new Error('Timed out waiting for activity completion');
      }
      // Exponential backoff with cap (1s,2s,3s... up to 5s)
      const delay = Math.min(intervalMs * attempt, 5_000);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  /**
   * Create a sub-organization with a single wallet + (optional) predefined accounts.
   */
  async createSubOrganizationAndWallet(
    telegramUserHandle: string,
  ): Promise<CreateSubOrgAndWalletResult> {
  
    if (!this.organizationId) throw new Error('TURNKEY_ORGANIZATION_ID required');
    const walletName = `tg_${telegramUserHandle}`;
    const accounts = [
      {
        curve: 'CURVE_ED25519',
        pathFormat: 'PATH_FORMAT_BIP32',
        path: "m/44'/637'/0'/0'/0'",
        addressFormat: 'ADDRESS_FORMAT_APTOS',
      },
    ];
    const payload = {
      type: 'ACTIVITY_TYPE_CREATE_SUB_ORGANIZATION_V7',
      timestampMs: String(Date.now()),
      organizationId: this.organizationId,
      parameters: {
        subOrganizationName: `${telegramUserHandle}`,
        rootQuorumThreshold: 1,
        rootUsers: [
          {
            userName: 'Root',
            apiKeys: [
              {
                apiKeyName: env.TURNKEY_API_KEY_NAME || 'default',
                publicKey: env.TURNKEY_PUBLIC_KEY,
                curveType: 'API_KEY_CURVE_P256',
              },
            ],
            authenticators: [],
            oauthProviders: [],
          },
        ],
        wallet: {
          walletName,
          accounts,
          mnemonicLength: 12,
        },
        disableEmailRecovery: true,
        disableEmailAuth: true,
        disableSmsAuth: true,
        disableOtpEmailAuth: true,
      },
    } as const;

    const json = await this.api.createSubOrganization(payload as any);
    const activityId: string | undefined = (json as any)?.activity?.id;
    if (!activityId) throw new Error('No activity id returned');
    const result = await this.pollActivity(activityId, this.organizationId);
    const subOrgResult = result.createSubOrganizationResultV7 || {};
    const walletInfo = subOrgResult.wallet || {};
    return {
      sub_organization_id: subOrgResult.subOrganizationId,
      wallet_id: walletInfo.walletId,
      wallet_name: walletName,
      addresses: walletInfo.addresses || [],
      root_user_ids: subOrgResult.rootUserIds || [],
    };
  }

  /** Delete a sub-organization (no key export). */
  async deleteSubOrganization(subOrganizationId: string): Promise<{ deleted_sub_organization_id: string | undefined; }> {
    if (!this.organizationId) throw new Error('TURNKEY_ORGANIZATION_ID required (root org)');

    const payload = {
      type: 'ACTIVITY_TYPE_DELETE_SUB_ORGANIZATION',
      timestampMs: String(Date.now()),
      organizationId: subOrganizationId,
      parameters: { deleteWithoutExport: true },
    } as const;

    this.logger.debug({ subOrganizationId }, 'Submitting delete_sub_organization');
    const json = await this.api.deleteSubOrganization(payload as any);
    const activityId: string | undefined = (json as any)?.activity?.id;
    if (!activityId) throw new Error('Delete submit missing activity id');

    // Poll using SUB ORG first (activity appears to belong to the sub org context when submitted that way)
    if (env.TURNKEY_VERBOSE) this.logger.debug({ activityId, subOrganizationId }, 'Polling delete activity (sub org context)');
    await new Promise((r) => setTimeout(r, 750));
    let result: any;
    try {
      result = await this.pollActivity(activityId, subOrganizationId, 90_000, 1_000);
    } catch (e: any) {
      const msg = e?.message || '';
      if (/does not belong to organization/i.test(msg) || /ORGANIZATION_NOT_FOUND/i.test(msg)) {
        // Fallback: try root org context
        this.logger.warn({ activityId, subOrganizationId }, 'Retrying delete poll under root org context');
        result = await this.pollActivity(activityId, this.organizationId, 90_000, 1_000);
      } else {
        throw e;
      }
    }

    const deleteResult = result.deleteSubOrganizationResult || result.DeleteSubOrganizationResult || result;
    const deletedId = deleteResult?.subOrganizationUuid || deleteResult?.subOrganizationId || deleteResult?.subOrganization || undefined;
    if (!deletedId) {
      this.logger.warn({ result }, 'Delete result did not contain an ID');
    } else {
      this.logger.info({ deletedId }, 'Sub-organization deleted');
    }
    return { deleted_sub_organization_id: deletedId };
  }

  // Sign arbitrary Aptos message bytes (Ed25519) and return signature bytes
  async signAptosMessage(
    options: {
      subOrgId: string;
      aptosAddress: string;
      message: Uint8Array;
    }
  ): Promise<Uint8Array> {
    
    const {
      subOrgId,
      aptosAddress,
      message
    } = options;

    // Convert payload to hex string
    const payloadHex = Buffer.from(message).toString('hex');
    
    // Sign the payload.
    const res = await this.api.signRawPayload({
      organizationId: subOrgId,
      signWith: aptosAddress,
      payload: payloadHex,
      encoding: "PAYLOAD_ENCODING_HEXADECIMAL",
      hashFunction: "HASH_FUNCTION_NOT_APPLICABLE"
    } as any);
    
    // Return the signed signature.
    const signature = Buffer.from(res.r + res.s, 'hex');
    return signature;
  }

  /**
   * Convenience: sign Aptos message bytes (as provided by Aptos SDK remote signer)
   * and return the signature bytes. This simply wraps `signRawPayload` with hex encoding.
   *
   * Inputs:
   * - organizationId: Turnkey org/sub-org that holds the key
   * - signWith: the on-chain Aptos address or Turnkey key identifier
   * - message: raw bytes Aptos SDK asks to sign (Uint8Array)
   *
   * Output: signature as Uint8Array (Ed25519 64-byte signature)
   */
  // Convenience: sign Aptos hex payload and return 0x-prefixed hex signature
  async signAptosHex(
    options: {
      subOrgId: string;
      aptosAddress: string;
      payloadHex: string; // hex string, with or without 0x
    }
  ): Promise<string> {
    const { subOrgId, aptosAddress } = options;
    const payloadHex = options.payloadHex.replace(/^0x/, '');
    const res = await this.api.signRawPayload({
      subOrgId,
      aptosAddress,
      payload: payloadHex,
      encoding: 'hex',
    } as any);
    const sigHex = String((res as any).signature || '').replace(/^0x/, '');
    return `0x${sigHex}`;
  }

  /**
   * Fetch Aptos account info (publicKey and privateKeyId) for a given wallet/address from Turnkey.
   */
  async getAptosAccountInfo(options: {
    organizationId: string;
    walletId: string;
    address: string;
  }): Promise<{ publicKeyHex?: string; privateKeyId?: string } | undefined> {
    const { organizationId, walletId, address } = options;
    try {
      const res = await this.api.getWalletAccounts({ organizationId, walletId } as any);
      const accounts: any[] = (res as any)?.walletAccounts || (res as any)?.accounts || [];

      const want = normalizeHex(address);

      const pickAptosAddress = (a: any): string | undefined => {
        if (typeof a?.address === 'string') return a.address;
        const maps = [a?.addresses, a?.addressMap, a?.addressByChain, a?.address_map, a?.address_by_chain];
        for (const m of maps) {
          if (!m) continue;
          if (typeof m === 'string') return m;
          if (Array.isArray(m)) {
            for (const it of m) {
              const chain = (it?.chain || it?.network || it?.coin || '').toString().toUpperCase();
              if (chain === 'APTOS' && typeof it?.address === 'string') return it.address;
            }
          } else if (typeof m === 'object') {
            for (const key of Object.keys(m)) {
              if (key.toUpperCase() === 'APTOS') {
                const v = (m as any)[key];
                if (typeof v === 'string') return v;
                if (v && typeof v.address === 'string') return v.address;
              }
            }
          }
        }
        return undefined;
      };

      const target = accounts.find((a) => {
        const addr = pickAptosAddress(a);
        return addr && normalizeHex(addr) === want;
      });
      if (!target) return undefined;

      // public key could be at multiple locations
      let pub: any = target?.publicKey ?? target?.public_key ?? undefined;
      const pubMaps = [target?.publicKeys, target?.public_keys, target?.key, target?.privateKey, target?.keys];
      for (const pk of pubMaps) {
        if (!pk) continue;
        if (typeof pk?.publicKey === 'string') { pub = pk.publicKey; break; }
        if (typeof pk?.public_key === 'string') { pub = pk.public_key; break; }
        if (typeof pk?.APTOS === 'string') { pub = pk.APTOS; break; }
        if (typeof pk?.aptos === 'string') { pub = pk.aptos; break; }
      }

      const privateKeyId: string | undefined = target?.privateKeyId
        || target?.private_key_id
        || target?.privateKey?.id
        || target?.key?.id
        || (Array.isArray(target?.keys) ? target.keys.find((k: any) => k?.curve === 'CURVE_ED25519')?.id : undefined)
        || undefined;

      let publicKeyHex = pub ? (String(pub).startsWith('0x') ? String(pub) : `0x${String(pub)}`) : undefined;
      if (!publicKeyHex && privateKeyId) {
        publicKeyHex = await this.getPrivateKeyPublicKey({ organizationId, privateKeyId });
      }
      return { publicKeyHex, privateKeyId };
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'getAptosAccountInfo failed');
      return undefined;
    }
  }

  /** Fetch public key for a specific Turnkey private key id */
  async getPrivateKeyPublicKey(options: { organizationId: string; privateKeyId: string }): Promise<string | undefined> {
    const { organizationId, privateKeyId } = options;
    try {
      const res = await this.api.getPrivateKey({ organizationId, privateKeyId } as any);
      const pk = (res as any)?.privateKey || (res as any)?.private_key || {};
      const pub = pk.publicKey || pk.public_key || undefined;
      if (pub) return String(pub).startsWith('0x') ? String(pub) : `0x${String(pub)}`;
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'getPrivateKeyPublicKey failed');
    }
    return undefined;
  }

  /** Debug helper: list wallet accounts raw for a wallet */
  async debugListWalletAccounts(options: { organizationId: string; walletId: string }): Promise<any[]> {
    const { organizationId, walletId } = options;
    try {
      const res = await this.api.getWalletAccounts({ organizationId, walletId } as any);
      const accounts: any[] = (res as any)?.walletAccounts || (res as any)?.accounts || [];
      return accounts;
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'debugListWalletAccounts failed');
      return [];
    }
  }

  /** Debug helper: get wallet raw */
  async debugGetWallet(options: { organizationId: string; walletId: string }): Promise<any> {
    const { organizationId, walletId } = options;
    try {
      const res = await this.api.getWallet({ organizationId, walletId } as any);
      return res as any;
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'debugGetWallet failed');
      return undefined;
    }
  }

  /** Find a privateKeyId by matching a given public key hex (0x-prefixed or not). */
  async findPrivateKeyIdByPublicKeyHex(options: { organizationId: string; publicKeyHex: string }): Promise<string | undefined> {
    const { organizationId } = options;
    const want = normalizeHex(options.publicKeyHex);
    try {
      const res = await this.api.getPrivateKeys({ organizationId } as any);
      const keys: any[] = (res as any)?.privateKeys || (res as any)?.private_keys || (res as any)?.keys || [];
      for (const k of keys) {
        const pub = k?.publicKey || k?.public_key || k?.APTOS || k?.aptos || undefined;
        const pkHex = pub ? normalizeHex(String(pub)) : undefined;
        if (pkHex && pkHex === want) {
          return k?.id || k?.privateKeyId || k?.private_key_id || undefined;
        }
      }
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'findPrivateKeyIdByPublicKeyHex failed');
    }
    return undefined;
  }

  /** Try to resolve privateKeyId for an Aptos address within a wallet. */
  async findPrivateKeyIdByAptosAddress(options: { organizationId: string; walletId: string; address: string }): Promise<string | undefined> {
    const { organizationId, walletId, address } = options;
    const want = normalizeHex(address);
    // 1) Try accounts endpoint first
    try {
      const res = await this.api.getWalletAccounts({ organizationId, walletId } as any);
      const accounts: any[] = (res as any)?.walletAccounts || (res as any)?.accounts || [];
      const pickAptosAddress = (a: any): string | undefined => {
        if (typeof a?.address === 'string') return a.address;
        const maps = [a?.addresses, a?.addressMap, a?.addressByChain, a?.address_map, a?.address_by_chain];
        for (const m of maps) {
          if (!m) continue;
          if (typeof m === 'string') return m;
          if (Array.isArray(m)) {
            for (const it of m) {
              const chain = (it?.chain || it?.network || it?.coin || '').toString().toUpperCase();
              if (chain === 'APTOS' && typeof it?.address === 'string') return it.address;
            }
          } else if (typeof m === 'object') {
            for (const key of Object.keys(m)) {
              if (key.toUpperCase() === 'APTOS') {
                const v = (m as any)[key];
                if (typeof v === 'string') return v;
                if (v && typeof v.address === 'string') return v.address;
              }
            }
          }
        }
        return undefined;
      };
      for (const a of accounts) {
        const addr = pickAptosAddress(a);
        if (addr && normalizeHex(addr) === want) {
          const privateKeyId: string | undefined = a?.privateKeyId
            || a?.private_key_id
            || a?.privateKey?.id
            || a?.key?.id
            || (Array.isArray(a?.keys) ? a.keys.find((k: any) => (k?.curve || k?.curveType || '').toString().toUpperCase().includes('ED25519'))?.id : undefined);
          if (privateKeyId) return privateKeyId;
        }
      }
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'findPrivateKeyIdByAptosAddress: accounts lookup failed');
    }

    // 2) Fallback: If there's exactly one ED25519 private key in this org, assume it's the Aptos key
    try {
      const res = await this.api.getPrivateKeys({ organizationId } as any);
      const keys: any[] = (res as any)?.privateKeys || (res as any)?.private_keys || (res as any)?.keys || [];
      const ed = keys.filter((k: any) => (k?.curve || k?.curveType || '').toString().toUpperCase().includes('ED25519'));
      if (ed.length === 1) {
        return ed[0]?.id || ed[0]?.privateKeyId || ed[0]?.private_key_id || undefined;
      }
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'findPrivateKeyIdByAptosAddress: list keys failed');
    }
    return undefined;
  }

  /** List private keys for an organization (id, curve, publicKey). */
  async listPrivateKeys(options: { organizationId: string }): Promise<Array<{ id: string; curve?: string; publicKey?: string }>> {
    const { organizationId } = options;
    try {
      const res = await this.api.getPrivateKeys({ organizationId } as any);
      const keys: any[] = (res as any)?.privateKeys || (res as any)?.private_keys || (res as any)?.keys || [];
      return keys.map((k: any) => ({
        id: k?.id || k?.privateKeyId || k?.private_key_id,
        curve: k?.curve || k?.curveType,
        publicKey: k?.publicKey || k?.public_key,
      })).filter((k) => !!k.id);
    } catch (e: any) {
      this.logger.warn({ e: e?.message || e }, 'listPrivateKeys failed');
      return [];
    }
  }
}

function normalizeHex(input: string): string {
  return (input || '').toLowerCase().replace(/^0x/, '');
}

export const turnkeyClient = new TurnkeyClient();
