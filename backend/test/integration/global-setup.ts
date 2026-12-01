import { execSync } from 'node:child_process';
import { Client } from 'pg';

import { resolveTestDatabaseUrl } from './database-url';

/** Creates the test database if needed, wipes it and applies every migration from an empty schema. */
export default async function setup(): Promise<void> {
  const databaseUrl = resolveTestDatabaseUrl();
  const target = new URL(databaseUrl);
  const databaseName = decodeURIComponent(target.pathname.replace(/^\//, ''));

  const admin = new URL(databaseUrl);
  admin.pathname = '/postgres';
  admin.search = '';
  const adminClient = new Client({ connectionString: admin.toString() });
  await adminClient.connect();
  const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (!exists.rowCount) {
    await adminClient.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`);
  }
  await adminClient.end();

  const client = new Client({ connectionString: databaseUrl.split('?')[0] });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
  await client.end();

  execSync('npx prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
