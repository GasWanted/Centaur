interface ParsedTokenArgs {
    tokenAddress?: string;
    tokenSymbol?: string;
    amount?: number;
}

// parseTokenCommandArgs is a generic parser for token-related commands.
// It parses a command string containing an optional token (symbol or address) and amount.
function parseTokenCommandArgs(text: string, command: string): ParsedTokenArgs {
    const parts = text.trim().split(/\s+/).slice(1); // drop command
    if (parts.length === 0) return {};
    if (parts.length === 1) {
        const a = Number(parts[0]);
        if (!Number.isNaN(a)) return { amount: a };
        // Check if it's a hex address (0x followed by hex chars)
        if (/^0x[0-9a-fA-F]+$/.test(parts[0])) {
            return { tokenAddress: parts[0] };
        }
        return { tokenSymbol: parts[0] };
    }
    // 2+ parts: assume token then amount
    const token = parts[0];
    const amt = Number(parts[1]);
    // Check if first part is a hex address
    if (/^0x[0-9a-fA-F]+$/.test(token)) {
        return { tokenAddress: token, amount: Number.isNaN(amt) ? undefined : amt };
    }
    return { tokenSymbol: token, amount: Number.isNaN(amt) ? undefined : amt };
}

// parseBuyArgs parses the /buy command arguments.
// It returns an object with optional tokenSymbol and amountApt (in APT).
// Examples:
//   /buy               => {}
//   /buy USDC         => { tokenSymbol: 'USDC' }
//   /buy USDC 10      => { tokenSymbol: 'USDC', amountOut: 10 }
//   /buy 0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b
//   /buy 0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b 10
export function parseBuyArgs(
    text: string
): {
    tokenAddress?: string;
    tokenSymbol?: string;
    amountOut?: number;
} {
    const result = parseTokenCommandArgs(text, '/buy');
    const { amount, ...rest } = result;
    return { ...rest, amountOut: amount };
}

// parseSellArgs parses the /sell command arguments.
// It returns an object with optional tokenSymbol and amountIn (in token units).
// Examples:
//   /sell               => {}
//   /sell USDC         => { tokenSymbol: 'USDC' }
//   /sell USDC 10      => { tokenSymbol: 'USDC', amountIn: 10 }
//   /sell 0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b
//   /sell 0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b 10
export function parseSellArgs(
    text: string
): {
    tokenAddress?: string;
    tokenSymbol?: string;
    amountIn?: number;
} {
    const result = parseTokenCommandArgs(text, '/sell');
    const { amount, ...rest } = result;
    return { ...rest, amountIn: amount };
}
