import Decimal from 'decimal.js';

export function calculateCashDifference(input: {
  cashDeclaration: Decimal.Value;
  closingCash: Decimal.Value;
  totalSangrias: Decimal.Value;
  initialSupply: Decimal.Value;
  paidExpenses: Decimal.Value;
}) {
  const netCash =
    new Decimal(input.closingCash)
      .plus(input.totalSangrias)
      .plus(input.paidExpenses)
      .minus(input.initialSupply);
  return netCash.minus(new Decimal(input.cashDeclaration));
}

export function calculateIndicators(input: {
  tac: Decimal.Value;
  prazo: Decimal.Value;
  sangrias: Decimal.Value;
  diferenca: Decimal.Value;
}) {
  const tac = new Decimal(input.tac);
  const prazo = new Decimal(input.prazo);
  const sangrias = new Decimal(input.sangrias);
  const diferenca = new Decimal(input.diferenca);
  return {
    conferenciaFlash: tac.plus(prazo).minus(sangrias),
    vendaLiquidaApurada: tac.plus(prazo).minus(diferenca),
  };
}
