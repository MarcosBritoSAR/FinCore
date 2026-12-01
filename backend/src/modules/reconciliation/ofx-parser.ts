import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';

export interface OfxTransaction {
  fitId: string;
  postedAt: string; // YYYY-MM-DD
  amount: string; // signed, 2 decimals
  type: string | null;
  description: string;
}

export interface OfxStatement {
  bankId: string | null;
  accountId: string | null;
  currency: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  ledgerBalance: string | null;
  transactions: OfxTransaction[];
}

export class OfxParseError extends Error {}

const MAX_TRANSACTIONS = 20_000;

/** Reads a single tag value; works for both SGML (OFX 1.x, unclosed tags) and XML (OFX 2.x). */
function tagValue(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  if (!match?.[1]) return null;
  const value = decodeEntities(match[1].trim());
  return value.length ? value : null;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

/** OFX dates: YYYYMMDD[HHMMSS[.XXX]][[+-]TZ[:NAME]]; only the calendar date is relevant. */
export function parseOfxDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [, year = '', month = '', day = ''] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return null;
  }
  return `${year}-${month}-${day}`;
}

/** Accepts "1234.56", "-1234,56", "+10", "1.234,56" (Brazilian banks are inconsistent). */
export function parseOfxAmount(value: string | null): string | null {
  if (!value) return null;
  let normalized = value.trim().replace(/\s/g, '');
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = normalized.replace(',', '.');
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return null;
  return new Decimal(normalized).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function parseOfx(content: string): OfxStatement {
  if (!/<OFX>/i.test(content)) {
    throw new OfxParseError('O arquivo não parece ser um extrato OFX válido (tag <OFX> ausente).');
  }

  const blocks = content.split(/<STMTTRN>/i).slice(1);
  if (blocks.length > MAX_TRANSACTIONS) {
    throw new OfxParseError(`O extrato excede o limite de ${MAX_TRANSACTIONS} transações.`);
  }

  const transactions: OfxTransaction[] = [];
  const seen = new Map<string, number>();

  blocks.forEach((rawBlock, index) => {
    const block = rawBlock.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0] ?? '';
    const postedAt = parseOfxDate(tagValue(block, 'DTPOSTED'));
    const amount = parseOfxAmount(tagValue(block, 'TRNAMT'));
    if (!postedAt || amount === null) {
      throw new OfxParseError(`Transação ${index + 1} do extrato possui data ou valor inválido.`);
    }
    const name = tagValue(block, 'NAME');
    const memo = tagValue(block, 'MEMO');
    const checkNumber = tagValue(block, 'CHECKNUM');
    const description =
      [name, memo && memo !== name ? memo : null].filter(Boolean).join(' — ') ||
      (checkNumber ? `Documento ${checkNumber}` : 'Sem descrição');

    let fitId = tagValue(block, 'FITID');
    if (!fitId) {
      // Some banks omit FITID; derive a stable identifier from the transaction content.
      fitId = `GEN-${createHash('sha256').update(`${postedAt}|${amount}|${description}|${checkNumber ?? ''}`).digest('hex').slice(0, 24)}`;
    }
    // Guarantee uniqueness inside one file (duplicated FITIDs are seen in the wild).
    const occurrences = seen.get(fitId) ?? 0;
    seen.set(fitId, occurrences + 1);
    if (occurrences > 0) fitId = `${fitId}#${occurrences + 1}`;

    transactions.push({
      fitId: fitId.slice(0, 255),
      postedAt,
      amount,
      type: tagValue(block, 'TRNTYPE'),
      description: description.slice(0, 500),
    });
  });

  const ledgerBlock = /<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|$)/i.exec(content)?.[1] ?? '';

  return {
    bankId: tagValue(content, 'BANKID'),
    accountId: tagValue(content, 'ACCTID'),
    currency: tagValue(content, 'CURDEF'),
    periodStart: parseOfxDate(tagValue(content, 'DTSTART')),
    periodEnd: parseOfxDate(tagValue(content, 'DTEND')),
    ledgerBalance: parseOfxAmount(tagValue(ledgerBlock, 'BALAMT')),
    transactions,
  };
}
