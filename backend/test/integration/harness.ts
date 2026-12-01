import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';

import { AppModule } from '../../src/app.module';
import { configureHttpApp } from '../../src/common/http-app';
import { ensureAuthorizationCatalog } from '../../src/modules/auth/authorization';
import { PrismaService } from '../../src/prisma/prisma.service';

export const PASSWORD = 'integration-password-2026';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  configureHttpApp(app, ['http://localhost:5173']);
  await app.init();
  const prisma = app.get(PrismaService);
  return { app, prisma, close: () => app.close() };
}

/** Creates a company with an administrator directly in the database (mirrors scripts/create-admin.ts). */
export async function seedCompany(prisma: PrismaService, label: string) {
  const suffix = randomUUID().slice(0, 8);
  const passwordHash = await hash(PASSWORD, 4);
  return prisma.$transaction(async (tx) => {
    const { companyAdminRoleId } = await ensureAuthorizationCatalog(tx);
    const company = await tx.company.create({ data: { name: `${label} ${suffix}`, slug: `${label.toLowerCase()}-${suffix}` } });
    const user = await tx.user.create({
      data: { email: `admin-${suffix}@example.test`, name: `Admin ${label}`, passwordHash },
    });
    await tx.membership.create({ data: { companyId: company.id, userId: user.id, roleId: companyAdminRoleId } });
    return { company, user, email: user.email };
  });
}

export interface Session {
  agent: request.Agent;
  csrf: string;
  get(path: string): request.Test;
  post(path: string, body?: unknown): request.Test;
  patch(path: string, body?: unknown): request.Test;
  del(path: string): request.Test;
}

export async function login(app: INestApplication, email: string, password = PASSWORD, extra: Record<string, unknown> = {}): Promise<Session> {
  const agent = request.agent(app.getHttpServer());
  const response = await agent.post('/api/auth/login').send({ email, password, ...extra });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return wrap(agent, response.body.data.csrfToken as string);
}

export function wrap(agent: request.Agent, csrf: string): Session {
  return {
    agent,
    csrf,
    get: (path) => agent.get(`/api${path}`),
    post: (path, body) => agent.post(`/api${path}`).set('x-csrf-token', csrf).send(body as object),
    patch: (path, body) => agent.patch(`/api${path}`).set('x-csrf-token', csrf).send(body as object),
    del: (path) => agent.delete(`/api${path}`).set('x-csrf-token', csrf),
  };
}

export async function ok<T = any>(test: request.Test, status = [200, 201]): Promise<T> {
  const response = await test;
  expect(status, `${response.status} ${JSON.stringify(response.body)}`).toContain(response.status);
  return response.body.data as T;
}

/** Minimal catalog: holding, store, supplier, expense/revenue categories and a bank account. */
export async function seedCatalog(session: Session, openingBalance = '10000.00') {
  const holding = await ok(session.post('/registrations/holdings', { cnpjRoot: '12345678', legalName: 'Grupo Teste SA' }));
  const store = await ok(session.post('/registrations/stores', { name: 'Loja Centro', holdingId: holding.id }));
  await ok(session.post('/registrations/suppliers', { name: 'Fornecedor Alfa' }));
  await ok(session.post('/registrations/categories', { name: 'Aluguel', nature: 'DEVEDORA' }));
  await ok(session.post('/registrations/categories', { name: 'Vendas de serviços', nature: 'CREDORA' }));
  const account = await ok(session.post('/registrations/accounts', { name: 'Banco Principal', openingDate: '2026-01-01', openingBalance }));
  return { holding, store, account };
}

export function payableInput(overrides: Record<string, unknown> = {}) {
  return {
    documentNumber: `NF-${randomUUID().slice(0, 6)}`,
    description: 'Aluguel da loja',
    issuedAt: '2026-11-01',
    competenceAt: '2026-11-01',
    dueAt: '2026-11-10',
    nominalAmount: '1000.00',
    supplierName: 'Fornecedor Alfa',
    storeName: 'Loja Centro',
    categoryName: 'Aluguel',
    ...overrides,
  };
}

export function receivableInput(overrides: Record<string, unknown> = {}) {
  return {
    documentNumber: `REC-${randomUUID().slice(0, 6)}`,
    description: 'Serviço prestado',
    issuedAt: '2026-11-01',
    competenceAt: '2026-11-01',
    dueAt: '2026-11-15',
    nominalAmount: '2500.00',
    customerCode: 'C001',
    customerName: 'Cliente Beta',
    customerPersonType: 'LEGAL_ENTITY',
    storeName: 'Loja Centro',
    categoryName: 'Vendas de serviços',
    ...overrides,
  };
}

export async function accountBalance(session: Session, accountId: string): Promise<string> {
  const data = await ok(session.get('/treasury/accounts'));
  return data.accounts.find((account: { id: string }) => account.id === accountId).balance;
}
