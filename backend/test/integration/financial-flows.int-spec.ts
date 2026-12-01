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

describe('Financial flows against PostgreSQL', () => {
  let t: TestApp;
  let admin: Session;
  let accountId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const { email } = await seedCompany(t.prisma, 'Flows');
    admin = await login(t.app, email);
    const catalog = await seedCatalog(admin);
    accountId = catalog.account.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('settles a payable partially, then fully, keeping the account ledger consistent', async () => {
    const title = await ok(admin.post('/payables', payableInput({ nominalAmount: '1000.00' })));
    expect(title.status).toBe('OPEN');

    const partial = await ok(admin.post(`/payables/${title.id}/settlements`, {
      paymentDate: '2026-11-10', paymentMethod: 'PIX', accountId, amount: '400.00', idempotencyKey: randomUUID(),
    }));
    expect(partial.status).toBe('PARTIALLY_SETTLED');
    expect(partial.outstandingBalance).toBe('600.00');

    // Interest increases the title balance; the cash movement is only what was paid.
    const final = await ok(admin.post(`/payables/${title.id}/settlements`, {
      paymentDate: '2026-11-12', paymentMethod: 'PIX', accountId, amount: '610.00', interest: '10.00', idempotencyKey: randomUUID(),
    }));
    expect(final.status).toBe('SETTLED');
    expect(final.outstandingBalance).toBe('0.00');
    expect(await accountBalance(admin, accountId)).toBe('8990.00');
  });

  it('is idempotent: repeating a settlement key returns the same result and rejects different data', async () => {
    const title = await ok(admin.post('/payables', payableInput({ nominalAmount: '300.00' })));
    const before = await accountBalance(admin, accountId);
    const body = { paymentDate: '2026-11-10', paymentMethod: 'Boleto', accountId, amount: '100.00', idempotencyKey: randomUUID() };

    await ok(admin.post(`/payables/${title.id}/settlements`, body));
    const replay = await ok(admin.post(`/payables/${title.id}/settlements`, body));
    expect(replay.outstandingBalance).toBe('200.00');

    const conflict = await admin.post(`/payables/${title.id}/settlements`, { ...body, amount: '150.00' });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const settlements = await t.prisma.payableSettlement.count({ where: { titleId: title.id } });
    expect(settlements).toBe(1);
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(Number(before) - 100, 2);
  });

  it('serializes concurrent settlements of the same title: only one can pay the full balance', async () => {
    const title = await ok(admin.post('/payables', payableInput({ nominalAmount: '500.00' })));
    const before = Number(await accountBalance(admin, accountId));
    const attempt = () =>
      admin.post(`/payables/${title.id}/settlements`, {
        paymentDate: '2026-11-10', paymentMethod: 'PIX', accountId, amount: '500.00', idempotencyKey: randomUUID(),
      });

    const results = await Promise.all([attempt(), attempt(), attempt(), attempt()]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409 || status === 400)).toHaveLength(3);

    const settlements = await t.prisma.payableSettlement.findMany({ where: { titleId: title.id } });
    expect(settlements).toHaveLength(1);
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(before - 500, 2);
  });

  it('rolls back title, settlement and movement when the audit insert fails inside the transaction', async () => {
    const title = await ok(admin.post('/payables', payableInput({ nominalAmount: '250.00' })));
    const before = await accountBalance(admin, accountId);
    await t.prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION fail_settlement_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW."action" = 'PAYABLE_SETTLED' THEN RAISE EXCEPTION 'forced audit failure'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql;
    `);
    await t.prisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_settlement_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fail_settlement_audit();`,
    );
    try {
      const response = await admin.post(`/payables/${title.id}/settlements`, {
        paymentDate: '2026-11-10', paymentMethod: 'PIX', accountId, amount: '250.00', idempotencyKey: randomUUID(),
      });
      expect(response.status).toBe(500);
      expect(response.body.error.message).not.toContain('forced audit failure');
    } finally {
      await t.prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS fail_settlement_audit ON "AuditLog";`);
      await t.prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS fail_settlement_audit();`);
    }

    const stored = await t.prisma.payableTitle.findUniqueOrThrow({ where: { id: title.id } });
    expect(stored.status).toBe('OPEN');
    expect(await t.prisma.payableSettlement.count({ where: { titleId: title.id } })).toBe(0);
    expect(await accountBalance(admin, accountId)).toBe(before);
  });

  it('reverses a payable settlement without deleting history', async () => {
    const title = await ok(admin.post('/payables', payableInput({ nominalAmount: '120.00' })));
    const before = await accountBalance(admin, accountId);
    const settled = await ok(admin.post(`/payables/${title.id}/settlements`, {
      paymentDate: '2026-11-10', paymentMethod: 'PIX', accountId, amount: '120.00', idempotencyKey: randomUUID(),
    }));
    const settlementId = settled.settlements[0].id;
    const reversed = await ok(admin.post(`/payables/settlements/${settlementId}/reverse`, {
      reason: 'Pagamento duplicado no banco', idempotencyKey: randomUUID(),
    }));
    expect(reversed.status).toBe('OPEN');
    expect(reversed.outstandingBalance).toBe('120.00');
    expect(await accountBalance(admin, accountId)).toBe(before);
    expect(await t.prisma.payableSettlement.count({ where: { titleId: title.id } })).toBe(1);
    expect(await t.prisma.payableReversal.count({ where: { settlementId } })).toBe(1);
  });

  it('cancels and renegotiates payables preserving the original title', async () => {
    const toCancel = await ok(admin.post('/payables', payableInput()));
    const canceled = await ok(admin.post(`/payables/${toCancel.id}/cancel`, { reason: 'Lançamento em duplicidade' }));
    expect(canceled.status).toBe('CANCELED');

    const original = await ok(admin.post('/payables', payableInput({ nominalAmount: '800.00' })));
    const renegotiated = await ok(admin.post(`/payables/${original.id}/renegotiate`, {
      dueAt: '2026-12-20', additions: '40.00', discount: '0', reason: 'Acordo com fornecedor',
    }));
    const stored = await t.prisma.payableTitle.findUniqueOrThrow({ where: { id: original.id } });
    expect(stored.status).toBe('RENEGOTIATED');
    const replacement = await t.prisma.payableTitle.findFirstOrThrow({ where: { replacesTitleId: original.id } });
    expect(replacement.nominalAmount.toFixed(2)).toBe('840.00');
    expect(renegotiated).toBeTruthy();
  });

  it('receives a receivable, credits the account and reverses it', async () => {
    const title = await ok(admin.post('/receivables', receivableInput({ nominalAmount: '2500.00' })));
    const before = Number(await accountBalance(admin, accountId));
    const received = await ok(admin.post(`/receivables/${title.id}/settlements`, {
      paymentDate: '2026-11-15', paymentMethod: 'PIX', accountId, amount: '2500.00', idempotencyKey: randomUUID(),
    }));
    expect(received.status).toBe('SETTLED');
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(before + 2500, 2);

    const settlementId = received.settlements[0].id;
    const reversed = await ok(admin.post(`/receivables/settlements/${settlementId}/reverse`, {
      reason: 'Cheque devolvido', idempotencyKey: randomUUID(),
    }));
    expect(reversed.status).toBe('OPEN');
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(before, 2);
  });

  it('transfers between accounts with double entry, idempotency and reversal', async () => {
    const reserve = await ok(admin.post('/registrations/accounts', { name: 'Caixa Reserva', openingDate: '2026-01-01', openingBalance: '0' }));
    const before = Number(await accountBalance(admin, accountId));
    const body = {
      fromAccountId: accountId, toAccountId: reserve.id, amount: '700.00', transferDate: '2026-11-20',
      description: 'Reforço de caixa', idempotencyKey: `tr-${randomUUID()}`,
    };
    const transfer = await ok(admin.post('/treasury/transfers', body));
    const replay = await ok(admin.post('/treasury/transfers', body));
    expect(replay.id).toBe(transfer.id);
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(before - 700, 2);
    expect(await accountBalance(admin, reserve.id)).toBe('700.00');

    const sameAccount = await admin.post('/treasury/transfers', { ...body, toAccountId: accountId, idempotencyKey: `tr-${randomUUID()}` });
    expect(sameAccount.status).toBe(400);

    const reversed = await ok(admin.post(`/treasury/transfers/${transfer.id}/reverse`, { reason: 'Conta errada' }));
    expect(reversed.status).toBe('REVERSED');
    expect(Number(await accountBalance(admin, accountId))).toBeCloseTo(before, 2);
    expect(await accountBalance(admin, reserve.id)).toBe('0.00');
    const again = await admin.post(`/treasury/transfers/${transfer.id}/reverse`, { reason: 'Conta errada' });
    expect(again.status).toBe(409);

    const statement = await ok(admin.get(`/treasury/accounts/${reserve.id}/statement?from=2026-01-01&to=2030-12-31`));
    expect(statement.movements.map((movement: { type: string }) => movement.type)).toEqual([
      'OPENING_BALANCE', 'TRANSFER_IN', 'TRANSFER_REVERSAL_IN',
    ]);
    expect(statement.closingBalance).toBe('0.00');
  });

  it('isolates tenants: another company cannot read or settle these titles', async () => {
    const title = await ok(admin.post('/payables', payableInput()));
    const other = await seedCompany(t.prisma, 'Other');
    const intruder = await login(t.app, other.email);

    expect((await intruder.get(`/payables/${title.id}`)).status).toBe(404);
    const attempt = await intruder.post(`/payables/${title.id}/settlements`, {
      paymentDate: '2026-11-10', paymentMethod: 'PIX', accountId, amount: '10.00', idempotencyKey: randomUUID(),
    });
    expect([404, 409]).toContain(attempt.status);
    const spoofed = await intruder.agent.get(`/api/payables/${title.id}`).set('x-company-id', title.companyId ?? '');
    expect([403, 404]).toContain(spoofed.status);
  });
});
