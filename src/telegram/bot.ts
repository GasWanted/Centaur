import { Bot, InlineKeyboard } from 'grammy';
import { env } from '../config.js';
import { FirebaseClient } from '../firebase/client.js';
import { turnkeyClient } from '../turnkey/index.js';
import { commands } from '../constants/commands.js';
import { messages as msgConsts } from '../constants/messages.js';
import pino from 'pino';

const logger = pino({ name: 'tg-bot' });

export class TelegramBot {
  private bot?: Bot;
  private firebase?: FirebaseClient;
  //   private aptos = new AptosClient();
  //   private hyperion = new HyperionClient();
  // Token list initialization moved into command flows; no global TokenList here

  async init() {
    if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Missing TELEGRAM_BOT_TOKEN');
    this.firebase = new FirebaseClient(logger);
    this.bot = new Bot(env.TELEGRAM_BOT_TOKEN);
    this.registerHandlers();
  }

  private registerHandlers() {
    if (!this.bot) return;

    this.bot.command(commands.CMD_START, async (ctx) => {
      const keyboard = new InlineKeyboard().text('Continue', 'continue_wallet_creation');
      await ctx.reply(msgConsts.WELCOME_MESSAGE, { reply_markup: keyboard });
    })

    this.bot.callbackQuery('continue_wallet_creation', async (ctx) => {
      const user = ctx.from;
      try {
        const [found, data] = await this.firebase!.getTelegramUser(user.id);
        if (found && data) {
          await ctx.editMessageText('Already registered');
          return;
        }
        await ctx.editMessageText('Creating wallet...');
        const created = await turnkeyClient.createSubOrganizationAndWallet(String(user.id));
        await ctx.editMessageText(`Wallet created with id ${created.wallet_id}`);
      } catch (e: any) {
        logger.error(e, 'Continue flow failed');
        await ctx.editMessageText('Error during registration');
      }
    });
  }

  async run() {
    if (!this.bot) await this.init();
    await this.bot!.start({ drop_pending_updates: true });
    logger.info('Telegram bot running');
  }
}
