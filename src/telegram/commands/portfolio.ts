import type { Bot, Context } from 'grammy';
import { InlineKeyboard } from 'grammy';
import { commands } from '../../constants/commands.js';
import type { BotContext } from '../types.js';


function portfolioKeyboard() {
  return new InlineKeyboard()
    .text('SPOT', 'portfolio_spot')
    .text('Perps (Coming Soon)', 'portfolio_perps');
}

function fmtHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function urlForExplorerAsset(q: string): string | undefined {
  if (!q) return undefined;
  const isType = q.includes('::');
  const isHexAddr = /^0x[0-9a-fA-F]+$/.test(q);
  const isFaAddr64 = /^0x[0-9a-fA-F]{64}$/.test(q);
  return isType
    ? `https://explorer.aptoslabs.com/coin/${encodeURIComponent(q)}?network=mainnet`
    : (isFaAddr64 || isHexAddr)
      ? `https://explorer.aptoslabs.com/fungible_asset/${encodeURIComponent(q)}?network=mainnet`
      : undefined;
}

function parsePortfolioArgs(text?: string): 'spot' | 'perps' | undefined {
  if (!text) return undefined;
  // Extract after '/portfolio' (optionally with @botname)
  const m = text.match(/^\s*\/portfolio(?:@[A-Za-z0-9_]+)?\s*(.*)$/i);
  const rest = (m?.[1] || '').trim().toLowerCase();
  if (rest.startsWith('spot')) return 'spot';
  if (rest.startsWith('perp') || rest === 'perps') return 'perps';
  return undefined;
}

async function handleSpot(btx: BotContext, ctx: Context) {
  const userId = ctx.from?.id;
  if (!userId) {
    try { await ctx.answerCallbackQuery({ text: 'No user context', show_alert: true }); } catch {}
    return await ctx.reply('No user context');
  }
  try {
    // Authenticate Firebase lazily
    try { /* already authenticated at startup */ } catch (e) {
      try { await ctx.answerCallbackQuery({ text: 'Wallet not initialized', show_alert: true }); } catch {}
      return await ctx.reply('Wallet not initialized. Please set up your account first.');
    }
  const [found, record] = await btx.firebaseClient.getTelegramUser(userId);
    if (!found || !record) {
      try { await ctx.answerCallbackQuery({ text: 'No wallet found', show_alert: true }); } catch {}
      return await ctx.reply('No wallet found. Use /start to register.');
    }
    const walletAddr = record.addresses?.APTOS?.[0] || record.addresses?.aptos?.[0];
    // Fetch live APT balance and include as a linked list item
    const aptType = '0x1::aptos_coin::AptosCoin';
    let aptBalanceLine: string | undefined;
    if (walletAddr) {
      try {
        const apt = await btx.aptosClient.getCoinBalanceHuman(walletAddr, aptType, 8);
        const url = urlForExplorerAsset(aptType)!;
        aptBalanceLine = `• <a href="${fmtHtml(url)}">APT</a>: <b>${fmtHtml(apt.amount)}</b>`;
      } catch {}
    }
    const spot = record.portfolio?.spot || {};
    const items = Object.values(spot);
    if (!items.length) {
      const header = walletAddr ? `<b>Wallet</b>: <code>${fmtHtml(walletAddr)}</code>` : undefined;
      await ctx.editMessageText([
        '<b>Spot Portfolio</b>',
        header,
        'No spot assets yet.'
      ].filter(Boolean).join('\n'), { parse_mode: 'HTML' });
      await ctx.answerCallbackQuery();
      return;
    }
    // Sort by assetName, then address
    items.sort((a: any, b: any) => (String(a.assetName||'').localeCompare(String(b.assetName||'')) || String(a.assetAddress||'').localeCompare(String(b.assetAddress||''))));
    const lines: string[] = [];
    if (aptBalanceLine) lines.push(aptBalanceLine);
    items.forEach((it: any) => {
      const name = String(it.assetName || 'Asset');
      const addr = String(it.assetAddress || '');
      const amt = String(it.amount || it.amountHuman || it.amountAtomic || '0');
      const url = urlForExplorerAsset(addr);
      const nameLinked = url ? `<a href="${fmtHtml(url)}">${fmtHtml(name)}</a>` : fmtHtml(name);
      lines.push(`• ${nameLinked}: <b>${fmtHtml(amt)}</b>`);
    });
    const header = walletAddr ? `<b>Wallet</b>: <code>${fmtHtml(walletAddr)}</code>` : undefined;
    const body = [
      '<b>Spot Portfolio</b>',
      header,
      ...lines,
    ].filter(Boolean).join('\n');
    try { await ctx.editMessageText(body, { parse_mode: 'HTML' }); }
    catch { await ctx.reply(body, { parse_mode: 'HTML' }); }
    try { await ctx.answerCallbackQuery(); } catch {}
  } catch (err) {
  btx.logger.error({ err }, 'portfolio_spot failed');
    try { await ctx.answerCallbackQuery({ text: 'Failed to load portfolio', show_alert: true }); } catch {}
  }
}

async function handlePerps(ctx: Context) {
  try {
    await ctx.answerCallbackQuery({ text: 'Coming soon', show_alert: false });
    await ctx.reply('Perps portfolio is coming soon.');
  } catch {}
}

export function registerPortfolioCommand(btx: BotContext, bot: Bot) {
  bot.command(commands.CMD_PORTFOLIO, async (ctx) => {
    btx.logger.info({ userId: ctx.from?.id, text: ctx.message?.text }, 'Slash /portfolio invoked');
    const mode = parsePortfolioArgs(ctx.message?.text);
    if (mode === 'spot') return handleSpot(btx, ctx);
    if (mode === 'perps') return handlePerps(ctx);
    const kb = portfolioKeyboard();
    await ctx.reply('Choose portfolio type:', { reply_markup: kb });
  });

  // Fallback for cases where command parsing might not trigger (e.g., mentions, some group contexts)
  bot.hears(/^\/portfolio(?:@[A-Za-z0-9_]+)?(?:\s+.*)?$/i, async (ctx) => {
    btx.logger.info({ userId: ctx.from?.id, text: ctx.message?.text }, 'Hears /portfolio fallback');
    const mode = parsePortfolioArgs(ctx.message?.text);
    if (mode === 'spot') return handleSpot(btx, ctx);
    if (mode === 'perps') return handlePerps(ctx);
    const kb = portfolioKeyboard();
    await ctx.reply('Choose portfolio type:', { reply_markup: kb });
  });
  // Allow opening via menu button
  bot.callbackQuery('portfolio', async (ctx) => {
    const kb = portfolioKeyboard();
    try {
      await ctx.editMessageReplyMarkup({ reply_markup: kb });
    } catch {
      await ctx.reply('Choose portfolio type:', { reply_markup: kb });
    }
    await ctx.answerCallbackQuery();
  });
  bot.callbackQuery('portfolio_spot', (ctx) => handleSpot(btx, ctx));
  bot.callbackQuery('portfolio_perps', handlePerps);
}
