import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function readEnvFile(): Record<string, string> {
  for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../.env')]) {
    try {
      const values: Record<string, string> = {};
      for (const line of readFileSync(candidate, 'utf8').split(/\r?\n/)) {
        const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
        if (match?.[1]) values[match[1]] = (match[2] ?? '').replace(/^["']|["']$/g, '');
      }
      return values;
    } catch {
      // try next candidate
    }
  }
  return {};
}

/** Resolves the dedicated test database URL and refuses anything not ending in "_test". */
export function resolveTestDatabaseUrl(): string {
  const fileEnv = readEnvFile();
  const explicit = process.env.TEST_DATABASE_URL ?? fileEnv.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL ?? fileEnv.DATABASE_URL;
  if (!base) {
    throw new Error('Defina TEST_DATABASE_URL (ou DATABASE_URL) para executar os testes de integração.');
  }
  const url = new URL(base);
  if (!explicit) {
    url.pathname = `${url.pathname.replace(/\/$/, '')}_test`;
  }
  const databaseName = url.pathname.replace(/^\//, '');
  if (!databaseName.endsWith('_test')) {
    throw new Error(`Recusando executar testes destrutivos no banco "${databaseName}": o nome precisa terminar com "_test".`);
  }
  return url.toString();
}
