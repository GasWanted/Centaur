function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatPoolFeePct(raw?: string | number): string {
  if (raw === undefined || raw === null) return '?';
  const n = typeof raw === 'string' ? Number(raw) : raw;
  if (!Number.isFinite(n)) return String(raw);
  // Hyperion pool fee appears to be per-mille units: 500 -> 0.5%, 100 -> 0.1%
  const pct = n / 1000;
  // Format with up to 3 decimals, trim trailing zeros
  let s = pct.toFixed(3);
  s = s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return `${s}%`;
}

export function formatBuyPreview(params: {
  tokenSymbol: string;
  amountApt: number;
  toType: string;
  fromType: string;
  estimate: { amountOut: string; amountIn: string; path: string[] };
  feeInfo?: { poolId: string; feeRate?: string }[];
  tokenAddresses?: string[];
  tokenDecimals?: number; // decimals for the token being bought (for humanizing amountOut)
  // Optional fee breakdown to display
  feeBps?: number;
  aptFeeHuman?: number;
  aptTotalHuman?: number;
}) {
  const { tokenSymbol, amountApt, toType, fromType, estimate, feeInfo, tokenAddresses, tokenDecimals = 6, feeBps, aptFeeHuman, aptTotalHuman } = params;

  // Helpers
  const toHuman = (val: string | number, decimals: number): number => {
    const s = String(val);
    if (/^\d+$/.test(s)) return Number(s) / 10 ** decimals;
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  };
  const fmtNum = (n: number, maxFrac = 6): string => {
    if (!Number.isFinite(n)) return String(n);
    const s = n.toLocaleString('en-US', { maximumFractionDigits: maxFrac });
    return s;
  };
  const APT_DECIMALS = 8;

  function urlForHyperionPool(pid: string) {
    return `https://hyperion.xyz/pool/${encodeURIComponent(pid)}`;
  }

  function urlForExplorer(q: string): string {
    const isType = q.includes('::');
    const isHexAddr = /^0x[0-9a-fA-F]+$/.test(q);
    const isFaAddr64 = /^0x[0-9a-fA-F]{64}$/.test(q);
    return isType
      ? `https://explorer.aptoslabs.com/coin/${encodeURIComponent(q)}?network=mainnet`
      : (isFaAddr64 || isHexAddr)
        ? `https://explorer.aptoslabs.com/fungible_asset/${encodeURIComponent(q)}?network=mainnet`
        : `https://explorer.aptoslabs.com/search?network=mainnet&q=${encodeURIComponent(q)}`;
  }

  const routeList = (estimate.path && estimate.path.length) ? estimate.path : [];
  const feesList = (feeInfo && feeInfo.length) ? feeInfo : [];

  // Humanized amounts
  const estimatedAptInHuman = (() => {
    const s = String(estimate.amountIn);
    if (/^\d+$/.test(s)) return Number(s) / 10 ** APT_DECIMALS;
    const n = Number(estimate.amountIn);
    return Number.isFinite(n) ? n : amountApt;
  })();
  const estimatedTokenOutHuman = toHuman(estimate.amountOut, tokenDecimals);

  // Build sections
  const lines: string[] = [];
  lines.push(`🐴💵 <b>Buy Preview</b>`);
  lines.push('');
  lines.push(`• <b>Estimated APT in:</b> <code>${escapeHtml(fmtNum(estimatedAptInHuman, 8))}</code>`);
  lines.push(`• <b>Estimated ${escapeHtml(tokenSymbol)} out:</b> <code>${escapeHtml(fmtNum(estimatedTokenOutHuman, Math.min(6, tokenDecimals)))}</code>`);
  lines.push('');
  const toLabel = toType.includes('::') ? (toType.split('::').pop() || toType) : toType;
  const fromLabel = fromType.includes('::') ? (fromType.split('::').pop() || fromType) : fromType;
  const toUrl = urlForExplorer(toType);
  const fromUrl = urlForExplorer(fromType);
  const toLabelLinked = `<a href="${escapeHtml(toUrl)}">${escapeHtml(toLabel)}</a>`;
  const fromLabelLinked = `<a href="${escapeHtml(fromUrl)}">${escapeHtml(fromLabel)}</a>`;
  lines.push(`<b>Token To:</b> ${toLabelLinked}`);
  lines.push(`<b>Token From:</b> ${fromLabelLinked}`);
  lines.push('');
  lines.push(`<b>Route (pools):</b>`);
  lines.push('');
  if (routeList.length === 0) {
    lines.push('Direct/Unknown');
  } else {
    routeList.forEach((pid, i) => {
      const url = urlForHyperionPool(pid);
      const idLinked = `<a href="${escapeHtml(url)}">${escapeHtml(pid)}</a>`;
      lines.push(`${i + 1}.${idLinked}`);
    });
  }
  lines.push('');
  lines.push(`<b>Pool fees:</b>`);
  lines.push('');
  if (feesList.length === 0) {
    lines.push('n/a');
  } else {
    feesList.forEach((f, i) => {
      const url = urlForHyperionPool(f.poolId);
      const fee = formatPoolFeePct(f.feeRate);
      const idLinked = `<a href="${escapeHtml(url)}">${escapeHtml(f.poolId)}</a>`;
      lines.push(`${i + 1}.${idLinked} (${escapeHtml(String(fee))})`);
    });
  }
  lines.push('');
  lines.push(`<b>Slippage:</b> 0.5% (default)`);
  if (typeof feeBps === 'number' && feeBps > 0) {
    const feePct = (feeBps / 100).toFixed(2);
    const feeDisp = typeof aptFeeHuman === 'number' ? ` (~${escapeHtml(fmtNum(aptFeeHuman, 8))} APT)` : '';
    const totalDisp = typeof aptTotalHuman === 'number' ? ` (~${escapeHtml(fmtNum(aptTotalHuman, 8))} APT)` : '';
    lines.push(`<b>Centaur Fee:</b> ${feePct}%${feeDisp}`);
    if (totalDisp) lines.push(`<b>Total APT debited:</b>${totalDisp}`);
  } else {
    lines.push(`<b>Centaur Fee:</b> 0%`);
  }
  return lines.join('\n');

}

export function formatSellPreview(params: {
  tokenSymbol: string;
  amountApt: number; // estimated APT received (gross before fee)
  toType: string;    // APT type
  fromType: string;  // token being sold
  estimate: { amountOut: string; amountIn: string; path: string[] };
  feeInfo?: { poolId: string; feeRate?: string }[];
  tokenAddresses?: string[];
  tokenDecimals?: number; // decimals for the token being sold (for humanizing estimate.amountIn if needed)
  feeBps?: number;
  aptFeeHuman?: number;   // fee on APT proceeds
  aptTotalHuman?: number; // net APT after fee
}) {
  const { tokenSymbol, amountApt, toType, fromType, estimate, feeInfo, tokenAddresses, tokenDecimals = 6, feeBps, aptFeeHuman, aptTotalHuman } = params;

  // Helpers
  const toHuman = (val: string | number, decimals: number): number => {
    const s = String(val);
    if (/^\d+$/.test(s)) return Number(s) / 10 ** decimals;
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  };
  const fmtNum = (n: number, maxFrac = 6): string => {
    if (!Number.isFinite(n)) return String(n);
    const s = n.toLocaleString('en-US', { maximumFractionDigits: maxFrac });
    return s;
  };
  const APT_DECIMALS = 8;

  function urlForHyperionPool(pid: string) {
    return `https://hyperion.xyz/pool/${encodeURIComponent(pid)}`;
  }

  function urlForExplorer(q: string): string {
    const isType = q.includes('::');
    const isHexAddr = /^0x[0-9a-fA-F]+$/.test(q);
    const isFaAddr64 = /^0x[0-9a-fA-F]{64}$/.test(q);
    return isType
      ? `https://explorer.aptoslabs.com/coin/${encodeURIComponent(q)}?network=mainnet`
      : (isFaAddr64 || isHexAddr)
        ? `https://explorer.aptoslabs.com/fungible_asset/${encodeURIComponent(q)}?network=mainnet`
        : `https://explorer.aptoslabs.com/search?network=mainnet&q=${encodeURIComponent(q)}`;
  }

  const routeList = (estimate.path && estimate.path.length) ? estimate.path : [];
  const feesList = (feeInfo && feeInfo.length) ? feeInfo : [];

  // Humanized amounts
  const estimatedAptOutHuman = (() => {
    const s = String(estimate.amountOut);
    if (/^\d+$/.test(s)) return Number(s) / 10 ** APT_DECIMALS;
    const n = Number(estimate.amountOut);
    return Number.isFinite(n) ? n : amountApt;
  })();
  const estimatedTokenInHuman = toHuman(estimate.amountIn, tokenDecimals);

  // Build sections
  const lines: string[] = [];
  lines.push(`🐴💵 <b>Sell Preview</b>`);
  lines.push('');
  lines.push(`• <b>Estimated APT out:</b> <code>${escapeHtml(fmtNum(estimatedAptOutHuman, 8))}</code>`);
  lines.push(`• <b>Token sold (${escapeHtml(tokenSymbol)}):</b> <code>${escapeHtml(fmtNum(estimatedTokenInHuman, Math.min(6, tokenDecimals)))}</code>`);
  lines.push('');
  const toLabel = toType.includes('::') ? (toType.split('::').pop() || toType) : toType;
  const fromLabel = fromType.includes('::') ? (fromType.split('::').pop() || fromType) : fromType;
  const toUrl = urlForExplorer(toType);
  const fromUrl = urlForExplorer(fromType);
  const toLabelLinked = `<a href="${escapeHtml(toUrl)}">${escapeHtml(toLabel)}</a>`;
  const fromLabelLinked = `<a href="${escapeHtml(fromUrl)}">${escapeHtml(fromLabel)}</a>`;
  lines.push(`<b>Token To:</b> ${toLabelLinked}`);
  lines.push(`<b>Token From:</b> ${fromLabelLinked}`);
  lines.push('');
  lines.push(`<b>Route (pools):</b>`);
  lines.push('');
  if (routeList.length === 0) {
    lines.push('Direct/Unknown');
  } else {
    routeList.forEach((pid, i) => {
      const url = urlForHyperionPool(pid);
      const idLinked = `<a href="${escapeHtml(url)}">${escapeHtml(pid)}</a>`;
      lines.push(`${i + 1}.${idLinked}`);
    });
  }
  lines.push('');
  lines.push(`<b>Pool fees:</b>`);
  lines.push('');
  if (feesList.length === 0) {
    lines.push('n/a');
  } else {
    feesList.forEach((f, i) => {
      const url = urlForHyperionPool(f.poolId);
      const fee = formatPoolFeePct(f.feeRate);
      const idLinked = `<a href="${escapeHtml(url)}">${escapeHtml(f.poolId)}</a>`;
      lines.push(`${i + 1}.${idLinked} (${escapeHtml(String(fee))})`);
    });
  }
  lines.push('');
  lines.push(`<b>Slippage:</b> 0.5% (default)`);
  if (typeof feeBps === 'number' && feeBps > 0) {
    const feePct = (feeBps / 100).toFixed(2);
    const feeDisp = typeof aptFeeHuman === 'number' ? ` (~${escapeHtml(fmtNum(aptFeeHuman, 8))} APT)` : '';
    const totalDisp = typeof aptTotalHuman === 'number' ? ` (~${escapeHtml(fmtNum(aptTotalHuman, 8))} APT)` : '';
    lines.push(`<b>Centaur Fee:</b> ${feePct}%${feeDisp}`);
    if (totalDisp) lines.push(`<b>Net APT received:</b>${totalDisp}`);
  } else {
    lines.push(`<b>Centaur Fee:</b> 0%`);
  }
  return lines.join('\n');
}
