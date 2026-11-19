import { describe, expect, it } from 'vitest';

import { calculateCashDifference, calculateIndicators } from './cash-calculations';

describe('cash closing calculations', () => {
  it('calculates the cash shortage from supply, sangria and closing cash', () => {
    const difference = calculateCashDifference({
      cashDeclaration: '500.00',
      closingCash: '300.00',
      totalSangrias: '150.00',
      initialSupply: '100.00',
      paidExpenses: '50.00',
    });
    expect(difference.toFixed(2)).toBe('-100.00');
  });

  it('returns zero for a balanced cash with no supply or expenses', () => {
    const difference = calculateCashDifference({
      cashDeclaration: '320.00',
      closingCash: '320.00',
      totalSangrias: '0',
      initialSupply: '0',
      paidExpenses: '0',
    });
    expect(difference.toFixed(2)).toBe('0.00');
  });

  it('calculates flash conference and net sale', () => {
    const indicators = calculateIndicators({
      tac: '4820.00',
      prazo: '950.00',
      sangrias: '1500.00',
      diferenca: '15.00',
    });
    expect(indicators.conferenciaFlash.toFixed(2)).toBe('4270.00');
    expect(indicators.vendaLiquidaApurada.toFixed(2)).toBe('5755.00');
  });
});
