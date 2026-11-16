import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiClient, ApiClientError } from './api-client';

describe('ApiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the session cookie and uses the standard API envelope', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            csrfToken: 'csrf-token',
            user: { id: 'user-id', email: 'admin@example.com', name: 'Admin' },
            company: { id: 'company-id', name: 'Loja' },
            permissions: ['company:read'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const client = new ApiClient('/api');

    await client.currentSession();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({ credentials: 'include', method: 'GET' }),
    );
  });

  it('surfaces structured API errors instead of treating them as successful data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'COMPANY_ACCESS_DENIED',
            message: 'Sem acesso.',
          },
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      ),
    );
    const client = new ApiClient('/api');

    await expect(client.currentSession()).rejects.toMatchObject({
      status: 403,
      code: 'COMPANY_ACCESS_DENIED',
      message: 'Sem acesso.',
    });
  });
});
