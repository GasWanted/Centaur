// Telegram bot message constants (HTML formatting)
export const messages = {
  INTRO_MESSAGE: `🐴💵 <b>Centaur Aptos Trading Bot</b>\n\nThe fastest and most advanced Aptos trading bot built to put you in full control.\n\nWith more features than other Aptos bots and lightning-fast execution, <b>Centaur</b> sets the standard for on-chain trading.\n\n<b>Learn More</b>\n• Channel: @centaur_trading_bot\n• Website: <i>Coming soon</i>\n• X: <i>Coming soon</i>\n\n<b>Bot Commands</b>\n<code>/start</code> – start the bot\n<code>/help</code> – list commands\n<code>/backup</code> – backup settings`,
  WELCOME_MESSAGE: `⚠️ <b>WARNING: DO NOT CLICK</b> on any ADs at the top of Telegram, they are NOT from us and most likely SCAMS.\n\nTelegram now displays ADS in our bots without our approval. Centaur will NEVER advertise any links, airdrop claims, airdrop claim forms, groups or discounts on fees.\n\n🐴 <b>Welcome to Centaur - Advanced Aptos Trading</b>\n\nCentaur gives you institutional-grade speed, precision and control for trading on Aptos.\n\nWith advanced features and optimized performance, Centaur helps you navigate Aptos markets with confidence.\n\n🔑 <b>Key Features:</b>\n• Low-latency execution\n• Strategy & automation (coming soon)\n• Real-time token + liquidity monitoring\n• Secure key management (non-custodial)\n\n📱 <b>Available Commands:</b>\n/start - Start the bot\n/help - Show all commands\n/backup - Backup your settings\n\nNeed assistance?\nWebsite: <i>Coming Soon</i>\nSupport: @centaur_support\n\nStart your Aptos trading journey with Centaur! 🚀`,
  HELP_MESSAGE: `🔍 <b>Centaur Bot Commands:</b>\n\n<b>Basic Commands:</b>\n/start - Initialize the bot\n/help - Display this help message\n/backup - Backup your settings and data\n\n<b>Trading Commands:</b>\n<i>Coming Soon</i>\n\n<b>Settings Commands:</b>\n<i>Coming Soon</i>\n\nNeed help? Contact @centaur_support`,
  BACKUP_MESSAGE: `💾 <b>Backup Process Initiated</b>\n\nYour settings and data will be backed up securely.\n<i>Feature Coming Soon</i>`,
  REGISTRATION_SUCCESS_MESSAGE: `🐴 <b>Centaur Wallet Created</b>\n\n🏦 <b>Current Balance:</b> __BALANCE__ APT\n\n🔵 <b>Fund Your Wallet:</b> Send at least 3 APT to power transactions.\n\nAptos Address: <code>__APTOS_ADDRESS__</code>\n(tap to copy)\n\n<b>Next:</b> Press Continue to view your dashboard and actions.\n\nNeed assistance?\nWebsite: <i>Coming Soon</i>\nSupport: @centaur_support`,
  ACCOUNT_OVERVIEW_MESSAGE: `⚠️ <b>WARNING:</b> Ignore Telegram ads above— they are not from us.\n\n🐴 <b>Centaur Dashboard</b>\n\n💰 <b>Account</b>\n• Balance: __BALANCE__ APT\n• Address: <code>__APTOS_ADDRESS__</code> (tap to copy)\n\nUse <b>Refresh</b> to update your balance.\n\n⚡️ <b>Quick Actions</b>\nManage funds or trade using the buttons below.`,
  healthOk: 'OK',
  errors: {
    generic: 'An unexpected error occurred.'
  }
} as const;

export type Messages = typeof messages;
