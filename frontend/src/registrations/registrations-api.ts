import { apiClient } from '@/lib/api-client';

export interface RegistrationRecord {
  id: string;
  name?: string;
  legalName?: string;
  cnpjRoot?: string;
  taxRegime?: string;
  holdingId?: string | null;
  codigo?: string;
  nome?: string;
  code?: string;
  personType?: 'INDIVIDUAL' | 'LEGAL_ENTITY' | null;
  taxDocument?: string | null;
  holdingName?: string | null;
  openingDate?: string;
  natureza?: string;
  lojaId?: string | null;
  nature?: 'CREDORA' | 'DEVEDORA';
  active?: boolean;
  ativo?: boolean;
}

export interface RegistrationsData {
  holdings: RegistrationRecord[];
  stores: RegistrationRecord[];
  suppliers: RegistrationRecord[];
  customers: RegistrationRecord[];
  agents: RegistrationRecord[];
  accounts: RegistrationRecord[];
  points: RegistrationRecord[];
  paymentMethods: RegistrationRecord[];
  categories: RegistrationRecord[];
  documentSpecies: RegistrationRecord[];
  origins: RegistrationRecord[];
}

export const registrationsApi = {
  list: () => apiClient.get<RegistrationsData>('/registrations'),
  create: (entity: string, input: Record<string, unknown>) => {
    const paths: Record<string, string> = {
      holding: 'holdings',
      store: 'stores',
      supplier: 'suppliers',
      customer: 'customers',
      agent: 'agents',
      account: 'accounts',
      point: 'points',
      paymentMethod: 'payment-methods',
      category: 'categories',
      documentSpecies: 'document-species',
      origin: 'origins',
    };
    return apiClient.post(`/registrations/${paths[entity]}`, input);
  },
  setStatus: (entity: string, id: string, active: boolean) =>
    apiClient.patch<unknown>(`/registrations/${entity}/${id}/status`, { active }),
};
