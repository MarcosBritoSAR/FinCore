import { apiClient } from '@/lib/api-client';

export interface OverviewData {
  asOf: string;
  accounts: {
    balance: string;
    activeCount: number;
  };
  month: {
    realizedOutflow: string;
    netCashMovement: string;
    payablesDue: string;
    receivablesDue: string;
    income: string;
    result: string;
    startDate: string;
    endDate: string;
  };
  cashflow: Array<{
    date: string;
    balance: string;
    kind: 'REALIZED' | 'PROJECTED';
  }>;
  nextDue: Array<{
    id: string;
    direction: 'PAYABLE' | 'RECEIVABLE';
    documentNumber: string;
    description: string;
    counterparty: string;
    dueAt: string;
    outstandingBalance: string;
    overdue: boolean;
  }>;
}

export const fetchOverview = (): Promise<OverviewData> => apiClient.get('/overview');
