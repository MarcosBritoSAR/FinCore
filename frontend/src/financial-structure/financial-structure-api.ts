import { apiClient } from '@/lib/api-client';

export interface FinancialHolding {
  id: string;
  cnpjRoot: string;
  legalName: string;
}

export interface FinancialStore {
  id: string;
  name: string;
  holdingId: string | null;
}

export const createFinancialHolding = (
  input: { cnpjRoot: string; legalName: string; taxRegime?: string },
): Promise<FinancialHolding> => apiClient.post('/payables/holdings', input);

export const createFinancialStore = (
  input: { name: string; holdingId?: string; cnpjRoot?: string; legalName?: string },
): Promise<FinancialStore> => apiClient.post('/payables/stores', input);
