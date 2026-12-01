import { describe, expect, it } from 'vitest';

import { suggestMatches } from './matching';

describe('suggestMatches', () => {
  it('pairs exact amounts within the tolerance, closest date first, one-to-one', () => {
    const suggestions = suggestMatches(
      [
        { id: 'L1', postedAt: '2026-11-10', amount: '-100.00' },
        { id: 'L2', postedAt: '2026-11-12', amount: '-100.00' },
        { id: 'L3', postedAt: '2026-11-12', amount: '50.00' },
      ],
      [
        { id: 'M1', movementDate: '2026-11-11', amount: '-100.00' },
        { id: 'M2', movementDate: '2026-11-12', amount: '-100.00' },
        { id: 'M3', movementDate: '2026-11-20', amount: '50.00' },
      ],
    );
    expect(suggestions).toEqual([
      { lineId: 'L2', movementId: 'M2', dayDistance: 0, confidence: 'HIGH' },
      { lineId: 'L1', movementId: 'M1', dayDistance: 1, confidence: 'MEDIUM' },
    ]);
  });

  it('never matches different signs or amounts', () => {
    expect(
      suggestMatches(
        [{ id: 'L1', postedAt: '2026-11-10', amount: '100.00' }],
        [
          { id: 'M1', movementDate: '2026-11-10', amount: '-100.00' },
          { id: 'M2', movementDate: '2026-11-10', amount: '100.01' },
        ],
      ),
    ).toEqual([]);
  });

  it('respects a custom tolerance', () => {
    const lines = [{ id: 'L1', postedAt: '2026-11-01', amount: '10' }];
    const movements = [{ id: 'M1', movementDate: '2026-11-04', amount: '10.00' }];
    expect(suggestMatches(lines, movements, 2)).toEqual([]);
    expect(suggestMatches(lines, movements, 3)[0]?.confidence).toBe('LOW');
  });
});
