import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateTotp } from '../../src/common/security/totp';
import { createTestApp, login, ok, PASSWORD, seedCatalog, seedCompany, wrap, type Session, type TestApp } from './harness';

describe('Security and administration against PostgreSQL', () => {
  let t: TestApp;
  let admin: Session;
  let adminEmail: string;

  beforeAll(async () => {
    t = await createTestApp();
    const seeded = await seedCompany(t.prisma, 'Security');
    adminEmail = seeded.email;
    admin = await login(t.app, adminEmail);
    await seedCatalog(admin);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('onboards a member with a temporary password that must be replaced before any other action', async () => {
    const created = await ok(admin.post('/members', { name: 'Ana Financeiro', email: 'ana@example.test', roleKey: 'FINANCE_USER' }));
    expect(created.temporaryPassword).toHaveLength(16);

    const member = await login(t.app, 'ana@example.test', created.temporaryPassword);
    const me = await ok(member.get('/auth/me'));
    expect(me.mustChangePassword).toBe(true);

    const blocked = await member.get('/payables');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const weak = await member.post('/account/password', { currentPassword: created.temporaryPassword, newPassword: 'short' });
    expect(weak.status).toBe(400);
    await ok(member.post('/account/password', { currentPassword: created.temporaryPassword, newPassword: 'nova-senha-segura-2026' }));
    expect((await member.get('/payables')).status).toBe(200);

    // Finance users cannot manage members or read the audit trail.
    expect((await member.get('/members')).status).toBe(403);
    expect((await member.get('/audit')).status).toBe(403);
  });

  it('enforces role changes and protects the last administrator', async () => {
    const members = await ok(admin.get('/members'));
    const ana = members.find((item: { user: { email: string } }) => item.user.email === 'ana@example.test');
    const self = members.find((item: { isCurrentUser: boolean }) => item.isCurrentUser);

    await ok(admin.patch(`/members/${ana.id}`, { roleKey: 'AUDITOR' }));
    const auditor = await login(t.app, 'ana@example.test', 'nova-senha-segura-2026');
    expect((await auditor.get('/payables')).status).toBe(200);
    expect((await auditor.post('/registrations/suppliers', { name: 'Fornecedor Gama' })).status).toBe(403);
    expect((await auditor.get('/audit')).status).toBe(200);

    const selfDemotion = await admin.patch(`/members/${self.id}`, { roleKey: 'AUDITOR' });
    expect(selfDemotion.status).toBe(400);

    await ok(admin.patch(`/members/${ana.id}`, { active: false }));
    expect((await auditor.get('/payables')).status).toBe(401);
    const deniedLogin = await request(t.app.getHttpServer()).post('/api/auth/login').send({ email: 'ana@example.test', password: 'nova-senha-segura-2026' });
    expect(deniedLogin.status).toBe(403);
  });

  it('enrolls MFA with TOTP and requires the code on login', async () => {
    const setup = await ok(admin.post('/account/mfa/setup'));
    expect(setup.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    expect((await admin.post('/account/mfa/enable', { code: '000000' })).status).toBe(400);
    await ok(admin.post('/account/mfa/enable', { code: generateTotp(setup.secret) }));

    const server = request(t.app.getHttpServer());
    const withoutCode = await server.post('/api/auth/login').send({ email: adminEmail, password: PASSWORD });
    expect(withoutCode.status).toBe(401);
    expect(withoutCode.body.error.code).toBe('MFA_REQUIRED');

    const agent = request.agent(t.app.getHttpServer());
    const withCode = await agent.post('/api/auth/login').send({ email: adminEmail, password: PASSWORD, totpCode: generateTotp(setup.secret) });
    expect(withCode.status).toBe(200);
    admin = wrap(agent, withCode.body.data.csrfToken);

    const stored = await t.prisma.user.findUniqueOrThrow({ where: { email: adminEmail } });
    expect(stored.mfaSecret).not.toContain(setup.secret);

    await ok(admin.post('/account/mfa/disable', { password: PASSWORD, code: generateTotp(setup.secret) }));
  });

  it('locks the account after repeated failures and lets an administrator unlock it', async () => {
    const created = await ok(admin.post('/members', { name: 'Bruno Caixa', email: 'bruno@example.test', roleKey: 'FINANCE_USER' }));
    const server = request(t.app.getHttpServer());
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await server.post('/api/auth/login').send({ email: 'bruno@example.test', password: 'senha-totalmente-errada' });
      expect(response.status).toBe(401);
    }
    const locked = await server.post('/api/auth/login').send({ email: 'bruno@example.test', password: created.temporaryPassword });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');

    const bruno = (await ok(admin.get('/members'))).find((item: { user: { email: string } }) => item.user.email === 'bruno@example.test');
    expect(bruno.user.locked).toBe(true);
    await ok(admin.post(`/members/${bruno.id}/unlock`));
    await login(t.app, 'bruno@example.test', created.temporaryPassword);

    const reset = await ok(admin.post(`/members/${bruno.id}/reset-password`));
    const oldPassword = await server.post('/api/auth/login').send({ email: 'bruno@example.test', password: created.temporaryPassword });
    expect(oldPassword.status).toBe(401);
    await login(t.app, 'bruno@example.test', reset.temporaryPassword);
  });

  it('lists and revokes sessions, and records everything in the audit trail', async () => {
    const second = await login(t.app, adminEmail);
    const sessions = await ok(admin.get('/account/sessions'));
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    await ok(admin.post('/account/sessions/revoke-others'));
    expect((await second.get('/auth/me')).status).toBe(401);

    const audit = await ok(admin.get('/audit?pageSize=200'));
    const actions = audit.items.map((item: { action: string }) => item.action);
    for (const action of ['MEMBER_ADDED', 'MEMBER_UPDATED', 'ACCOUNT_MFA_ENABLED', 'MEMBER_PASSWORD_RESET', 'ACCOUNT_OTHER_SESSIONS_REVOKED']) {
      expect(actions).toContain(action);
    }
    const filtered = await ok(admin.get('/audit?action=MEMBER_ADDED'));
    expect(filtered.items.every((item: { action: string }) => item.action === 'MEMBER_ADDED')).toBe(true);
  });

  it('switches company only to companies the user belongs to', async () => {
    const other = await seedCompany(t.prisma, 'Second');
    const companies = await ok(admin.get('/auth/companies'));
    expect(companies).toHaveLength(1);
    const denied = await admin.post('/auth/switch-company', { companyId: other.company.id });
    expect(denied.status).toBe(403);
  });
});

describe('Cash closing against PostgreSQL', () => {
  let t: TestApp;
  let admin: Session;
  let storeId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const { email } = await seedCompany(t.prisma, 'Cash');
    admin = await login(t.app, email);
    storeId = (await seedCatalog(admin)).store.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('includes expenses paid from the drawer in the cash difference and blocks unjustified consolidation', async () => {
    await ok(admin.post('/registrations/points', { lojaId: storeId, codigo: 'CX01', nome: 'Caixa 01' }));
    const cashMethod = await ok(admin.post('/registrations/payment-methods', {
      nome: 'Dinheiro', natureza: 'ESPECIE_FISICA', controlaSangriaGaveta: true, compoeTotalCaixa: true,
    }));
    const options = await ok(admin.get(`/cash-closing/options?lojaId=${storeId}`));
    const point = options.points.find((item: { codigo: string }) => item.codigo === 'CX01');
    const closing = await ok(admin.post('/cash-closing/closing', { lojaId: storeId, dataReferencia: '2026-11-28' }));
    const session = await ok(admin.post(`/cash-closing/sessions/${closing.id}`, { pontoCaixaId: point.id }));

    // Declared cash sales 1000; drawer: supply 100, sangria 300, expense 50 → closing cash should be 750.
    await ok(admin.post(`/cash-closing/sessions/${session.id}/declarations`, { meioEntradaId: cashMethod.id, valorTotal: '1000.00' }));
    await ok(admin.post(`/cash-closing/sessions/${session.id}/sangrias`, { valor: '300.00' }));
    const expense = await ok(admin.post(`/cash-closing/sessions/${session.id}/despesas`, { valor: '50.00', descricao: 'Material de limpeza' }));

    const balanced = await ok(admin.patch(`/cash-closing/sessions/${closing.id}/${session.id}`, {
      pontoCaixaId: point.id, suprimentoInicial: '100.00', fechamentoEmEspecie: '750.00',
    }));
    expect(balanced.diferencaCaixa).toBe('0');

    // Removing the expense creates a shortage that must be justified before consolidation.
    await ok(admin.del(`/cash-closing/sessions/${session.id}/despesas/${expense.id}`));
    const stored = await t.prisma.sessaoCaixa.findUniqueOrThrow({ where: { id: session.id } });
    expect(stored.diferencaCaixa.toFixed(2)).toBe('-50.00');
    const blocked = await admin.post(`/cash-closing/closings/${closing.id}/consolidate`);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('CASH_DIFFERENCE_UNJUSTIFIED');

    await ok(admin.patch(`/cash-closing/sessions/${closing.id}/${session.id}`, {
      pontoCaixaId: point.id, suprimentoInicial: '100.00', fechamentoEmEspecie: '750.00', justificativaDif: 'Quebra conferida com o operador',
    }));
    await ok(admin.post(`/cash-closing/closings/${closing.id}/consolidate`));
    expect((await admin.post(`/cash-closing/sessions/${session.id}/despesas`, { valor: '1.00', descricao: 'Bloqueado' })).status).toBe(403);
    const reopened = await ok(admin.post(`/cash-closing/closings/${closing.id}/reopen`, { justificativa: 'Correção de lançamento' }));
    expect(reopened.status).toBe('EM_CONFERENCIA');

    const matrix = await ok(admin.get(`/cash-closing/2026-11-28/matrix?lojaId=${storeId}`));
    expect(matrix.indicadoresPorSessao[session.id].totalDespesas).toBe('0.00');
    expect(matrix.indicadoresPorSessao[session.id].diferencaCaixa).toBe('-50.00');
  });
});
