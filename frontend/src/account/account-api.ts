import { apiClient } from '@/lib/api-client';

export interface AccountSession {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  ipAddress: string | null;
  company: { id: string; name: string };
  current: boolean;
}

export interface AccountProfile {
  id: string;
  name: string;
  email: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  passwordChangedAt: string | null;
  createdAt: string;
  roleKey: string | null;
  company: { id: string; name: string };
}

export const accountApi = {
  profile: () => apiClient.get<AccountProfile>('/account'),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiClient.post<{ changed: true }>('/account/password', { currentPassword, newPassword }),
  startMfa: () => apiClient.post<{ secret: string; otpauthUrl: string }>('/account/mfa/setup', {}),
  enableMfa: (code: string) => apiClient.post('/account/mfa/enable', { code }),
  disableMfa: (password: string, code: string) => apiClient.post('/account/mfa/disable', { password, code }),
  sessions: () => apiClient.get<AccountSession[]>('/account/sessions'),
  revokeSession: (id: string) => apiClient.delete(`/account/sessions/${id}`),
  revokeOthers: () => apiClient.post<{ revoked: number }>('/account/sessions/revoke-others', {}),
};

export function describeUserAgent(userAgent: string | null): string {
  if (!userAgent) return 'Dispositivo desconhecido';
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Chrome\//.test(userAgent) ? 'Chrome' : /Firefox\//.test(userAgent) ? 'Firefox' : /Safari\//.test(userAgent) ? 'Safari' : 'Navegador';
  const os = /Windows/.test(userAgent) ? 'Windows' : /Android/.test(userAgent) ? 'Android' : /iPhone|iPad/.test(userAgent) ? 'iOS' : /Mac OS/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ');
}
