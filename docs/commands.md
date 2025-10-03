# Telegram Bot Commands

This document describes the available commands, their inputs, and expected outputs in the Bulldog TG bot.

## Overview

- All commands are invoked in a Telegram chat with the bot.
- You can also use inline buttons (callback queries) presented by the bot.
- Where applicable, commands accept either a token symbol (e.g., USDC) or a token address (0x... hex string).

---

## /start

Initial entry point. Registers or loads the user and displays an account overview.

Inputs:
- None directly. Triggers an intro flow with a Continue button.

Flow and Outputs:
1. Bot shows an intro message with a “Continue” button.
2. On Continue:
   - If the user exists, shows account overview:
     - Wallet APTOS address
     - Current APT balance
     - Menu buttons: Buy, Sell, Portfolio, Withdraw, Refresh
   - If the user is new:
     - Creates a wallet via Turnkey
     - Registers the user in Firebase
     - Optionally confirms a Hyperion invitation (if configured)
     - Shows success message and a “Continue” button to the overview

Callback buttons:
- intro_continue → proceeds to account overview
- show_account_overview → re-renders the overview screen
- refresh_balance → shows a toast with the current APT balance

Errors:
- Missing or misconfigured wallet → error messages shown via alerts or chat replies.

---

## /buy

Buy a token using APT. Supports symbol or address and an optional desired token-out amount.

Syntax examples:
- /buy
- /buy USDC
- /buy USDC 10
- /buy 0x<token_address>
- /buy 0x<token_address> 10

Inputs:
- tokenSymbol (optional) or tokenAddress (optional)
- amountOut (optional): desired token amount to receive (human units)

Behavior:
1. If both token and amount are present and valid:
   - Builds a preview using Hyperion routes
   - Shows a Buy Preview with:
     - Estimated APT in
     - Estimated TOKEN out
     - Token To/From links (explorer)
     - Route pools with links
     - Pool fees (as percentages)
     - Slippage and Centaur fee breakdown (and total APT debited)
   - Enforces minimum APT trade before confirmation
   - Stores preview state (symbol/address, from/to types, estimate, decimals)
2. If missing inputs:
   - Prompts for missing token or amount

Confirm flow (buy_confirm):
- Validates state has token (symbol or address), amountIn, toType, estimate
- Computes APT input atomic amount (from estimate.amountIn or human amount)
- Builds swap payload
- Prepends an APT fee transfer (if configured), then swap
- Submits and waits for confirmation (with timeout protection)
- Updates portfolio (bought asset and APT), then edits the message to “Swap Confirmed”
- Confirmation message includes explorer links and code-wrapped balances to avoid autolinking

Outputs:
- Buy Preview message (HTML)
- On confirm: Swap Confirmed message (HTML) with explorer links

Errors and edge cases:
- Unknown symbol/address → informative reply
- No route/estimate → reply indicating failure
- Below minimum → instructs to increase amount

---

## /sell

Sell a token to receive APT. Supports symbol or address and an optional token amount to sell.

Syntax examples:
- /sell
- /sell USDC
- /sell USDC 10
- /sell 0x<token_address>
- /sell 0x<token_address> 10

Inputs:
- tokenSymbol (optional) or tokenAddress (optional)
- amountIn (optional): token amount to sell (human units)

Behavior:
1. If both token and amount are present and valid:
   - Builds a preview using Hyperion estimateToAmount
   - Shows a Sell Preview with:
     - Estimated APT out (gross)
     - Token sold amount
     - Token To (APT) and Token From (sold token) links (explorer)
     - Route pools with links
     - Pool fees (as percentages)
     - Slippage and Centaur fee breakdown (and net APT received)
   - Enforces minimum APT proceeds (net after fee) before confirmation
   - Stores preview state (symbol/address, from/to types, estimate, decimals)
2. If missing inputs:
   - Prompts for missing token or amount

Confirm flow (sell_confirm):
- Validates state has token (symbol or address), amountIn, toType, estimate
- Converts input token human amount using tokenDecimalsFrom to atomic (or uses estimate.amountIn if already atomic)
- Builds swap payload (token → APT)
- Performs swap first, then transfers fee in APT from the proceeds (if configured)
- Submits and waits for confirmation
- Updates portfolio (APT and the sold asset’s spot entry as detected) and edits the message to “Swap Confirmed”
- Confirmation message includes explorer links and code-wrapped balances

Outputs:
- Sell Preview message (HTML)
- On confirm: Swap Confirmed message (HTML) with explorer links

Errors and edge cases:
- Unknown symbol/address → informative reply
- No route/estimate → reply indicating failure
- Below minimum net proceeds → instructs to increase amount

---

## /portfolio

Displays the user’s portfolio with interactive choices.

Syntax examples:
- /portfolio
- /portfolio spot
- /portfolio perps

Inputs:
- Optional mode: spot or perps (defaults to interactive keyboard)

Behavior:
- Presents keyboard with SPOT and PERPS
- SPOT shows the wallet address and list of spot assets from Firebase with amounts
- PERPS is currently a placeholder ("Coming soon")

Outputs:
- Spot Portfolio message (HTML) with assets and truncated addresses
- Perps placeholder message

---

## Buttons (Callback Queries)

- buy: Starts the buy flow from overview (stores empty state and prompts)
- sell: Starts the sell flow from overview (stores empty state and prompts)
- buy_confirm: Confirms buy preview and executes swap
- buy_cancel: Cancels buy
- sell_confirm: Confirms sell preview and executes swap
- sell_cancel: Cancels sell
- portfolio: Opens the portfolio type selector
- portfolio_spot: Shows spot portfolio
- portfolio_perps: Shows perps placeholder
- intro_continue: Continues from intro to registration/overview
- show_account_overview: Shows the account overview
- refresh_balance: Shows a toast with current APT balance

---

## Inputs & Data Types

- tokenSymbol: e.g., USDC (case-insensitive)
- tokenAddress: 0x-prefixed hex string; may represent FA asset or coin type-derived address
- amountOut (buy): number (human units) for desired token out
- amountIn (sell): number (human units) for token to sell
- Types used for routing (fromType/toType):
  - Coin types: canonical type strings like 0x1::aptos_coin::AptosCoin
  - FA assets: 0x… addresses; formatter resolves a better label when possible
- Decimals:
  - APT: 8
  - Tokens: from Redis metadata (priority token or address lookup)

---

## Notes

- Pool fees are displayed as percentages (e.g., 500 → 0.5%).
- We guard against Telegram autolinking balances by wrapping them in <code> tags.
- Fee collection:
  - Buy: fee is charged on gross APT spent (transfer before swap)
  - Sell: fee is charged from APT proceeds (transfer after swap)
- Minimum trade thresholds:
  - BUY_MIN_APT for buy (total debited)
  - SELL_MIN_APT for sell (net APT received)
