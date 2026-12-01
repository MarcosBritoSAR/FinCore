import Decimal from 'decimal.js';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function money(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return currency.format(Number(value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

export function todayIso(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function monthRange(offset = 0): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  const iso = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return { from: iso(start), to: iso(end) };
}

export function errorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/** Accepts "1.234,56", "1234.56" or "1234,5"; returns a normalized "1234.56" string or null. */
export function parseMoneyInput(value: string): string | null {
  const trimmed = value.trim().replace(/\s/g, '');
  if (!trimmed) return null;
  const normalized = /,\d{1,2}$/.test(trimmed) ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed.replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return new Decimal(normalized).toFixed(2);
}

export function toneOf(value: string | number): 'positive' | 'negative' | '' {
  const number = Number(value);
  if (number > 0) return 'positive';
  if (number < 0) return 'negative';
  return '';
}

/** CSV with ";" separator and BOM so Excel (pt-BR) opens it with accents and columns intact. */
export function downloadCsv(fileName: string, rows: Array<Array<string | number | null | undefined>>): void {
  const escape = (cell: string | number | null | undefined) => {
    const text = cell === null || cell === undefined ? '' : String(cell);
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const content = '﻿' + rows.map((row) => row.map(escape).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Decimal as pt-BR number for CSV cells (e.g. "1234,56"). */
export function csvNumber(value: string | null | undefined): string {
  return value ? value.replace('.', ',') : '';
}
