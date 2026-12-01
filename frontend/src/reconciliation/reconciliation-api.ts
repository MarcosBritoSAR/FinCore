import { apiClient } from '@/lib/api-client';

export interface BookMovement {
  id: string;
  type: string;
  typeLabel: string;
  description: string;
  movementDate: string;
  amount: string;
}

export interface BankLine {
  id: string;
  fitId: string;
  postedAt: string;
  amount: string;
  transactionType: string | null;
  description: string;
  status: 'PENDING' | 'RECONCILED' | 'IGNORED';
  reconciledAt: string | null;
  reconciledBy: { id: string; name: string } | null;
  movement: BookMovement | null;
  suggestion: (BookMovement & { confidence: 'HIGH' | 'MEDIUM' | 'LOW'; dayDistance: number }) | null;
}

export interface ReconciliationSummary {
  bookBalance: string;
  lastStatementEnd: string | null;
  bankBalance: string | null;
  bookBalanceAtStatementEnd: string | null;
  difference: string | null;
  pending: number;
  reconciled: number;
  ignored: number;
}

export interface Workspace {
  account: { id: string; name: string };
  summary: ReconciliationSummary;
  toleranceDays: number;
  lines: BankLine[];
  unmatchedMovements: BookMovement[];
}

export interface ImportedStatement {
  id: string;
  fileName: string;
  periodStart: string | null;
  periodEnd: string | null;
  ledgerBalance: string | null;
  totalLines: number;
  newLines: number;
  createdAt: string;
  importedBy?: { id: string; name: string };
}

export type LineStatusFilter = 'PENDING' | 'RECONCILED' | 'IGNORED' | 'ALL';

export const reconciliationApi = {
  workspace: (accountId: string, status: LineStatusFilter) =>
    apiClient.get<Workspace>(`/reconciliation/accounts/${accountId}/workspace?status=${status}`),
  statements: (accountId: string) => apiClient.get<ImportedStatement[]>(`/reconciliation/accounts/${accountId}/statements`),
  importStatement: (accountId: string, fileName: string, content: string) =>
    apiClient.post<ImportedStatement>(`/reconciliation/accounts/${accountId}/statements`, { fileName, content }),
  match: (lineId: string, movementId: string) => apiClient.post(`/reconciliation/lines/${lineId}/match`, { movementId }),
  bulkMatch: (pairs: Array<{ lineId: string; movementId: string }>) =>
    apiClient.post<{ reconciled: number }>('/reconciliation/lines/bulk-match', { pairs }),
  unmatch: (lineId: string) => apiClient.post(`/reconciliation/lines/${lineId}/unmatch`, {}),
  ignore: (lineId: string) => apiClient.post(`/reconciliation/lines/${lineId}/ignore`, {}),
  restore: (lineId: string) => apiClient.post(`/reconciliation/lines/${lineId}/restore`, {}),
  adjustment: (lineId: string, description: string) =>
    apiClient.post(`/reconciliation/lines/${lineId}/adjustment`, { description }),
};

/** Brazilian banks often export OFX in Windows-1252; honour the CHARSET/ENCODING header. */
export async function readOfxFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const head = new TextDecoder('ascii').decode(buffer.slice(0, 512));
  const charset = /CHARSET:\s*(\S+)/i.exec(head)?.[1] ?? /encoding="([^"]+)"/i.exec(head)?.[1] ?? '';
  const latin = /1252|8859|latin/i.test(charset) || (/ENCODING:\s*USASCII/i.test(head) && !/utf/i.test(charset));
  try {
    return new TextDecoder(latin ? 'windows-1252' : 'utf-8', { fatal: !latin }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}
