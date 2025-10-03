import { Bot } from 'grammy';
import pino from 'pino';
import { env } from './config.js';
import { registerCommands } from './telegram/commands/index.js';
import { commands as cmd } from './constants/commands.js';
import { FirebaseClient } from './firebase/client.js';
import { GeneralAptosClient } from './aptos/apps/general/client.js';
import { RedisService } from './redis/client.js';
import { BotContext } from './telegram/types.js';

// Create the logger at module scope so it's available in error handlers
const logger = pino({ level: env.NODE_ENV === 'production' ? 'info' : 'debug' });

// Main function to initialize and start the bot.
async function main() {

  logger.info('Logger Loaded ...');

  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);
  bot.catch((err) => {
    logger.error({ err }, 'Bot error');
  });

  logger.info('Telegram Bot Initialized ...');

  // Create the Aptos client
  const aptosClient = new GeneralAptosClient(logger);

  logger.info('Aptos Client Initialized ...');

  // Setting up firebase client (authenticates in constructor)
  const firebaseClient = new FirebaseClient(logger);

  logger.info('Firebase Client Initialized ...');

  const redis = new RedisService(logger);

  logger.info('Redis Client Initialized ...');

  // Setting up clients
  const botContext: BotContext = {
    logger,
    aptosClient,
    firebaseClient,
    redis
  };

  // Register command handlers and pass the bot context.
  registerCommands(botContext, bot);

  // Publish slash commands to Telegram client
  try {
    await bot.api.setMyCommands([
      { command: cmd.CMD_START, description: 'Start or manage your wallet' },
      { command: cmd.CMD_BUY, description: 'Buy a token (e.g. /buy USDC 20)' },
      { command: cmd.CMD_SELL, description: 'Sell a token (e.g. /sell USDC 20)' },
      { command: cmd.CMD_WITHDRAW, description: 'Withdraw funds' },
      { command: cmd.CMD_PORTFOLIO, description: 'View your portfolio' },
    ]);
  } catch (e) {
    logger.warn({ e }, 'Failed to set bot commands');
  }

  await bot.start();
  logger.info('Bot started.');
}

main().catch((err) => {
  logger.error({ err }, 'Fatal startup error');
  process.exit(1);
});
