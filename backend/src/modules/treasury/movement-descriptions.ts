import type { PrismaService } from '../../prisma/prisma.service';

interface DescribableMovement {
  id: string;
  type: string;
  sourceId: string;
  description: string | null;
}

/** Resolves human-readable descriptions for movements created by settlements, reversals and transfers. */
export async function describeMovements(
  prisma: PrismaService,
  companyId: string,
  movements: readonly DescribableMovement[],
): Promise<Map<string, string>> {
  const byType = (types: string[]) =>
    movements.filter((movement) => types.includes(movement.type)).map((movement) => movement.sourceId);

  const payableSettlementIds = byType(['PAYABLE_SETTLEMENT']);
  const payableReversalIds = byType(['PAYABLE_REVERSAL']);
  const receivableSettlementIds = byType(['RECEIVABLE_SETTLEMENT']);
  const receivableReversalIds = byType(['RECEIVABLE_REVERSAL']);
  const transferIds = byType(['TRANSFER_OUT', 'TRANSFER_IN', 'TRANSFER_REVERSAL_OUT', 'TRANSFER_REVERSAL_IN']);

  const [payableSettlements, payableReversals, receivableSettlements, receivableReversals, transfers] =
    await Promise.all([
      payableSettlementIds.length
        ? prisma.payableSettlement.findMany({
            where: { companyId, id: { in: payableSettlementIds } },
            select: { id: true, title: { select: { documentNumber: true, supplier: { select: { name: true } } } } },
          })
        : [],
      payableReversalIds.length
        ? prisma.payableReversal.findMany({
            where: { companyId, id: { in: payableReversalIds } },
            select: {
              id: true,
              settlement: { select: { title: { select: { documentNumber: true, supplier: { select: { name: true } } } } } },
            },
          })
        : [],
      receivableSettlementIds.length
        ? prisma.receivableSettlement.findMany({
            where: { companyId, id: { in: receivableSettlementIds } },
            select: { id: true, title: { select: { documentNumber: true, customer: { select: { name: true } } } } },
          })
        : [],
      receivableReversalIds.length
        ? prisma.receivableReversal.findMany({
            where: { companyId, id: { in: receivableReversalIds } },
            select: {
              id: true,
              settlement: { select: { title: { select: { documentNumber: true, customer: { select: { name: true } } } } } },
            },
          })
        : [],
      transferIds.length
        ? prisma.accountTransfer.findMany({
            where: { companyId, id: { in: transferIds } },
            select: {
              id: true,
              description: true,
              fromAccount: { select: { name: true } },
              toAccount: { select: { name: true } },
            },
          })
        : [],
    ]);

  const sources = new Map<string, string>();
  for (const item of payableSettlements) {
    sources.set(`PAYABLE_SETTLEMENT:${item.id}`, `Pagamento ${item.title.documentNumber} · ${item.title.supplier.name}`);
  }
  for (const item of payableReversals) {
    const title = item.settlement.title;
    sources.set(`PAYABLE_REVERSAL:${item.id}`, `Estorno pagamento ${title.documentNumber} · ${title.supplier.name}`);
  }
  for (const item of receivableSettlements) {
    sources.set(`RECEIVABLE_SETTLEMENT:${item.id}`, `Recebimento ${item.title.documentNumber} · ${item.title.customer.name}`);
  }
  for (const item of receivableReversals) {
    const title = item.settlement.title;
    sources.set(`RECEIVABLE_REVERSAL:${item.id}`, `Estorno recebimento ${title.documentNumber} · ${title.customer.name}`);
  }
  for (const item of transfers) {
    const route = `${item.fromAccount.name} → ${item.toAccount.name}`;
    for (const type of ['TRANSFER_OUT', 'TRANSFER_IN']) sources.set(`${type}:${item.id}`, `Transferência ${route} · ${item.description}`);
    for (const type of ['TRANSFER_REVERSAL_OUT', 'TRANSFER_REVERSAL_IN']) sources.set(`${type}:${item.id}`, `Estorno transferência ${route}`);
  }

  const result = new Map<string, string>();
  for (const movement of movements) {
    const resolved = sources.get(`${movement.type}:${movement.sourceId}`);
    result.set(movement.id, resolved ?? movement.description ?? (movement.type === 'OPENING_BALANCE' ? 'Saldo inicial' : movement.type));
  }
  return result;
}
