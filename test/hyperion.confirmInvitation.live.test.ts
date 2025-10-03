import { test } from 'vitest';
import https from 'node:https';
import { URL } from 'node:url';

const ACCOUNT = '0xbf4975a355c01f242b45f056c833322634bfa203ac5b41f27d281a78bd662330';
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
      const bearer = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhZGRyZXNzIjoiMHhkYWY0M2FkMWJiNWZlYjk1NTQ4NTFjMjZiYTQzYjk0YzA4OThkODgxYTljZjcyMjU3MjUyYmVhZTc2ZWM1OTVlIiwiaHR0cHM6Ly9oYXN1cmEuaW8vand0L2NsYWltcyI6eyJ4LWhhc3VyYS1hbGxvd2VkLXJvbGVzIjpbInVzZXIiLCJhZG1pbiJdLCJ4LWhhc3VyYS1kZWZhdWx0LXJvbGUiOiJ1c2VyIiwieC1oYXN1cmEtdXNlci1pZCI6IjB4ZGFmNDNhZDFiYjVmZWI5NTU0ODUxYzI2YmE0M2I5NGMwODk4ZDg4MWE5Y2Y3MjI1NzI1MmJlYWU3NmVjNTk1ZSIsIngtaGFzdXJhLXVzZXItcm9sZSI6InVzZXIifSwiaWF0IjoxNzU5MjcwNTgyLCJleHAiOjE3NTkzNTY5ODJ9.blKkZm2qgBqcB-E8WN-j7_1WuZC56bf2pSDoc8ETHZs";
      if (bearer) headers['authorization'] = `Bearer ${bearer}`;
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

// Live test: requires process.env.HYPERION_INVITATION_CODE
// Will skip silently if the env var is missing to avoid false negatives in CI.
// It performs a POST to Hyperion GraphQL and logs the raw reply.
(test as any)('hyperion confirmInvitation live (logs reply)', async () => {
  const code = process.env.HYPERION_INVITATION_CODE || "MjTnbw";
  if (!code) {
    console.warn('[hyperion.confirmInvitation] Skipping test: missing HYPERION_INVITATION_CODE env');
    return;
  }
  const payload = { query: MUTATION, variables: { invitationCode: code } };
  const resp = await postJson(ENDPOINT, payload);
  console.log('[hyperion.confirmInvitation] account', ACCOUNT, 'reply:', JSON.stringify(resp));
});
