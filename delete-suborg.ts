#!/usr/bin/env tsx
/**
 * Delete a Turnkey sub-organization by ID.
 *
 * Usage examples:
 *   pnpm tsx scripts/delete-suborg.ts <SUB_ORG_ID>
 *   SUB_ORG_ID=uuid pnpm tsx scripts/delete-suborg.ts
 *   pnpm run delete:suborg -- <SUB_ORG_ID>
 */
import '../src/config.js'; // ensure env is loaded
import { turnkeyClient } from '../src/turnkey/client.js';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

async function promptConfirm(msg: string) {
  const rl = readline.createInterface({ input, output });
  try {
    const ans = (await rl.question(`${msg} (y/N): `)).trim().toLowerCase();
    return ans === 'y' || ans === 'yes';
  } finally {
    rl.close();
  }
}

async function main() {
  const rawArgs = process.argv.slice(2); // skip node & script path
  const flags = new Set<string>();
  const positional: string[] = [];
  for (const a of rawArgs) {
    if (a === '--') continue; // npm run delimiter
    if (a.startsWith('--')) { flags.add(a); continue; }
    positional.push(a);
  }
  const envId = process.env.SUB_ORG_ID;
  const id = envId || positional[0];
  if (!id) {
    console.error('Sub-organization ID required. Pass as first arg or SUB_ORG_ID env var.');
    process.exit(1);
  }
  const force = flags.has('--force') || flags.has('--no-confirm') || process.env.FORCE === '1';
  const jsonOut = flags.has('--json');
  if (!jsonOut) console.log(`Target sub-organization: ${id}`);
  if (!force) {
    const ok = await promptConfirm('Proceed with deletion?');
    if (!ok) {
      if (jsonOut) {
        console.log(JSON.stringify({ aborted: true }));
      } else {
        console.log('Aborted.');
      }
      process.exit(0);
    }
  }
  try {
    const res = await turnkeyClient.deleteSubOrganization(id);
    if (!res.deleted_sub_organization_id) {
      if (jsonOut) {
        console.log(JSON.stringify({ success: false, error: 'NO_ID_RETURNED' }));
      } else {
        console.error('Delete activity finished without returning an ID (check logs).');
      }
      process.exit(2);
    }
    if (jsonOut) {
      console.log(JSON.stringify({ success: true, deleted_sub_organization_id: res.deleted_sub_organization_id }));
    } else {
      console.log('Deleted sub-organization:', res.deleted_sub_organization_id);
    }
  } catch (err: any) {
    if (jsonOut) {
      console.log(JSON.stringify({ success: false, error: err.message || String(err) }));
    } else {
      console.error('Delete failed:', err.message || err);
    }
    process.exit(3);
  }
}

main();
