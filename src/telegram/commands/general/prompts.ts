import type { Context } from 'grammy';
import { state } from './state.js';

// ------------------------ Buy Functions ------------------------ //

export async function ensureBuyToken(ctx: Context, userId: number, tokenInput?: string) {
  if (!tokenInput) {
    await ctx.reply('Which token do you want to buy? You can use a symbol (e.g., USDC) or address (e.g., 0x...)');
    state.set(userId, { ...state.get(userId) });
    return undefined;
  }

  // If it's a hex address, return it as is
  if (/^0x[0-9a-fA-F]+$/.test(tokenInput)) {
    return tokenInput;
  }

  // Otherwise treat it as a symbol
  return tokenInput.toUpperCase();
}

// ensureBuyAmount ensures the user has provided a valid amount to buy.
export async function ensureBuyAmount(ctx: Context, userId: number, tokenIdentifier?: string, amountOut?: number) {
  if (amountOut && amountOut > 0) return amountOut;
  await ctx.reply(`How much ${tokenIdentifier} do you want to buy? (e.g., 20)`);
  state.set(userId, { ...state.get(userId) });
  return undefined;
}

// ------------------------ Sell Functions ------------------------ //

export async function ensureSellToken(ctx: Context, userId: number, tokenInput?: string) {
  if (!tokenInput) {
    await ctx.reply('Which token do you want to sell? You can use a symbol (e.g., USDC) or address (e.g., 0x...)');
    state.set(userId, { ...state.get(userId) });
    return undefined;
  }

  // If it's a hex address, return it as is
  if (/^0x[0-9a-fA-F]+$/.test(tokenInput)) {
    return tokenInput;
  }

  // Otherwise treat it as a symbol
  return tokenInput.toUpperCase();
}

// ensureSellAmount ensures the user has provided a valid amount to sell.
export async function ensureSellAmount(ctx: Context, userId: number, tokenIdentifier?: string, amountIn?: number) {
  if (amountIn && amountIn > 0) return amountIn;
  await ctx.reply(`How much ${tokenIdentifier} do you want to sell? (e.g., 20)`);
  state.set(userId, { ...state.get(userId) });
  return undefined;
}
