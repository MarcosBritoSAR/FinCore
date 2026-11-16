import { describe, expect, it } from 'vitest';

import { calculateOutstandingBalance, calculateSettlementBalance } from './payables.calculations';

describe('payables balance calculations', () => {
  it('applies partial payment and each adjustment using decimal arithmetic', () => {
    const balance = calculateSettlementBalance('1000.00', {
      amount: '600.00',
      additions: '50.00',
      fine: '10.00',
      interest: '5.00',
      discount: '20.00',
    });

    expect(balance.toFixed(2)).toBe('445.00');
  });

  it('recomputes the title from only non-reversed settlements', () => {
    const balance = calculateOutstandingBalance('1000.00', [
      { amount: '600.00', additions: '50.00', fine: '10.00', interest: '5.00', discount: '20.00' },
      { amount: '445.00', additions: '0', fine: '0', interest: '0', discount: '0' },
    ]);

    expect(balance.toFixed(2)).toBe('0.00');
  });

  it('preserves cents precisely across repeated settlements', () => {
    const balance = calculateOutstandingBalance('0.30', [
      { amount: '0.10', additions: '0', fine: '0', interest: '0', discount: '0' },
      { amount: '0.10', additions: '0', fine: '0', interest: '0', discount: '0' },
    ]);

    expect(balance.toFixed(2)).toBe('0.10');
  });
});
