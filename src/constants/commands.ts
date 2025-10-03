export const commands = {
  CMD_START: 'start',
  CMD_HELP: 'help',
  CMD_BUY: 'buy',
  CMD_SELL: 'sell',
  CMD_WITHDRAW: 'withdraw',
  CMD_PORTFOLIO: 'portfolio',
  // CMD_BACKUP: 'backup',
} as const;
export type CommandKey = keyof typeof commands;
