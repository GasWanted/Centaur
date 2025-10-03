import type { Bot, Context } from 'grammy';
import { messages } from '../messages.js';
import { InlineKeyboard } from 'grammy';
// Use firebase client from bot context
import { turnkeyClient } from '../../turnkey/index.js';
import { env } from '../../config.js';
import { confirmHyperionInvitation } from '../../aptos/apps/hyperion/invitation.js';
import { BotContext } from '../types.js';

// Register /start command, registers and manages the start functionality of the bot.
export function registerStartCommand(btx: BotContext, bot: Bot) {

  // Start command - entry point for new and existing users
  bot.command('start', async (ctx: Context) => {
    const userId = ctx.from?.id;
    const username = ctx.from?.username;
    if (!userId) return ctx.reply('Missing user id');
    btx.logger.info({ userId, username }, 'Start command invoked');

    try {
      // First screen intro always
      const kb = new InlineKeyboard().text('Continue', 'intro_continue');
      await ctx.reply(messages.INTRO_MESSAGE, { parse_mode: 'HTML', reply_markup: kb });
    } catch (e: any) {
      btx.logger.error(e, 'Start flow error (intro)');
      return ctx.reply('Error during start flow');
    }
  });

  // Handle continue from intro
  bot.callbackQuery('intro_continue', async (ctx) => {
    const userId = ctx.from?.id;
    const username = ctx.from?.username;
    if (!userId) return ctx.answerCallbackQuery();
    try {
      const [found, data] = await btx.firebaseClient.getTelegramUser(userId);
      if (found && data) {
        const aptAddr = data.addresses?.APTOS?.[0] || 'unknown';
        const aptBal = await btx.aptosClient.getCoinBalanceHuman(aptAddr, '0x1::aptos_coin::AptosCoin', 8);
        const overview = messages.ACCOUNT_OVERVIEW_MESSAGE
          .replace(/__APTOS_ADDRESS__/g, aptAddr)
          .replace(/__BALANCE__/g, String(aptBal.amount));
        return ctx.editMessageText(overview, {
          parse_mode: 'HTML', reply_markup: {
            inline_keyboard: [
              [{ text: 'Buy', callback_data: 'buy' }, { text: 'Sell', callback_data: 'sell' }],
              [{ text: 'Portfolio', callback_data: 'portfolio' }, { text: 'Withdraw', callback_data: 'withdraw' }, { text: 'Refresh', callback_data: 'refresh_balance' }]
            ]
          }
        });
      }
      await ctx.editMessageText('Creating wallet...');
      const created = await turnkeyClient.createSubOrganizationAndWallet(String(userId));
      const aptAddr = created.addresses[0] || 'unknown';
      await btx.firebaseClient.registerUserWithSubOrg(
        userId,
        username || null,
        created.sub_organization_id || 'unknown',
        created.wallet_id || 'unknown',
        created.wallet_name,
        aptAddr,
      );
      const balanceObj = await btx.aptosClient.getCoinBalanceHuman(aptAddr, '0x1::aptos_coin::AptosCoin', 8);
      const msg = messages.REGISTRATION_SUCCESS_MESSAGE
        .replace(/__APTOS_ADDRESS__/g, aptAddr)
        .replace(/__BALANCE__/g, String(balanceObj.amount));
      // Fire-and-forget: confirm Hyperion invitation if configured
      const invite = env.HYPERION_INVITATION_CODE ?? '';
      if (invite) {
        confirmHyperionInvitation(invite).catch(() => { });
      }
      return ctx.editMessageText(msg, {
        parse_mode: 'HTML', reply_markup: {
          inline_keyboard: [[{ text: 'Continue', callback_data: 'show_account_overview' }]]
        }
      });
    } catch (e: any) {
      btx.logger.error(e, 'Intro continue error');
      await ctx.answerCallbackQuery({ text: 'Error', show_alert: true });
    }
  });

  // After registration continue button
  bot.callbackQuery('show_account_overview', async (ctx) => {
    try {
      const userId = ctx.from?.id;
      if (!userId) return ctx.answerCallbackQuery();
      const [found, data] = await btx.firebaseClient.getTelegramUser(userId);
      if (!found || !data) {
        await ctx.editMessageText('User not found, run /start again');
        return;
      }
      const aptAddr = data.addresses?.APTOS?.[0] || 'unknown';
      const balanceObj = await btx.aptosClient.getCoinBalanceHuman(aptAddr, '0x1::aptos_coin::AptosCoin', 8);
      const overview = messages.ACCOUNT_OVERVIEW_MESSAGE
        .replace(/__APTOS_ADDRESS__/g, aptAddr)
        .replace(/__BALANCE__/g, String(balanceObj.amount));
      await ctx.editMessageText(overview, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: 'Buy', callback_data: 'buy' },
            { text: 'Sell', callback_data: 'sell' },
            { text: 'Portfolio', callback_data: 'portfolio' },
            { text: 'Withdraw', callback_data: 'withdraw' },
            { text: 'Refresh', callback_data: 'refresh_balance' }
          ]]
        }
      });
    } catch (err) {
      btx.logger.error({ err }, 'show_account_overview failed');
      await ctx.answerCallbackQuery({ text: 'Failed to load overview', show_alert: true });
    }
  });

  // Balance refresh
  bot.callbackQuery('refresh_balance', async (ctx) => {
    try {
      const userId = ctx.from?.id;
      if (!userId) return ctx.answerCallbackQuery();
      const [found, data] = await btx.firebaseClient.getTelegramUser(userId);
      if (!found || !data) return ctx.answerCallbackQuery({ text: 'User missing' });
      const aptAddr = data.addresses?.APTOS?.[0] || 'unknown';
      const balance = await btx.aptosClient.getBalance(aptAddr);
      await ctx.answerCallbackQuery({ text: `Balance: ${balance} APT` });
    } catch (err) {
      btx.logger.error({ err }, 'refresh_balance error');
      await ctx.answerCallbackQuery({ text: 'Error refreshing', show_alert: false });
    }
  });
}
