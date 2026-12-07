export const ESC_POS = {
  INIT: [0x1b, 0x40],
  ALIGN_LEFT: [0x1b, 0x61, 0x00],
  ALIGN_CENTER: [0x1b, 0x61, 0x01],
  BOLD_ON: [0x1b, 0x45, 0x01],
  BOLD_OFF: [0x1b, 0x45, 0x00],
  DOUBLE_ON: [0x1d, 0x21, 0x11],
  DOUBLE_OFF: [0x1d, 0x21, 0x00],
  FEED_CUT: [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00],
  DRAWER_KICK: [0x1b, 0x70, 0x00, 0x19, 0xfa]
};

const COLS_58MM = 32;
const utf8 = new TextEncoder();

function moneyText(centavos = 0) {
  const neg = centavos < 0;
  const abs = Math.abs(Math.trunc(centavos || 0));
  return `${neg ? '-' : ''}PHP ${(abs / 100).toFixed(2)}`;
}

function twoCol(left, right, width = COLS_58MM) {
  const l = String(left ?? '');
  const r = String(right ?? '');
  const space = width - l.length - r.length;
  if (space >= 1) return l + ' '.repeat(space) + r;
  return `${l.slice(0, Math.max(1, width - r.length - 1))} ${r}`.slice(0, width);
}

function centerLine(txt, width = COLS_58MM) {
  const s = String(txt ?? '').slice(0, width);
  const pad = Math.max(0, Math.floor((width - s.length) / 2));
  return ' '.repeat(pad) + s;
}

function ruleLine(ch = '-', width = COLS_58MM) {
  return ch.repeat(width);
}

function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function buildPayload(chunks) {
  let len = 0;
  for (const c of chunks) len += c.length;
  const bytes = new Uint8Array(len);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  return bytes;
}

function pushText(chunks, textLines) {
  const joined = textLines.join('\n') + '\n';
  chunks.push(utf8.encode(joined));
}

export function encode58mmReceipt(receipt, meta = {}) {
  const branchName = meta.branchName || receipt?.branchId || 'RDV Branch';
  const itemLabel = meta.itemLabel || ((id) => id);
  const timeText = meta.timeText || receipt?.soldAt || new Date().toISOString();
  const sub = receipt?.subtotalCentavos ?? ((receipt?.totalCentavos || 0) + (receipt?.discountCentavos || 0));
  const disc = receipt?.discountCentavos || 0;
  const total = receipt?.totalCentavos || 0;
  const tenderLabel = receipt?.payment?.method
    ? String(receipt.payment.method).toUpperCase()
    : 'CASH';
  const rcptId = receipt?.localReceiptNo || String(receipt?.saleId || '').slice(0, 14) || 'LOCAL-RCPT';

  const tagline = String(meta.tagline || '').trim().slice(0, COLS_58MM);
  const headerLines = [
    centerLine('RAAN DAY VU (RDV)'),
    centerLine(branchName),
    ...(tagline ? [centerLine(tagline)] : []),
    centerLine('NOT AN OFFICIAL RECEIPT'),
    centerLine('TAX NOT CONFIGURED'),
    ruleLine()
  ];
  const metaLines = [
    twoCol('Rcpt#', rcptId),
    twoCol('Time', String(timeText).slice(0, 24)),
    twoCol('Tender', tenderLabel),
    ...(receipt?.offlineUnsynced ? [centerLine('** OFFLINE UNSYNCED RECEIPT **')] : []),
    ruleLine()
  ];
  const itemLines = [];
  for (const l of receipt?.lines || []) {
    const name = `${l.qty}x ${l.itemName || itemLabel(l.itemId)}`;
    const amt = l.lineTotalCentavos !== undefined ? moneyText(l.lineTotalCentavos) : '';
    itemLines.push(amt ? twoCol(name, amt) : name.slice(0, COLS_58MM));
    if (l.modifiers) itemLines.push(`  (${String(l.modifiers).slice(0, COLS_58MM - 4)})`);
  }
  if (!itemLines.length) itemLines.push(twoCol('Order subtotal', moneyText(sub)));
  itemLines.push(ruleLine());

  const totalLines = [twoCol('Subtotal', moneyText(sub))];
  if (disc > 0) totalLines.push(twoCol('Discount', '-' + moneyText(disc)));
  const netLine = twoCol('NET TOTAL', moneyText(total));

  const footerLines = [];
  if (receipt?.payment?.method === 'cash' && Number.isInteger(receipt.payment.tenderedCentavos)) {
    footerLines.push(twoCol('Cash Tendered', moneyText(receipt.payment.tenderedCentavos)));
    footerLines.push(twoCol('Change', moneyText(receipt.payment.changeCentavos || 0)));
  }
  footerLines.push(ruleLine());
  footerLines.push(centerLine('Thank you! Local/Staging POS'));

  const chunks = [
    new Uint8Array(ESC_POS.INIT),
    new Uint8Array(ESC_POS.ALIGN_LEFT),
    new Uint8Array(ESC_POS.BOLD_ON)
  ];
  pushText(chunks, headerLines.slice(0, 2));
  chunks.push(new Uint8Array(ESC_POS.BOLD_OFF));
  pushText(chunks, headerLines.slice(2));
  pushText(chunks, metaLines);
  pushText(chunks, itemLines);
  pushText(chunks, totalLines);
  chunks.push(new Uint8Array(ESC_POS.BOLD_ON));
  pushText(chunks, [netLine]);
  chunks.push(new Uint8Array(ESC_POS.BOLD_OFF));
  pushText(chunks, footerLines);
  if (meta.openDrawer) chunks.push(new Uint8Array(ESC_POS.DRAWER_KICK));
  chunks.push(new Uint8Array(ESC_POS.FEED_CUT));

  const bytes = buildPayload(chunks);
  const fullText = [...headerLines, ...metaLines, ...itemLines, ...totalLines, netLine, ...footerLines].join('\n');
  return { columns: COLS_58MM, text: fullText, bytes, base64: toBase64(bytes) };
}

export function encode58mmZRead(summary, meta = {}) {
  const branchName = meta.branchName || summary?.branchId || 'RDV Branch';
  const date = summary?.date || '';
  const status = summary?.closed ? 'CLOSED Z-READ' : 'OPEN X-READ';
  const lines = [
    centerLine('RAAN DAY VU (RDV)'),
    centerLine(branchName),
    centerLine(status),
    centerLine('NOT AN OFFICIAL BIR Z-READ'),
    centerLine('TAX NOT CONFIGURED'),
    ruleLine(),
    twoCol('Business Date', date),
    twoCol('Orders', String(summary?.orders ?? 0)),
    twoCol('Refunded', String(summary?.refundedOrders ?? 0)),
    twoCol('Voided', String(summary?.voidedOrders ?? 0)),
    twoCol('Gross Sales', moneyText(summary?.grossCentavos ?? 0)),
    twoCol('Refunds', moneyText(summary?.refundsCentavos ?? 0)),
    twoCol('NET SALES', moneyText(summary?.netCentavos ?? 0)),
    ruleLine(),
    centerLine('End of 58mm Report')
  ];
  const chunks = [new Uint8Array(ESC_POS.INIT), new Uint8Array(ESC_POS.ALIGN_LEFT)];
  pushText(chunks, lines);
  chunks.push(new Uint8Array(ESC_POS.FEED_CUT));
  const bytes = buildPayload(chunks);
  return { columns: COLS_58MM, text: lines.join('\n'), bytes, base64: toBase64(bytes) };
}
