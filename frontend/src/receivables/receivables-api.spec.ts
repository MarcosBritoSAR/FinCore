import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@/lib/api-client';
import { fetchAllReceivableTitles, initialReceivableFilters } from './receivables-api';

vi.mock('@/lib/api-client', () => ({
  apiClient: { get: vi.fn() },
}));

describe('fetchAllReceivableTitles', () => {
  afterEach(() => vi.resetAllMocks());

  it('fetches each page of the filtered report, not only the current screen page', async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({
        items: [{ id: 'title-1' }],
        pagination: { page: 1, pageSize: 100, total: 101, totalPages: 2 },
      } as never)
      .mockResolvedValueOnce({
        items: [{ id: 'title-2' }],
        pagination: { page: 2, pageSize: 100, total: 101, totalPages: 2 },
      } as never);

    const titles = await fetchAllReceivableTitles({
      ...initialReceivableFilters,
      q: 'NF',
      page: 4,
    });

    expect(titles.map((title) => title.id)).toEqual(['title-1', 'title-2']);
    expect(apiClient.get).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('q=NF'),
    );
    expect(apiClient.get).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('page=1&pageSize=100'),
    );
    expect(apiClient.get).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('page=2&pageSize=100'),
    );
  });

  it('rejects exports above the documented 10,000-title limit', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      items: [],
      pagination: { page: 1, pageSize: 100, total: 10_001, totalPages: 101 },
    } as never);

    await expect(fetchAllReceivableTitles(initialReceivableFilters))
      .rejects.toThrow(/excede 10\.000 títulos/);
    expect(apiClient.get).toHaveBeenCalledOnce();
  });
});
