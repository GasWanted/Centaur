// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error elliptic has no types bundled; using require fallback.
import elliptic from 'elliptic';
import { createHash } from 'crypto';
import { env } from '../config.js';

// Using P-256 (prime256v1)
const ec = new (elliptic.ec)('p256');

function sha256Hex(data: string): string {
  return createHash('sha256').update(data).digest('hex');
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str).toString('base64').replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function buildStamp(payload: unknown): string {
  if (!env.TURNKEY_PRIVATE_KEY || !env.TURNKEY_PUBLIC_KEY) {
    throw new Error('TURNKEY_PRIVATE_KEY and TURNKEY_PUBLIC_KEY required for stamping');
  }
  const payloadStr = JSON.stringify(payload);
  // Private key is a hex scalar (no 0x prefix expected)
  const key = ec.keyFromPrivate(env.TURNKEY_PRIVATE_KEY.replace(/^0x/, ''), 'hex');
  const msgHash = sha256Hex(payloadStr);
  const signature = key.sign(msgHash, { canonical: true });
  const derHex = signature.toDER('hex');
  const stamp = {
    publicKey: env.TURNKEY_PUBLIC_KEY,
    scheme: 'SIGNATURE_SCHEME_TK_API_P256',
    signature: derHex,
  } as const;
  return base64UrlEncode(JSON.stringify(stamp));
}
