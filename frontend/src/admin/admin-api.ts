import { apiClient } from '@/lib/api-client';

export type RoleKey = 'COMPANY_ADMIN' | 'FINANCE_USER' | 'AUDITOR';

export interface Member {
  id: string;
  active: boolean;
  createdAt: string;
  role: { key: RoleKey; name: string };
  isCurrentUser: boolean;
  lastSeenAt: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    active: boolean;
    mfaEnabled: boolean;
    mustChangePassword: boolean;
    locked: boolean;
    sharedWithOtherCompanies: boolean;
  };
}

export interface Role {
  key: RoleKey;
  name: string;
  description: string;
  permissions: Array<{ key: string; description: string }>;
}

export interface AuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string; email: string } | null;
}

export interface AuditPage {
  items: AuditEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  facets: { actions: string[]; entities: string[]; actors: Array<{ id: string; name: string }> };
}

export const adminApi = {
  members: () => apiClient.get<Member[]>('/members'),
  roles: () => apiClient.get<Role[]>('/members/roles'),
  createMember: (input: { name: string; email: string; roleKey: RoleKey }) =>
    apiClient.post<{ membershipId: string; existingUser: boolean; temporaryPassword: string | null }>('/members', input),
  updateMember: (id: string, input: { roleKey?: RoleKey; active?: boolean }) => apiClient.patch(`/members/${id}`, input),
  resetPassword: (id: string) => apiClient.post<{ temporaryPassword: string }>(`/members/${id}/reset-password`, {}),
  resetMfa: (id: string) => apiClient.post(`/members/${id}/reset-mfa`, {}),
  unlock: (id: string) => apiClient.post(`/members/${id}/unlock`, {}),
  audit: (params: Record<string, string | number | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(key, String(value));
    return apiClient.get<AuditPage>(`/audit?${query.toString()}`);
  },
};
