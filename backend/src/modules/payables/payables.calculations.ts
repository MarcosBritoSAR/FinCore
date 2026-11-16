import Decimal from 'decimal.js';

export interface SettlementAmounts {
  amount: Decimal.Value;
  additions: Decimal.Value;
  fine: Decimal.Value;
  interest: Decimal.Value;
  discount: Decimal.Value;
}

export function calculateOutstandingBalance(
  nominalAmount: Decimal.Value,
  settlements: readonly SettlementAmounts[],
): Decimal {
  return settlements.reduce(
    (balance, settlement) =>
      balance
        .minus(settlement.amount)
        .plus(settlement.additions)
        .plus(settlement.fine)
        .plus(settlement.interest)
        .minus(settlement.discount),
    new Decimal(nominalAmount),
  );
}

export function calculateSettlementBalance(
  outstandingBalance: Decimal.Value,
  settlement: SettlementAmounts,
): Decimal {
  return calculateOutstandingBalance(outstandingBalance, [settlement]);
}
