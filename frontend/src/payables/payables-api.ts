import { apiClient } from '@/lib/api-client';
import type { FinancialHolding, FinancialStore } from '@/financial-structure/financial-structure-api';

export type PayableStatus =
  | 'OPEN'
  | 'PARTIALLY_SETTLED'
  | 'SETTLED'
  | 'RENEGOTIATED'
  | 'CANCELED'
  | 'EXCLUDED'
  | 'NEGOTIATION_CANCELED';

export type PayableType = 'EFFECTIVE' | 'FORECAST';

export interface PayableParty {
  id: string;
  name: string;
}

export interface PayableSettlement {
  id: string;
  paymentDate: string;
  paymentMethod: string;
  amount: string;
  additions: string;
  fine: string;
  interest: string;
  discount: string;
  remainingAfter: string;
  account: PayableParty;
  createdBy: { id: string; name: string; email: string };
  reversal: {
    id: string;
    reason: string;
    createdAt: string;
    createdBy: { id: string; name: string; email: string };
  } | null;
}

export interface PayableTitle {
  id: string;
  documentNumber: string;
  description: string;
  type: PayableType;
  status: PayableStatus;
  issuedAt: string;
  competenceAt: string;
  dueAt: string;
  lastSettlementAt: string | null;
  nominalAmount: string;
  outstandingBalance: string;
  nfAccessKey: string | null;
  supplier: PayableParty;
  store: PayableParty | null;
  agent: (PayableParty & { personType: 'INDIVIDUAL' | 'LEGAL_ENTITY' | null }) | null;
  category: PayableParty;
  documentSpecies: PayableParty | null;
  origin: PayableParty | null;
  hasPartialSettlement: boolean;
  createdBy?: { id: string; name: string; email: string };
  settlements?: PayableSettlement[];
  replacesTitleId?: string | null;
}

export interface PayableFilters {
  q: string;
  status: PayableStatus[];
  type: '' | PayableType;
  sort: 'DUE_DATE' | 'ISSUE_DATE' | 'SETTLEMENT_DATE' | 'DOCUMENT_NUMBER' | 'AMOUNT' | 'STORE' | 'SUPPLIER';
  order: 'asc' | 'desc';
  minAmount: string;
  maxAmount: string;
  nfAccessKey: string;
  supplier: string;
  store: string;
  supplierIds: string[];
  storeIds: string[];
  documentSpecies: string;
  origin: string;
  issuedFrom: string;
  issuedTo: string;
  competenceFrom: string;
  competenceTo: string;
  dueFrom: string;
  dueTo: string;
  settlementFrom: string;
  settlementTo: string;
  page: number;
  pageSize: number;
}

export interface PayablePage {
  items: PayableTitle[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface PayableOptions {
  suppliers: PayableParty[];
  stores: FinancialStore[];
  agents: Array<PayableParty & { personType: 'INDIVIDUAL' | 'LEGAL_ENTITY' | null }>;
  categories: PayableParty[];
  documentSpecies: PayableParty[];
  origins: PayableParty[];
  accounts: Array<PayableParty & { openingDate: string; balance: string }>;
  holdings: FinancialHolding[];
  paymentMethods: string[];
}

export interface AccountMovement {
  id: string;
  type: 'OPENING_BALANCE' | 'PAYABLE_SETTLEMENT' | 'PAYABLE_REVERSAL';
  amount: string;
  movementDate: string;
  sourceId: string;
  createdAt: string;
  createdBy: { id: string; name: string };
}

export const initialPayableFilters: PayableFilters = {
  q: '',
  status: ['OPEN', 'PARTIALLY_SETTLED'],
  type: '',
  sort: 'DUE_DATE',
  order: 'asc',
  minAmount: '',
  maxAmount: '',
  nfAccessKey: '',
  supplier: '',
  store: '',
  supplierIds: [],
  storeIds: [],
  documentSpecies: '',
  origin: '',
  issuedFrom: '',
  issuedTo: '',
  competenceFrom: '',
  competenceTo: '',
  dueFrom: '',
  dueTo: '',
  settlementFrom: '',
  settlementTo: '',
  page: 1,
  pageSize: 20,
};

export function payableQueryString(filters: PayableFilters): string {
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

export const fetchPayableOptions = (): Promise<PayableOptions> =>
  apiClient.get('/payables/options');

export const fetchPayableTitles = (filters: PayableFilters): Promise<PayablePage> =>
  apiClient.get(`/payables?${payableQueryString(filters)}`);

export const fetchPayableTitle = (id: string): Promise<PayableTitle> =>
  apiClient.get(`/payables/${id}`);

export const createPayableTitle = (input: unknown): Promise<PayableTitle> =>
  apiClient.post('/payables', input);

export const updatePayableTitle = (id: string, input: unknown): Promise<PayableTitle> =>
  apiClient.patch(`/payables/${id}`, input);

export const createFinancialAccount = (
  input: { name: string; openingBalance: string; openingDate: string },
): Promise<PayableOptions['accounts'][number]> => apiClient.post('/payables/accounts', input);

export type PayableCatalogType = 'supplier' | 'category' | 'documentSpecies';

export const createPayableCatalogEntry = (
  type: PayableCatalogType,
  input: { name: string },
): Promise<PayableParty> => {
  const paths: Record<PayableCatalogType, string> = {
    supplier: '/payables/suppliers',
    category: '/payables/categories',
    documentSpecies: '/payables/document-species',
  };
  return apiClient.post(paths[type], input);
};

export const settlePayableTitle = (id: string, input: unknown): Promise<PayableTitle> =>
  apiClient.post(`/payables/${id}/settlements`, input);

export const cancelPayableTitle = (id: string, reason: string): Promise<{ id: string; status: PayableStatus }> =>
  apiClient.post(`/payables/${id}/cancel`, { reason });

export const renegotiatePayableTitle = (
  id: string,
  input: { dueAt: string; additions: string; discount: string; reason: string },
): Promise<{ id: string; replacesTitleId: string; documentNumber: string; status: PayableStatus; nominalAmount: string }> =>
  apiClient.post(`/payables/${id}/renegotiate`, input);

export const reversePayableSettlement = (
  id: string,
  input: { reason: string; idempotencyKey: string },
): Promise<PayableTitle> => apiClient.post(`/payables/settlements/${id}/reverse`, input);

export const fetchAccountMovements = (
  id: string,
): Promise<{ account: PayableParty; movements: AccountMovement[] }> =>
  apiClient.get(`/payables/accounts/${id}/movements`);
