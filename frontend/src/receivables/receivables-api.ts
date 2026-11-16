import { apiClient } from '@/lib/api-client';
import type { FinancialHolding, FinancialStore } from '@/financial-structure/financial-structure-api';

export type ReceivableStatus =
  | 'OPEN'
  | 'PARTIALLY_SETTLED'
  | 'SETTLED'
  | 'RENEGOTIATED'
  | 'CANCELED';

export type ReceivableType = 'EFFECTIVE' | 'FORECAST';

export interface ReceivableCustomer {
  id: string;
  code: string;
  name: string;
  personType: 'INDIVIDUAL' | 'LEGAL_ENTITY' | null;
  taxDocument: string | null;
  holdingName: string | null;
}

export interface ReceivableSettlement {
  id: string;
  paymentDate: string;
  paymentMethod: string;
  amount: string;
  remainingAfter: string;
  account: { id: string; name: string };
  createdBy: { id: string; name: string; email: string };
  reversal: {
    id: string;
    reason: string;
    createdAt: string;
    createdBy: { id: string; name: string; email: string };
  } | null;
}

export interface ReceivableTitle {
  id: string;
  documentNumber: string;
  description: string;
  type: ReceivableType;
  status: ReceivableStatus;
  issuedAt: string;
  competenceAt: string;
  dueAt: string;
  lastSettlementAt: string | null;
  nominalAmount: string;
  outstandingBalance: string;
  customer: ReceivableCustomer;
  storeName: string | null;
  agentName: string | null;
  agentPersonType?: 'INDIVIDUAL' | 'LEGAL_ENTITY' | null;
  categoryName: string;
  costCenterName: string | null;
  documentSpeciesName: string | null;
  documentOriginName: string | null;
  ourNumber: string | null;
  notes: string | null;
  settlements?: ReceivableSettlement[];
  createdBy?: { id: string; name: string; email: string };
}

export type ReceivableSort =
  | 'ISSUE_DATE'
  | 'CLIENT_CODE'
  | 'DUE_DATE'
  | 'CLIENT_NAME'
  | 'PAYMENT_DATE'
  | 'AMOUNT';

export interface ReceivableFilters {
  q: string;
  store: string;
  agent: string;
  customer: string;
  documentSpecies: string;
  category: string;
  costCenter: string;
  holding: string;
  origin: string;
  issuedFrom: string;
  issuedTo: string;
  dueFrom: string;
  dueTo: string;
  paymentFrom: string;
  paymentTo: string;
  status: ReceivableStatus[];
  type: '' | ReceivableType;
  sort: ReceivableSort;
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface ReceivablePage {
  items: ReceivableTitle[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface ReceivableOptions {
  customers: ReceivableCustomer[];
  stores: FinancialStore[];
  agents: string[];
  documentSpecies: string[];
  categories: string[];
  costCenters: string[];
  holdings: string[];
  financialHoldings: FinancialHolding[];
  origins: string[];
  accounts: Array<{ id: string; name: string; balance: string }>;
  paymentMethods: string[];
}

export const initialReceivableFilters: ReceivableFilters = {
  q: '',
  store: '',
  agent: '',
  customer: '',
  documentSpecies: '',
  category: '',
  costCenter: '',
  holding: '',
  origin: '',
  issuedFrom: '',
  issuedTo: '',
  dueFrom: '',
  dueTo: '',
  paymentFrom: '',
  paymentTo: '',
  status: ['OPEN', 'PARTIALLY_SETTLED'],
  type: '',
  sort: 'DUE_DATE',
  order: 'asc',
  page: 1,
  pageSize: 20,
};

function queryString(filters: ReceivableFilters): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) {
      if (value.length) query.set(key, value.join(','));
    } else if (value !== '' && value !== undefined && value !== null) {
      query.set(key, String(value));
    }
  }
  return query.toString();
}

export const fetchReceivableOptions = (): Promise<ReceivableOptions> =>
  apiClient.get('/receivables/options');

export const fetchReceivableTitles = (filters: ReceivableFilters): Promise<ReceivablePage> =>
  apiClient.get(`/receivables?${queryString(filters)}`);

export async function fetchAllReceivableTitles(filters: ReceivableFilters): Promise<ReceivableTitle[]> {
  const firstPage = await fetchReceivableTitles({ ...filters, page: 1, pageSize: 100 });
  if (firstPage.pagination.totalPages > 100) {
    throw new Error('O relatório excede 10.000 títulos. Refine os filtros e tente novamente.');
  }

  const titles = [...firstPage.items];
  for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
    const result = await fetchReceivableTitles({ ...filters, page, pageSize: 100 });
    titles.push(...result.items);
  }
  return titles;
}

export const fetchReceivableTitle = (id: string): Promise<ReceivableTitle> =>
  apiClient.get(`/receivables/${id}`);

export const createReceivableTitle = (input: unknown): Promise<ReceivableTitle> =>
  apiClient.post('/receivables', input);

export const updateReceivableTitle = (id: string, input: unknown): Promise<ReceivableTitle> =>
  apiClient.patch(`/receivables/${id}`, input);

export const settleReceivableTitle = (id: string, input: unknown): Promise<ReceivableTitle> =>
  apiClient.post(`/receivables/${id}/settlements`, input);

export const cancelReceivableTitle = (
  id: string,
  reason: string,
): Promise<{ id: string; status: ReceivableStatus }> =>
  apiClient.post(`/receivables/${id}/cancel`, { reason });

export const renegotiateReceivableTitle = (
  id: string,
  input: { dueAt: string; nominalAmount: string; reason: string },
): Promise<ReceivableTitle> => apiClient.post(`/receivables/${id}/renegotiate`, input);

export const reverseReceivableSettlement = (
  settlementId: string,
  input: { reason: string; idempotencyKey: string },
): Promise<ReceivableTitle> =>
  apiClient.post(`/receivables/settlements/${settlementId}/reverse`, input);
