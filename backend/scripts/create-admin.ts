import { hash } from 'bcryptjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import prompts from 'prompts';
import { z } from 'zod';

import { ensureAuthorizationCatalog } from '../src/modules/auth/authorization';
import { PrismaService } from '../src/prisma/prisma.service';

const adminInputSchema = z.object({
  email: z.string().email().max(254),
  password: z
    .string()
    .min(12, 'A senha precisa ter pelo menos 12 caracteres.')
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'A senha excede o limite seguro.'),
  companyName: z.string().trim().min(2).max(120),
  adminName: z.string().trim().min(2).max(120),
});

const predefinedCategories = [
  { name: 'Venda de mercadoria', nature: 'CREDORA' },
  { name: 'Ajuste de saldo', nature: 'CREDORA' },
  { name: 'Descontos obtidos', nature: 'CREDORA' },
  { name: 'Pagamento de fornecedor', nature: 'DEVEDORA' },
  { name: 'Energia elétrica', nature: 'DEVEDORA' },
  { name: 'Folha de pagamento', nature: 'DEVEDORA' },
  { name: 'Pró-labore', nature: 'DEVEDORA' },
] as const;

const predefinedDocumentSpecies = [
  'Boleto',
  'À vista',
  'Antecipado',
  'Cartão de Crédito',
  'Promissória',
] as const;

// Same defaults the cash-closing migration seeds for pre-existing companies.
const predefinedPaymentMethods = [
  { nome: 'Dinheiro', natureza: 'ESPECIE_FISICA', controlaSangriaGaveta: true, compoeTotalCaixa: true, permiteMultiplosLotes: true, obrigatorioNoFechamento: true },
  { nome: 'PIX', natureza: 'TRANSFERENCIA_INSTANT', controlaSangriaGaveta: false, compoeTotalCaixa: true, permiteMultiplosLotes: true, obrigatorioNoFechamento: true },
  { nome: 'Débito', natureza: 'CARTAO_DEBITO', controlaSangriaGaveta: false, compoeTotalCaixa: true, permiteMultiplosLotes: true, obrigatorioNoFechamento: false },
  { nome: 'Crédito', natureza: 'CARTAO_CREDITO', controlaSangriaGaveta: false, compoeTotalCaixa: true, permiteMultiplosLotes: true, obrigatorioNoFechamento: false },
  { nome: 'Crediário', natureza: 'CARTEIRA_PRAZO', controlaSangriaGaveta: false, compoeTotalCaixa: false, permiteMultiplosLotes: false, obrigatorioNoFechamento: false },
  { nome: 'Vale Alimentação', natureza: 'VOUCHER_BENEFICIO', controlaSangriaGaveta: false, compoeTotalCaixa: true, permiteMultiplosLotes: true, obrigatorioNoFechamento: false },
] as const;

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function main(): Promise<void> {
  const rootEnvironmentFile = resolve(process.cwd(), '../.env');
  if (!process.env.DATABASE_URL && existsSync(rootEnvironmentFile)) {
    process.loadEnvFile(rootEnvironmentFile);
  }

  // Non-interactive provisioning (CI, first deploy): FINCORE_ADMIN_EMAIL, FINCORE_ADMIN_PASSWORD, FINCORE_ADMIN_COMPANY.
  // Remove the password variable from the environment right after use.
  prompts.override({
    ...(process.env.FINCORE_ADMIN_EMAIL ? { email: process.env.FINCORE_ADMIN_EMAIL } : {}),
    ...(process.env.FINCORE_ADMIN_PASSWORD ? { password: process.env.FINCORE_ADMIN_PASSWORD } : {}),
    ...(process.env.FINCORE_ADMIN_COMPANY ? { companyName: process.env.FINCORE_ADMIN_COMPANY } : {}),
    ...(process.env.FINCORE_ADMIN_NAME ? { adminName: process.env.FINCORE_ADMIN_NAME } : {}),
  });

  const answers = await prompts(
    [
      {
        type: 'text',
        name: 'adminName',
        message: 'Nome completo do administrador',
        validate: (value: string) =>
          adminInputSchema.shape.adminName.safeParse(value).success || 'Informe um nome válido.',
      },
      {
        type: 'text',
        name: 'email',
        message: 'E-mail do administrador inicial',
        validate: (value: string) => z.string().email().safeParse(value).success || 'Informe um e-mail válido.',
      },
      {
        type: 'password',
        name: 'password',
        message: 'Senha inicial (mínimo 12 caracteres)',
        validate: (value: string) =>
          adminInputSchema.shape.password.safeParse(value).success ||
          'Use pelo menos 12 caracteres (máximo de 72 bytes UTF-8).',
      },
      {
        type: 'text',
        name: 'companyName',
        message: 'Nome da primeira empresa',
        validate: (value: string) =>
          adminInputSchema.shape.companyName.safeParse(value).success || 'Informe um nome válido.',
      },
    ],
    { onCancel: () => { throw new Error('Criação do administrador cancelada.'); } },
  );
  const input = adminInputSchema.parse(answers);
  const email = input.email.trim().toLowerCase();
  const prisma = new PrismaService();

  try {
    await prisma.$connect();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new Error('Já existe um usuário com esse e-mail; nenhum dado foi alterado.');
    }

    const passwordHash = await hash(input.password, 12);
    const slug = slugify(input.companyName);

    await prisma.$transaction(async (transaction) => {
      const { companyAdminRoleId } = await ensureAuthorizationCatalog(transaction);
      const company = await transaction.company.create({
        data: { name: input.companyName, slug },
      });
      for (const category of predefinedCategories) {
        await transaction.financialCategory.upsert({
          where: {
            companyId_name_nature: {
              companyId: company.id,
              name: category.name,
              nature: category.nature,
            },
          },
          update: {},
          create: {
            companyId: company.id,
            name: category.name,
            nature: category.nature,
          },
        });
      }
      for (const name of predefinedDocumentSpecies) {
        await transaction.documentSpecies.upsert({
          where: { companyId_name: { companyId: company.id, name } },
          update: {},
          create: { companyId: company.id, name },
        });
      }
      await transaction.meioEntrada.createMany({
        data: predefinedPaymentMethods.map((method, index) => ({ ...method, companyId: company.id, ordemExibicao: index })),
      });
      const user = await transaction.user.create({
        data: {
          email,
          name: input.adminName,
          passwordHash,
          passwordChangedAt: new Date(),
        },
      });

      await transaction.membership.create({
        data: {
          companyId: company.id,
          userId: user.id,
          roleId: companyAdminRoleId,
        },
      });

      await transaction.auditLog.create({
        data: {
          companyId: company.id,
          actorId: user.id,
          action: 'ADMIN_BOOTSTRAP',
          entity: 'User',
          entityId: user.id,
          metadata: { email },
        },
      });
    });

    console.log(`Administrador inicial criado para ${input.companyName}.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      context: 'AdminBootstrap',
      message: error instanceof Error ? error.message : 'Falha ao criar o administrador inicial.',
    }),
  );
  process.exitCode = 1;
});
