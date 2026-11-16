import { Test } from '@nestjs/testing';
import { hash } from 'bcryptjs';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureHttpApp } from '../src/common/http-app';
import { PrismaService } from '../src/prisma/prisma.service';

const companyId = 'c6cf8c9a-22a3-4f94-b3df-7efdb39808d1';
const foreignCompanyId = '5ad88efa-bb78-43bb-91e7-5e71dbfe7ef2';
const password = 'correct horse battery staple';

describe('FinCore API foundation (e2e)', () => {
  let app: INestApplication;
  let databaseAvailable = true;
  let storedSession: Record<string, unknown> | null = null;
  let adminPasswordHash: string;

  const company = { id: companyId, name: 'Empresa de Teste', active: true };
  const adminUser = {
    id: 'ad02c88e-2642-4c8d-b64b-a36f1097edb8',
    email: 'admin@example.com',
    name: 'Administradora',
    active: true,
    passwordHash: '',
    memberships: [
      {
        companyId,
        company: { id: companyId, name: company.name },
        role: {
          permissions: [{ permission: { key: 'company:read' } }],
        },
      },
    ],
  };
  const readOnlyUser = {
    ...adminUser,
    id: '1c6a9ec6-f2ec-4897-a066-bb32a20a7322',
    email: 'readonly@example.com',
    name: 'Leitura',
    memberships: [
      {
        ...adminUser.memberships[0],
        role: { permissions: [] },
      },
    ],
  };

  const db = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email: string } }) => {
        if (where.email === adminUser.email) {
          return { ...adminUser, passwordHash: adminPasswordHash };
        }

        if (where.email === readOnlyUser.email) {
          return { ...readOnlyUser, passwordHash: adminPasswordHash };
        }

        return null;
      }),
    },
    session: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            userId: string;
            companyId: string;
            tokenHash: string;
            expiresAt: Date;
            userAgent?: string;
            ipAddress?: string;
          };
        }) => {
          const user = data.userId === adminUser.id ? adminUser : readOnlyUser;
          storedSession = {
            id: 'session-id',
            ...data,
            revokedAt: null,
            company,
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              active: true,
              memberships: user.memberships,
            },
          };
          return { id: 'session-id' };
        },
      ),
      findFirst: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        if (!storedSession || storedSession.tokenHash !== where.tokenHash || storedSession.revokedAt) {
          return null;
        }

        return storedSession;
      }),
      updateMany: vi.fn(async () => {
        if (storedSession) {
          storedSession.revokedAt = new Date();
        }

        return { count: 1 };
      }),
    },
    company: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === companyId ? { id: company.id, name: company.name } : null,
      ),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
    },
    $queryRaw: vi.fn(async () => {
      if (!databaseAvailable) {
        throw new Error('Database is unavailable.');
      }

      return [{ '?column?': 1 }];
    }),
  };

  const prismaMock = {
    ...db,
    $transaction: vi.fn(
      async <T>(callback: (transaction: typeof db) => Promise<T>): Promise<T> =>
        callback(db),
    ),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/fincore_test';
    process.env.SESSION_SECRET = 'test-session-secret-with-more-than-thirty-two-characters';
    process.env.CORS_ORIGINS = 'http://localhost:5173';
    adminPasswordHash = await hash(password, 4);

    const testingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = testingModule.createNestApplication();
    configureHttpApp(app, ['http://localhost:5173']);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('reports healthy only while PostgreSQL can be queried', async () => {
    await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data).toMatchObject({ status: 'ok', database: 'ok' });
      });

    databaseAvailable = false;
    await request(app.getHttpServer())
      .get('/api/health')
      .expect(500)
      .expect(({ body }) => {
        expect(body.error.code).toBe('INTERNAL_ERROR');
      });
    databaseAvailable = true;
  });

  it('rejects malformed login data with a structured validation error', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'invalid', password: 'short' })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe('VALIDATION_ERROR');
        expect(body.error.details.length).toBeGreaterThan(0);
      });
  });

  it('authenticates with a hashed password and issues an httpOnly session cookie', async () => {
    const agent = request.agent(app.getHttpServer());

    const login = await agent
      .post('/api/auth/login')
      .send({ email: adminUser.email, password })
      .expect(200);
    expect(login.body.data.user.email).toBe(adminUser.email);
    expect(login.body.data.company.id).toBe(companyId);
    expect(login.body.data.csrfToken).toBeTypeOf('string');
    const cookieHeader = login.headers['set-cookie']?.[0];
    if (!cookieHeader) {
      throw new Error('The login response did not include a session cookie.');
    }

    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');
    const token = cookieHeader.match(/fincore_session=([^;]+)/)?.[1];
    if (!token) {
      throw new Error('The login cookie did not contain a session token.');
    }

    expect(storedSession?.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(storedSession?.tokenHash).not.toBe(token);

    await agent
      .get('/api/auth/me')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.company.id).toBe(companyId);
      });
  });

  it('prevents a session from selecting a company outside its membership', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ email: adminUser.email, password }).expect(200);

    await agent
      .get('/api/companies/current')
      .set('X-Company-Id', foreignCompanyId)
      .expect(403)
      .expect(({ body }) => {
        expect(body.error.code).toBe('COMPANY_ACCESS_DENIED');
      });

    await agent
      .get('/api/companies/current')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.id).toBe(companyId);
      });
  });

  it('enforces role permissions on the server and requires CSRF protection for writes', async () => {
    const readOnlyAgent = request.agent(app.getHttpServer());
    await readOnlyAgent
      .post('/api/auth/login')
      .send({ email: readOnlyUser.email, password })
      .expect(200);
    await readOnlyAgent.get('/api/companies/current').expect(403);

    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/auth/login')
      .send({ email: adminUser.email, password })
      .expect(200);
    const csrfToken = login.body.data.csrfToken as string;

    await agent.post('/api/auth/logout').expect(403);
    await agent.post('/api/auth/logout').set('X-CSRF-Token', csrfToken).expect(200);
    await agent.get('/api/auth/me').expect(401);
  });

});
