import { apiClient } from '@/lib/api-client';

export interface DreLine {
  categoryId: string;
  name: string;
  groupName: string;
  amount: string;
  previous: string;
  variation: string | null;
}

export interface DreSection {
  total: string;
  previousTotal: string;
  lines: DreLine[];
}

export interface DreReport {
  basis: 'COMPETENCE' | 'CASH';
  period: { from: string; to: string };
  comparisonPeriod: { from: string; to: string };
  revenue: DreSection;
  expenses: DreSection;
  result: string;
  previousResult: string;
  margin: string | null;
  previousMargin: string | null;
  notes: string[];
}

export interface Aging {
  notDue: string;
  d1to30: string;
  d31to60: string;
  d61to90: string;
  over90: string;
  overdueTotal: string;
  total: string;
}

export interface Indicators {
  referenceDate: string;
  currentBalance: string;
  delinquencyRate: string | null;
  operatingMargin: string | null;
  monthResult: string;
  monthRevenue: string;
  monthExpenses: string;
  cashCoverageMonths: string | null;
  averageMonthlyOutflow: string;
  receivableAging: Aging;
  payableAging: Aging;
}

export interface MonthlyPoint {
  month: string;
  inflow: string;
  outflow: string;
  adjustments: string;
  net: string;
}

export const reportsApi = {
  dre: (from: string, to: string, basis: 'COMPETENCE' | 'CASH', storeId?: string) =>
    apiClient.get<DreReport>(`/reports/dre?from=${from}&to=${to}&basis=${basis}${storeId ? `&storeId=${storeId}` : ''}`),
  indicators: () => apiClient.get<Indicators>('/reports/indicators'),
  monthly: (months = 12) => apiClient.get<MonthlyPoint[]>(`/reports/monthly?months=${months}`),
  stores: () => apiClient.get<{ stores: Array<{ id: string; name: string; active: boolean }> }>('/registrations'),
};
