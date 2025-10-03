import type { Bot } from 'grammy';
import { registerStartCommand } from './start.js';
import { registerBuyCommand } from './buy/index.js';
import { registerSellCommand } from './sell/index.js';
import { registerPortfolioCommand } from './portfolio.js';
import type { BotContext } from '../types.js';

// Register all bot commands here.
export function registerCommands(btx: BotContext, bot: Bot) {
  btx.logger.debug('Registering Telegram commands');
  registerStartCommand(btx, bot);
  registerBuyCommand(btx, bot);
  registerSellCommand(btx, bot);
  registerPortfolioCommand(btx, bot);
}
