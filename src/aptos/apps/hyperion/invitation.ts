import https from 'node:https';
import { URL } from 'node:url';
import pino from 'pino';
import { env } from '../../../config.js';

const logger = pino({ name: 'hyperion-invite' });

const ENDPOINT = 'https://api.hyperion.xyz/v1/graphql';
const MUTATION = `
  mutation confirmInvitationMutation($invitationCode: String = "") {
    api{
      confirmInvitation(invitationCode: $invitationCode)
    }
  }
`;

function postJson(urlStr: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    try {
      const url = new URL(urlStr);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      const bearer = env.HYPERION_BEARER_TOKEN;
      if (typeof bearer === 'string' && bearer.length > 0) headers['authorization'] = `Bearer ${bearer}`;
      const req = https.request(
        {
          method: 'POST',
          hostname: url.hostname,
          path: url.pathname + url.search,
          protocol: url.protocol,
          headers,
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              const json = JSON.parse(data || '{}');
              resolve(json);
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
}

export async function confirmHyperionInvitation(invitationCode: string): Promise<boolean> {
  try {
    const resp = await postJson(ENDPOINT, { query: MUTATION, variables: { invitationCode } });
    const ok = Boolean(resp?.data?.api?.confirmInvitation);
    if (!ok) logger.warn({ resp }, 'Hyperion confirmInvitation returned falsy');
    return ok;
  } catch (err: any) {
    logger.warn({ err: err?.message || err }, 'Hyperion confirmInvitation failed');
    return false;
  }
}
