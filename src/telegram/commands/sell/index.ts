import type { Bot, Context } from 'grammy';
import { commands } from '../../../constants/commands.js';
import { parseSellArgs } from '../general/parse.js';
import { ensureSellAmount, ensureSellToken } from '../general/prompts.js';
import { buildPreview } from './preview.js';
import { state } from '../general/state.js';
import type { BotContext } from '../../types.js';


import { Ed25519PublicKey, Ed25519Signature, AccountAuthenticatorEd25519 } from '@aptos-labs/ts-sdk';
import { BuildScriptComposerTransaction, CallArgument, getModuleInner } from '@aptos-labs/script-composer-sdk';
import { turnkeyClient } from '../../../turnkey/index.js';
import { env } from '../../../config.js';

export function registerSellCommand(btx: BotContext, bot: Bot) {

  // sell command handler.
  bot.command(commands.CMD_SELL, async (ctx) => {
    const userId = ctx.from?.id;
    const text = ctx.message?.text;
    if (!userId || !text) return;

    // Parse args if any
    const args = parseSellArgs(text);
    const tokenSymbol = args.tokenSymbol?.toUpperCase();
    const tokenAddress = args.tokenAddress;
    const tokenIdentifier = tokenSymbol || tokenAddress;
    const token = await ensureSellToken(ctx, userId, tokenIdentifier);
    const amountIn = await ensureSellAmount(ctx, userId, tokenIdentifier, args.amountIn);

    // If token exists and amount is valid, build preview immediately
    if (token && amountIn) {
      await buildPreview(btx, ctx, userId, tokenSymbol, tokenAddress, amountIn);
    } else {
      // store partial state - store as tokenSymbol since buildPreview can handle both formats
      state.set(
        userId,
        {
          tokenSymbol: tokenSymbol || undefined,
          tokenAddress: tokenAddress || undefined,
          amountIn: amountIn || undefined,
        });
    }
  });

  // Sell button from overview
  bot.callbackQuery('sell', async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return ctx.answerCallbackQuery();
    state.set(userId, {});
    await ctx.reply('Let’s sell a token. You can also type /sell SYMBOL AMOUNT or /sell ADDRESS AMOUNT');
    await ctx.answerCallbackQuery();
  });

  // Confirm purchase -> build, sign (Turnkey), and submit
  bot.callbackQuery('sell_confirm', async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return ctx.answerCallbackQuery();
    const s = state.get(userId);
    const hasIdentifier = !!(s && (s as any) && (s.tokenSymbol || ('tokenAddress' in s && (s as any).tokenAddress)));
    if (!(hasIdentifier && s?.amountIn && s?.toType && s?.estimate)) {
      await ctx.answerCallbackQuery({ text: 'Missing details', show_alert: true });
      return;
    }

    try {
      const [found, data] = await btx.firebaseClient.getTelegramUser(userId);
      if (!found || !data) {
        await ctx.answerCallbackQuery({ text: 'No wallet found', show_alert: true });
        return;
      }
      const addressesMap = data.addresses ?? {};
      const recipientList = (addressesMap as Record<string, string[]>).APTOS;
      const recipient = Array.isArray(recipientList) ? recipientList[0] : undefined;
      if (!recipient) {
        await ctx.answerCallbackQuery({ text: 'No APTOS address', show_alert: true });
        return;
      }

      // Amount to sell must be integer atomic units for Aptos ABI; use estimate.amountIn if available.
      const TOKEN_DECIMALS = (s as any).tokenDecimalsFrom ?? 6;
      const tokenInAtomicStr = (() => {
        const estIn = s.estimate?.amountIn;
        if (typeof estIn === 'string' && /^\d+$/.test(estIn)) return estIn; // already atomic integer string for input token
        const humanRaw = (s.amountIn) as any;
        const human = Number(humanRaw);
        if (!Number.isFinite(human)) throw new Error('Invalid token amount to sell');
        const val = Math.round(human * Math.pow(10, TOKEN_DECIMALS));
        if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid computed atomic amount');
        return String(val);
      })();

      const payload = await btx.aptosClient.hyperion.buildSwapPayload({
        currencyA: s.fromType || '0x1::aptos_coin::AptosCoin',
        currencyB: s.toType!,
  currencyAAmount: Number(tokenInAtomicStr),
        slippage: 0.5,
        poolRoute: s.estimate.path || [],
        recipient
      });

      // Build combined transaction using script-composer: (1) optional fee transfer, then (2) swap
      const feeBps = Number(env.HYPERION_BPS_FEE ?? 0);
      const feeCollector = env.FEE_COLLECTOR_APTOS_ADDRESS;
      const feePct = Number.isFinite(feeBps) && feeBps > 0 ? (feeBps / 10000) : 0;
      // For SELL: take fee from APT proceeds (after swap). Compute from estimated APT out (atomic), conservative.
      const estimatedAptOutAtomic = (() => {
        const out = s.estimate?.amountOut;
        if (typeof out === 'string' && /^\d+$/.test(out)) return Number(out);
        const human = Number((s as any).amountOut); // may be set by preview as human APT
        if (Number.isFinite(human)) return Math.round(human * 1e8);
        return 0;
      })();
      const feeAtomic = (feeCollector && feePct > 0 && Number.isFinite(estimatedAptOutAtomic))
        ? Math.trunc(estimatedAptOutAtomic * feePct)
        : 0;

      // Preload ABIs for modules to satisfy types and avoid extra fetches
      const parseFn = (fn: string): { address?: string; module?: string } => {
        const parts = String(fn).split('::');
        if (parts.length >= 2) return { address: parts[0], module: parts[1] };
        return {};
      };

      const aptosConfig = btx.aptosClient.getConfig();
      const aptAccMod = await getModuleInner({
        aptosConfig,
        accountAddress: '0x1',
        moduleName: 'aptos_account',
      }).catch(() => undefined as any);
      const swapFn = (payload as any).function as string;
      const { address: swapAddr, module: swapModule } = parseFn(swapFn);
      const swapMod = (swapAddr && swapModule)
        ? await getModuleInner({ aptosConfig, accountAddress: swapAddr, moduleName: swapModule }).catch(() => undefined as any)
        : undefined;
      const swapFnName = (swapFn.split('::')[2] || '').trim();
      const swapNeedsSigner = !!(swapMod?.abi?.exposed_functions || []).find((f: any) => f?.name === swapFnName && Array.isArray(f?.params) && String(f.params[0] || '').includes('&signer'));

      const rawTxn = await BuildScriptComposerTransaction({
        sender: recipient,
        builder: async (composer) => {
          // Store modules in composer cache if we fetched them
          try {
            if (aptAccMod) {
              await composer.storeModule(aptAccMod, '0x1::aptos_account');
            }
          } catch { }
          try {
            if (swapMod && swapAddr && swapModule) {
              await composer.storeModule(swapMod, `${swapAddr}::${swapModule}`);
            }
          } catch { }
          // First: perform the swap (selling token -> receiving APT)
          await composer.addBatchedCalls({
            function: swapFn as `${string}::${string}::${string}`,
            functionArguments: [
              ...(swapNeedsSigner ? [CallArgument.newSigner(0)] : []),
              ...(((payload as any).functionArguments ?? []) as any[]),
            ],
            typeArguments: (payload as any).typeArguments ?? [],
            options: { allowFetch: true },
            moduleAbi: (swapMod?.abi as any),
          });
          // Then: charge fee in APT from proceeds
          if (feeCollector && feeAtomic > 0) {
            await composer.addBatchedCalls({
              function: '0x1::aptos_account::transfer' as `${string}::${string}::${string}`,
              functionArguments: [CallArgument.newSigner(0), feeCollector, feeAtomic],
              typeArguments: [],
              options: { allowFetch: true },
              moduleAbi: (aptAccMod?.abi as any),
            });
          }
          return composer;
        },
        aptosConfig,
      });

      const subOrgId = data.sub_organization_id;
      const walletId = data.wallet_id;

      if (!subOrgId) {
        await ctx.answerCallbackQuery({ text: 'Wallet configuration issue. Please contact support.', show_alert: true });
        return;
      }

      if (!walletId) {
        await ctx.answerCallbackQuery({ text: 'Wallet configuration issue. Please contact support.', show_alert: true });
        return;
      }

      // Query Turnkey for the account info to get the authoritative public key
      const acctInfo = await turnkeyClient.getAptosAccountInfo({ organizationId: subOrgId, walletId, address: recipient });
      const pubKeyHex: string | undefined = acctInfo?.publicKeyHex;
      if (!pubKeyHex) {
        await ctx.answerCallbackQuery({ text: 'Aptos public key not found. Please contact support.', show_alert: true });
        return;
      }

      const publicKey = new Ed25519PublicKey(Buffer.from(pubKeyHex.replace(/^0x/, ''), 'hex'));
      // Direct Turnkey signing: compute signing message, call Turnkey, build authenticator
      const message = btx.aptosClient.generateSigningMessage(rawTxn);
      const sigBytes = await turnkeyClient.signAptosMessage({ subOrgId, aptosAddress: recipient, message });
      const senderAuthenticator = new AccountAuthenticatorEd25519(publicKey, new Ed25519Signature(sigBytes));
      const pending = await btx.aptosClient.submitSignedTransaction(rawTxn, senderAuthenticator);

      // Wait for confirmation before updating balances and notifying the user
      let finalized: any = null;
      try {
        finalized = await btx.aptosClient.waitForTransaction(pending.hash);
      } catch (e) {
        btx.logger.warn({ e, hash: pending.hash }, 'Transaction confirmation timed out; proceeding optimistically');
      }

      // After confirmation (or timeout), fetch balances and store in Firebase portfolio
      let assetName = 'Asset';
      let boughtBalAmount: string | undefined;
      let aptBalAmount: string | undefined;
      try {
        const boughtType = s.toType!; // could be Coin type (with ::) or FA asset_type (0x...)
        if (boughtType.includes('::')) {
          // Coin standard
          const bal = await btx.aptosClient.getCoinBalanceHuman(recipient, boughtType);
          assetName = boughtType.split('::').at(-1) || 'Asset';
          boughtBalAmount = bal.amount;
          await btx.firebaseClient.upsertSpotAsset(userId, boughtType, assetName, bal.amountAtomic, bal.amount);
        } else {
          // FA standard
          const normHex = (h?: string) => String(h || '').toLowerCase().replace(/^0x/, '').replace(/^0+/, '');

          // 1) Try exact (owner, asset_type)
          let fa = await btx.aptosClient.getFungibleAssetBalanceByAssetType(recipient, boughtType);

          // 2) If not found, retry a couple of times using owner-wide list (indexer lag fallback)
          if (!fa) {
            const target = normHex(boughtType);
            const symTarget = s.tokenSymbol ? String(s.tokenSymbol).toUpperCase() : undefined;
            for (let i = 0; i < 3 && !fa; i++) {
              const list = await btx.aptosClient.getFungibleAssetBalances(recipient);
              let row = list.find((r) => normHex(r.asset_type) === target);
              if (!row && symTarget) {
                row = list.find((r) => String(r.symbol || '').toUpperCase() === symTarget);
              }
              if (row) {
                fa = { amount: row.amount, asset_type: row.asset_type, symbol: row.symbol, decimals: row.decimals } as any;
                break;
              }
              // short backoff before next attempt
              await new Promise((r) => setTimeout(r, 1200));
            }
          }

          if (fa) {
            const decimals = typeof (fa as any).decimals === 'number' ? (fa as any).decimals : 6;
            const human = (Number((fa as any).amount) / Math.pow(10, decimals)).toFixed(Math.min(decimals, 8));
            assetName = (fa as any).symbol || 'Asset';
            boughtBalAmount = human;
            // Prefer the exact asset type if the fallback returned a different one
            const assetKey = (fa as any).asset_type || boughtType;
            await btx.firebaseClient.upsertSpotAsset(userId, assetKey, assetName, (fa as any).amount, human);
          } else {
            btx.logger.warn({ boughtType }, 'No FA balance row found for bought asset after retries');
          }
        }
      } catch (e) {
        btx.logger.warn({ e }, 'Failed to update portfolio spot balance');
      }

      try {
        const apt = await btx.aptosClient.getCoinBalanceHuman(recipient, '0x1::aptos_coin::AptosCoin', 8);
        aptBalAmount = apt.amount;
      } catch (e) {
        btx.logger.warn({ e }, 'Failed to fetch APT balance');
      }

      // Build confirmation message: show APT and the bought asset with explorer links
      const boughtLabel = (assetName || 'Asset').toUpperCase();
      const explorerUrl = `https://explorer.aptoslabs.com/txn/${pending.hash}?network=mainnet`;

      const urlForExplorer = (q: string): string => {
        const isType = q.includes('::');
        const isHexAddr = /^0x[0-9a-fA-F]+$/.test(q);
        const isFaAddr64 = /^0x[0-9a-fA-F]{64}$/.test(q);
        return isType
          ? `https://explorer.aptoslabs.com/coin/${encodeURIComponent(q)}?network=mainnet`
          : (isFaAddr64 || isHexAddr)
            ? `https://explorer.aptoslabs.com/fungible_asset/${encodeURIComponent(q)}?network=mainnet`
            : `https://explorer.aptoslabs.com/search?network=mainnet&q=${encodeURIComponent(q)}`;
      };
      const aptType = '0x1::aptos_coin::AptosCoin';
      const aptUrl = urlForExplorer(aptType);
      const toUrl = urlForExplorer(s.toType!);
      const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const messageText = [
        'Swap Confirmed:',
        '',
        'New Balances:',
        '',
        `- <a href="${aptUrl}">APT</a>: <code>${aptBalAmount ? escapeHtml(aptBalAmount) : ''}</code>`,
        `- <a href="${toUrl}">${escapeHtml(boughtLabel)}</a>: <code>${boughtBalAmount ? escapeHtml(boughtBalAmount) : ''}</code>`,
        '',
        '<b>Explorer link</b>',
        `<a href="${explorerUrl}">${explorerUrl}</a>`,
      ].join('\n');

      await ctx.editMessageText(messageText, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      await ctx.answerCallbackQuery({ text: 'Swap confirmed', show_alert: false });
      state.delete(userId);
    } catch (err) {
      btx.logger.error({ err }, 'sell_confirm failed');
      await ctx.answerCallbackQuery({ text: 'Failed to prepare transaction', show_alert: true });
    }
  });

  bot.callbackQuery('sell_cancel', async (ctx) => {
    const userId = ctx.from?.id;
    if (userId) state.delete(userId);
    await ctx.answerCallbackQuery({ text: 'Cancelled' });
    await ctx.reply('Cancelled.');
  });
}

export { confirmKeyboard } from './keyboards.js';
