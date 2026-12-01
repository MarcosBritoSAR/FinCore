import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accountBalance,
  createTestApp,
  login,
  ok,
  payableInput,
  receivableInput,
  seedCatalog,
  seedCompany,
  type Session,
  type TestApp,
} from './harness';

function ofx(transactions: Array<{ fitId: string; date: string; amount: string; memo: string }>, ledger?: string) {
  const items = transactions
    .map(
      (item) => `<STMTTRN>
<TRNTYPE>${item.amount.startsWith('-') ? 'DEBIT' : 'CREDIT'}
<DTPOSTED>${item.date.replace(/-/g, '')}120000[-3:BRT]
<TRNAMT>${item.amount}
<FITID>${item.fitId}
<MEMO>${item.memo}
</STMTTRN>`,
    )
    .join('\n');
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0341<ACCTID>12345-6</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261101
<DTEND>20261130
${items}
</BANKTRANLIST>
${ledger ? `<LEDGERBAL><BALAMT>${ledger}<DTASOF>20261130</LEDGERBAL>` : ''}
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;
}

describe('Bank reconciliation and reports against PostgreSQL', () => {
  let t: TestApp;
  let admin: Session;
  let accountId: string;
  let storeId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const { email } = await seedCompany(t.prisma, 'Recon');
    admin = await login(t.app, email);
    const catalog = await seedCatalog(admin, '5000.00');
    accountId = catalog.account.id;
    storeId = catalog.store.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('imports OFX idempotently, suggests matches, confirms, adjusts and undoes', async () => {
    const payable = await ok(admin.post('/payables', payableInput({ nominalAmount: '1200.00' })));
    await ok(admin.post(`/payables/${payable.id}/settlements`, {
      paymentDate: '2026-11-10', paymentMethod: 'TED', accountId, amount: '1200.00', idempotencyKey: randomUUID(),
    }));

    const content = ofx(
      [
        { fitId: 'F1', date: '2026-11-11', amount: '-1200.00', memo: 'TED FORNECEDOR ALFA' },
        { fitId: 'F2', date: '2026-11-30', amount: '-15.90', memo: 'TARIFA PACOTE SERVICOS' },
      ],
      '3784.10',
    );
    const imported = await ok(admin.post(`/reconciliation/accounts/${accountId}/statements`, { fileName: 'nov.ofx', content }));
    expect(imported.totalLines).toBe(2);
    expect(imported.newLines).toBe(2);

    const duplicateFile = await admin.post(`/reconciliation/accounts/${accountId}/statements`, { fileName: 'nov.ofx', content });
    expect(duplicateFile.status).toBe(409);
    expect(duplicateFile.body.error.code).toBe('STATEMENT_ALREADY_IMPORTED');

    // A different file overlapping the same FITIDs only adds new lines.
    const overlapping = await ok(admin.post(`/reconciliation/accounts/${accountId}/statements`, {
      fileName: 'nov-parcial.ofx',
      content: ofx([{ fitId: 'F1', date: '2026-11-11', amount: '-1200.00', memo: 'TED FORNECEDOR ALFA (repetido)' }]),
    }));
    expect(overlapping.newLines).toBe(0);
    expect(await t.prisma.bankStatementLine.count({ where: { accountId } })).toBe(2);

    const workspace = await ok(admin.get(`/reconciliation/accounts/${accountId}/workspace?status=PENDING`));
    const tedLine = workspace.lines.find((line: { fitId: string }) => line.fitId === 'F1');
    const feeLine = workspace.lines.find((line: { fitId: string }) => line.fitId === 'F2');
    expect(tedLine.suggestion).toMatchObject({ amount: '-1200.00', confidence: 'MEDIUM' });
    expect(tedLine.suggestion.description).toContain('Fornecedor Alfa');
    expect(feeLine.suggestion).toBeNull();

    await ok(admin.post(`/reconciliation/lines/${tedLine.id}/match`, { movementId: tedLine.suggestion.id }));
    const doubleMatch = await admin.post(`/reconciliation/lines/${feeLine.id}/match`, { movementId: tedLine.suggestion.id });
    expect(doubleMatch.status).toBeGreaterThanOrEqual(400);

    const balanceBeforeFee = Number(await accountBalance(admin, accountId));
    await ok(admin.post(`/reconciliation/lines/${feeLine.id}/adjustment`, { description: 'Tarifa bancária de novembro' }));
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(balanceBeforeFee - 15.9, 2);

    const summary = (await ok(admin.get(`/reconciliation/accounts/${accountId}/workspace?status=ALL`))).summary;
    expect(summary).toMatchObject({ pending: 0, reconciled: 2, bankBalance: '3784.10', difference: '0.00' });

    // Undoing an adjustment also reverses its accounting effect.
    await ok(admin.post(`/reconciliation/lines/${feeLine.id}/unmatch`));
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(balanceBeforeFee, 2);
    await ok(admin.post(`/reconciliation/lines/${feeLine.id}/ignore`));
    await ok(admin.post(`/reconciliation/lines/${feeLine.id}/restore`));
  });

  it('rejects malformed OFX files', async () => {
    const response = await admin.post(`/reconciliation/accounts/${accountId}/statements`, { fileName: 'x.ofx', content: 'not an ofx file at all' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('OFX_INVALID');
  });

  it('builds the DRE by competence and by cash from persisted data', async () => {
    await ok(admin.post('/receivables', receivableInput({ nominalAmount: '3000.00', competenceAt: '2026-10-05', issuedAt: '2026-10-05' })));
    const paid = await ok(admin.post('/payables', payableInput({ nominalAmount: '900.00', competenceAt: '2026-10-03', issuedAt: '2026-10-03' })));
    await ok(admin.post('/payables', payableInput({ nominalAmount: '100.00', competenceAt: '2026-10-04', issuedAt: '2026-10-04' })));
    const canceled = await ok(admin.post('/payables', payableInput({ nominalAmount: '5000.00', competenceAt: '2026-10-04', issuedAt: '2026-10-04' })));
    await ok(admin.post(`/payables/${canceled.id}/cancel`, { reason: 'Lançado por engano' }));
    await ok(admin.post(`/payables/${paid.id}/settlements`, {
      paymentDate: '2026-10-20', paymentMethod: 'PIX', accountId, amount: '900.00', idempotencyKey: randomUUID(),
    }));

    const competence = await ok(admin.get('/reports/dre?from=2026-10-01&to=2026-10-31&basis=COMPETENCE'));
    expect(competence.revenue.total).toBe('3000.00');
    expect(competence.expenses.total).toBe('1000.00');
    expect(competence.result).toBe('2000.00');
    expect(competence.margin).toBe('66.7');
    expect(competence.comparisonPeriod).toEqual({ from: '2026-08-31', to: '2026-09-30' });

    const cash = await ok(admin.get('/reports/dre?from=2026-10-01&to=2026-10-31&basis=CASH'));
    expect(cash.revenue.total).toBe('0.00');
    expect(cash.expenses.total).toBe('900.00');

    const byStore = await ok(admin.get(`/reports/dre?from=2026-10-01&to=2026-10-31&storeId=${storeId}`));
    expect(byStore.expenses.total).toBe('1000.00');

    const indicators = await ok(admin.get('/reports/indicators'));
    expect(indicators).toHaveProperty('receivableAging.total');
    expect(indicators).toHaveProperty('cashCoverageMonths');
    const monthly = await ok(admin.get('/reports/monthly?months=6'));
    expect(monthly).toHaveLength(6);
    // The window ends at the current business month (regression: it used to be shifted one month ahead).
    const currentMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());
    expect(monthly[5].month).toBe(currentMonth);
  });
});
