import { formatUsdc, watDateKey } from '@/lib/format';
import type { Statement, StatementLine } from '@/lib/types';

export interface StatementExportOptions {
  fromDate?: string;
  toDate?: string;
  locale?: string;
}

/** Filters statement lines inclusively by WAT calendar date (`YYYY-MM-DD`). */
export function filterStatementLines(
  lines: StatementLine[],
  fromDate = '',
  toDate = '',
): StatementLine[] {
  if (!fromDate && !toDate) return lines;
  return lines.filter((line) => {
    const day = watDateKey(line.settledAt);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    return true;
  });
}

/** Computes exact BigInt sums across a set of statement lines. */
export function computeStatementTotals(lines: StatementLine[]): Statement['total'] {
  let gross = 0n;
  let platformFee = 0n;
  let organizerFee = 0n;
  let net = 0n;

  for (const line of lines) {
    gross += BigInt(line.gross);
    platformFee += BigInt(line.platformFee);
    organizerFee += BigInt(line.organizerFee);
    net += BigInt(line.net);
  }

  return {
    gross: gross.toString(),
    platformFee: platformFee.toString(),
    organizerFee: organizerFee.toString(),
    net: net.toString(),
  };
}

/** Total fees (platform + organizer) in stroops for a line or total row. */
export function sumFeesStroops(platformFee: string, organizerFee: string): string {
  return (BigInt(platformFee) + BigInt(organizerFee)).toString();
}

function escapeCsvCell(raw: string | number): string {
  const s = String(raw);
  const isPlainNumber = /^-?\d+(?:\.\d+)?$/.test(s);
  const safe = !isPlainNumber && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatRangeLabel(fromDate?: string, toDate?: string): string {
  if (fromDate && toDate) return `${fromDate} to ${toDate}`;
  if (fromDate) return `From ${fromDate}`;
  if (toDate) return `Through ${toDate}`;
  return 'All dates';
}

/** Builds an RFC-4180 CSV accounting statement including date range, fees, and net payouts. */
export function buildStatementCsv(
  statement: Statement,
  options: StatementExportOptions = {},
): string {
  const { fromDate = '', toDate = '', locale = 'en' } = options;
  const lines = filterStatementLines(statement.lines, fromDate, toDate);
  const totals = fromDate || toDate ? computeStatementTotals(lines) : statement.total;

  const header = [
    'Pool ID',
    'Product',
    'Settled Date',
    'Units Delivered',
    'Gross (USD)',
    'Platform Fee (USD)',
    'Organizer Fee (USD)',
    'Total Fees (USD)',
    'Net Payout (USD)',
  ];

  const rows = lines.map((line) => [
    line.poolId,
    line.product,
    watDateKey(line.settledAt),
    line.unitsDelivered,
    formatUsdc(line.gross, locale),
    formatUsdc(line.platformFee, locale),
    formatUsdc(line.organizerFee, locale),
    formatUsdc(sumFeesStroops(line.platformFee, line.organizerFee), locale),
    formatUsdc(line.net, locale),
  ]);

  const totalUnits = lines.reduce((sum, line) => sum + line.unitsDelivered, 0);
  const totalRow = [
    'TOTAL',
    `${lines.length} pool(s)`,
    formatRangeLabel(fromDate, toDate),
    totalUnits,
    formatUsdc(totals.gross, locale),
    formatUsdc(totals.platformFee, locale),
    formatUsdc(totals.organizerFee, locale),
    formatUsdc(sumFeesStroops(totals.platformFee, totals.organizerFee), locale),
    formatUsdc(totals.net, locale),
  ];

  return [header, ...rows, totalRow]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

function escapePdfText(text: string): string {
  const ascii = text.replace(/[^\x20-\x7E]/g, '?');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Builds a standalone PDF 1.4 supplier payout statement containing date range, fees, and payouts. */
export function buildStatementPdf(
  statement: Statement,
  options: StatementExportOptions = {},
): Uint8Array {
  const { fromDate = '', toDate = '', locale = 'en' } = options;
  const lines = filterStatementLines(statement.lines, fromDate, toDate);
  const totals = fromDate || toDate ? computeStatementTotals(lines) : statement.total;

  const textLines: string[] = [
    'SorobanPool - Supplier Payout Statement',
    `Date range: ${formatRangeLabel(fromDate, toDate)}`,
    'Currency: USD (USDC)',
    '------------------------------------------------------------------------',
    'Date       | Product          | Units | Gross  | Fees   | Net Payout',
    '------------------------------------------------------------------------',
  ];

  for (const line of lines) {
    const day = watDateKey(line.settledAt);
    const product = line.product.slice(0, 16).padEnd(16, ' ');
    const units = String(line.unitsDelivered).padStart(5, ' ');
    const gross = formatUsdc(line.gross, locale).padStart(6, ' ');
    const totalFee = formatUsdc(sumFeesStroops(line.platformFee, line.organizerFee), locale).padStart(6, ' ');
    const net = formatUsdc(line.net, locale);
    textLines.push(`${day} | ${product} | ${units} | ${gross} | ${totalFee} | ${net}`);
    textLines.push(
      `  Pool: ${line.poolId} | Platform fee: ${formatUsdc(line.platformFee, locale)} | Organizer fee: ${formatUsdc(line.organizerFee, locale)}`,
    );
  }

  if (lines.length === 0) {
    textLines.push('No settled pools in the selected date range.');
  }

  textLines.push('------------------------------------------------------------------------');
  textLines.push(`Total Gross: ${formatUsdc(totals.gross, locale)} USD`);
  textLines.push(`Total Platform Fee: ${formatUsdc(totals.platformFee, locale)} USD`);
  textLines.push(`Total Organizer Fee: ${formatUsdc(totals.organizerFee, locale)} USD`);
  textLines.push(
    `Total Fees: ${formatUsdc(sumFeesStroops(totals.platformFee, totals.organizerFee), locale)} USD`,
  );
  textLines.push(`Total Net Payout: ${formatUsdc(totals.net, locale)} USD`);

  const ops: string[] = ['BT', '/F1 10 Tf', '40 760 Td', '14 TL'];
  for (let i = 0; i < textLines.length; i++) {
    const prefix = i === 0 ? '' : 'T* ';
    ops.push(`${prefix}(${escapePdfText(textLines[i]!)}) Tj`);
  }
  ops.push('ET');
  const stream = ops.join('\n');

  const encoder = new TextEncoder();
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefStart = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const encoded = encoder.encode(pdf);
  const buffer = new ArrayBuffer(encoded.length);
  new Uint8Array(buffer).set(encoded);
  return new Uint8Array(buffer);
}

export function buildStatementFilename(
  ext: 'csv' | 'pdf',
  fromDate = '',
  toDate = '',
): string {
  if (fromDate || toDate) {
    return `statement-${fromDate || 'start'}-to-${toDate || 'end'}.${ext}`;
  }
  return `statement.${ext}`;
}
