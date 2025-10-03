// -------------------------------- GENERAL STATE -------------------------------- //

export const state = new Map<number, BuyState | SellState>();

// -------------------------------- BUY STATE -------------------------------- //

export type BuyState = {
  tokenAddress?: string;    // User input token address
  tokenSymbol?: string;     // User input token symbol or address
  amountIn?: number;       // Amount of APT to spend (human readable)
  amountOut?: number;       // Amount of token to receive
  toType?: string;         // Resolved token type/address for the swap
  fromType?: string;       // Resolved APT type/address for the swap
  estimate?: { amountOut: string; amountIn: string; path: string[] };
  tokenDecimalsTo?: number;  // Decimals for the token being bought
  tokenDecimalsFrom?: number; // Decimals for the token being sold (usually APT=8)
};

// -------------------------------- SELL STATE -------------------------------- //

export type SellState = {
  tokenAddress?: string;    // User input token address
  tokenSymbol?: string;     // User input token symbol or address
  amountIn?: number;       // Amount of APT to spend (human readable)
  amountOut?: number;       // Amount of token to receive
  toType?: string;         // Resolved token type/address for the swap
  fromType?: string;       // Resolved APT type/address for the swap
  estimate?: { amountOut: string; amountIn: string; path: string[] };
  tokenDecimalsTo?: number;  // Decimals for the token being bought
  tokenDecimalsFrom?: number; // Decimals for the token being sold (usually APT=8)
};
