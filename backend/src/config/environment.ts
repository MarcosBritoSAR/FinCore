import { z } from 'zod';

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_URL: z
    .string()
    .url()
    .refine((value) => value.startsWith('postgresql://') || value.startsWith('postgres://'), {
      message: 'DATABASE_URL precisa usar PostgreSQL.',
    }),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET deve ter pelo menos 32 caracteres.'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .refine(
      (origins) => origins.every((origin) => z.string().url().safeParse(origin).success),
      'CORS_ORIGINS deve conter uma lista de URLs válidas separadas por vírgula.',
    ),
  REDIS_URL: z.string().url().optional(),
  /** Number of reverse proxies in front of the API (0 = direct). Needed for correct client IPs and rate limits. */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  APP_TIMEZONE: z
    .string()
    .default('America/Sao_Paulo')
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, 'APP_TIMEZONE deve ser um fuso IANA válido, por exemplo America/Sao_Paulo.'),
});

export type AppEnvironment = z.infer<typeof environmentSchema>;

const PLACEHOLDER_SECRETS = ['replace-this', 'change-this', 'changeme', 'secret'];

export function validateEnvironment(config: Record<string, unknown>): AppEnvironment {
  const environment = environmentSchema.parse(config);
  if (environment.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (PLACEHOLDER_SECRETS.some((placeholder) => environment.SESSION_SECRET.toLowerCase().includes(placeholder))) {
      problems.push('SESSION_SECRET ainda contém um valor de exemplo; gere um segredo aleatório exclusivo.');
    }
    if (environment.CORS_ORIGINS.some((origin) => !origin.startsWith('https://'))) {
      problems.push('CORS_ORIGINS deve conter apenas origens HTTPS em produção.');
    }
    if (problems.length) throw new Error(`Configuração de produção inválida: ${problems.join(' ')}`);
  }
  return environment;
}
