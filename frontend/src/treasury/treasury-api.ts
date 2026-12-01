import { apiClient } from '@/lib/api-client';

export interface TreasuryAccount {
  id: string;
  name: string;
  openingDate: string;
  active: boolean;
  balance: string;
  pendingReconciliation: number;
}

export interface StatementMovement {
  id: string;
  type: string;
  typeLabel: string;
  description: string | null;
  movementDate: string;
  amount: string;
  balanceAfter: string;
  reconciled: boolean;
  createdBy: { id: string; name: string };
}

export interface AccountStatement {
  account: { id: string; name: string };
  period: { from: string; to: string };
  openingBalance: string;
  totalCredits: string;
  totalDebits: string;
  closingBalance: string;
  movements: StatementMovement[];
}

export interface Transfer {
  id: string;
  amount: string;
  transferDate: string;
  description: string;
  status: 'ACTIVE' | 'REVERSED';
  reversalReason: string | null;
  reversedAt: string | null;
  fromAccount: { id: string; name: string };
  toAccount: { id: string; name: string };
  createdBy: { id: string; name: string };
  reversedBy: { id: string; name: string } | null;
}

export interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  transferDate: string;
  description: string;
  idempotencyKey: string;
}

export const treasuryApi = {
  accounts: () => apiClient.get<{ accounts: TreasuryAccount[]; totalBalance: string }>('/treasury/accounts'),
  statement: (accountId: string, from: string, to: string) =>
    apiClient.get<AccountStatement>(`/treasury/accounts/${accountId}/statement?from=${from}&to=${to}`),
  transfers: (params: { from?: string; to?: string; accountId?: string } = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => Boolean(value)) as Array<[string, string]>);
    return apiClient.get<Transfer[]>(`/treasury/transfers${query.size ? `?${query}` : ''}`);
  },
  createTransfer: (input: TransferInput) => apiClient.post<Transfer>('/treasury/transfers', input),
  reverseTransfer: (id: string, reason: string) => apiClient.post<Transfer>(`/treasury/transfers/${id}/reverse`, { reason }),
};
