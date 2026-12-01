export interface CompanySummary {
  id: string;
  name: string;
}

export interface AuthSession {
  csrfToken: string;
  user: { id: string; email: string; name: string };
  company: CompanySummary;
  permissions: string[];
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
}

export interface LoginInput {
  email: string;
  password: string;
  companyId?: string;
  totpCode?: string;
}

interface ApiEnvelope<T> {
  data: T;
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string | string[];
    details?: unknown;
  };
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

function isApiEnvelope<T>(value: unknown): value is ApiEnvelope<T> {
  return typeof value === 'object' && value !== null && 'data' in value;
}

function toApiUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export class ApiClient {
  private csrfToken: string | null = null;
  private companyId: string | null = null;

  constructor(private readonly baseUrl: string) {}

  async currentSession(): Promise<AuthSession> {
    const session = await this.request<AuthSession>('/auth/me');
    this.setSession(session);
    return session;
  }

  async login(input: LoginInput): Promise<AuthSession> {
    const session = await this.request<AuthSession>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(input) },
      false,
    );
    this.setSession(session);
    return session;
  }

  async switchCompany(companyId: string): Promise<AuthSession> {
    const session = await this.request<AuthSession>('/auth/switch-company', {
      method: 'POST',
      body: JSON.stringify({ companyId }),
    });
    this.setSession(session);
    return session;
  }

  async logout(): Promise<void> {
    await this.request<{ loggedOut: true }>('/auth/logout', { method: 'POST' });
    this.clearSession();
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'POST', body: JSON.stringify(body) });
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    authenticated = true,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    const method = (init.method ?? 'GET').toUpperCase();

    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    if (authenticated && this.csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      headers.set('x-csrf-token', this.csrfToken);
    }

    if (authenticated && this.companyId) {
      headers.set('x-company-id', this.companyId);
    }

    const response = await fetch(toApiUrl(this.baseUrl, path), {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
    const responseText = await response.text();
    let payload: unknown;

    try {
      payload = responseText ? JSON.parse(responseText) : null;
    } catch {
      throw new ApiClientError(
        'A API retornou uma resposta inválida.',
        response.status,
        'INVALID_API_RESPONSE',
      );
    }

    if (!response.ok) {
      const errorBody = payload as ApiErrorBody;
      const apiError = errorBody?.error;

      // A 401 on the login form is a credential error, not an expired session.
      if (response.status === 401 && authenticated) {
        this.clearSession();
        window.dispatchEvent(new Event('fincore:session-expired'));
      }
      if (response.status === 403 && apiError?.code === 'PASSWORD_CHANGE_REQUIRED') {
        window.dispatchEvent(new Event('fincore:password-change-required'));
      }

      const message = Array.isArray(apiError?.message)
        ? apiError.message.join(' ')
        : apiError?.message ?? 'Não foi possível concluir a solicitação.';

      throw new ApiClientError(
        message,
        response.status,
        apiError?.code ?? 'REQUEST_FAILED',
        apiError?.details,
      );
    }

    if (!isApiEnvelope<T>(payload)) {
      throw new ApiClientError(
        'A API retornou um formato de sucesso inesperado.',
        response.status,
        'INVALID_API_RESPONSE',
      );
    }

    return payload.data;
  }

  private setSession(session: AuthSession): void {
    this.csrfToken = session.csrfToken;
    this.companyId = session.company.id;
  }

  private clearSession(): void {
    this.csrfToken = null;
    this.companyId = null;
  }
}

export const apiClient = new ApiClient(
  import.meta.env.VITE_API_BASE_URL || '/api',
);
