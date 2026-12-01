import type { Prisma } from '@prisma/client';

type AuthorizationDb = Pick<Prisma.TransactionClient, 'permission' | 'role' | 'rolePermission'>;

const permissions = [
  { key: 'company:read', description: 'Visualizar os dados básicos da empresa atual.' },
  { key: 'members:manage', description: 'Gerenciar usuários da empresa atual.' },
  { key: 'audit:read', description: 'Consultar a auditoria da empresa atual.' },
  { key: 'payables:read', description: 'Consultar títulos e liquidações de contas a pagar.' },
  { key: 'payables:manage', description: 'Cadastrar e processar títulos de contas a pagar.' },
  { key: 'receivables:read', description: 'Consultar títulos e recebimentos de contas a receber.' },
  { key: 'receivables:manage', description: 'Cadastrar e processar títulos de contas a receber.' },
  { key: 'cash_closing:read', description: 'Consultar fechamentos e sessões de caixa.' },
  { key: 'cash_closing:manage', description: 'Gerenciar fechamentos, caixas e declarações operacionais.' },
  { key: 'cash_closing:reopen', description: 'Reabrir fechamentos consolidados com justificativa.' },
  { key: 'revenue_declaration:read', description: 'Consultar declarações e conciliações de receitas.' },
  { key: 'revenue_declaration:manage', description: 'Gerenciar modalidades, receitas avulsas e tesouraria.' },
  { key: 'treasury:read', description: 'Consultar contas financeiras, extratos e transferências.' },
  { key: 'treasury:manage', description: 'Registrar e estornar transferências entre contas financeiras.' },
  { key: 'reconciliation:read', description: 'Consultar extratos importados e conciliações bancárias.' },
  { key: 'reconciliation:manage', description: 'Importar extratos OFX e confirmar conciliações bancárias.' },
  { key: 'reports:read', description: 'Consultar relatórios gerenciais e DRE.' },
];

const roles = [
  {
    key: 'COMPANY_ADMIN',
    name: 'Administrador da empresa',
    description: 'Administra os usuários e configurações da empresa vinculada.',
    permissions: ['company:read', 'members:manage', 'audit:read', 'payables:read', 'payables:manage', 'receivables:read', 'receivables:manage', 'cash_closing:read', 'cash_closing:manage', 'cash_closing:reopen', 'revenue_declaration:read', 'revenue_declaration:manage', 'treasury:read', 'treasury:manage', 'reconciliation:read', 'reconciliation:manage', 'reports:read'],
  },
  {
    key: 'FINANCE_USER',
    name: 'Usuário financeiro',
    description: 'Acesso operacional aos módulos da empresa vinculada.',
    permissions: ['company:read', 'payables:read', 'payables:manage', 'receivables:read', 'receivables:manage', 'cash_closing:read', 'cash_closing:manage', 'revenue_declaration:read', 'revenue_declaration:manage', 'treasury:read', 'treasury:manage', 'reconciliation:read', 'reconciliation:manage', 'reports:read'],
  },
  {
    key: 'AUDITOR',
    name: 'Auditor',
    description: 'Acesso de leitura às informações autorizadas da empresa vinculada.',
    permissions: ['company:read', 'audit:read', 'payables:read', 'receivables:read', 'cash_closing:read', 'revenue_declaration:read', 'treasury:read', 'reconciliation:read', 'reports:read'],
  },
];

export async function ensureAuthorizationCatalog(
  db: AuthorizationDb,
): Promise<{ companyAdminRoleId: string }> {
  for (const permission of permissions) {
    await db.permission.upsert({
      where: { key: permission.key },
      create: permission,
      update: { description: permission.description },
    });
  }

  let companyAdminRoleId = '';

  for (const roleDefinition of roles) {
    const role = await db.role.upsert({
      where: { key: roleDefinition.key },
      create: {
        key: roleDefinition.key,
        name: roleDefinition.name,
        description: roleDefinition.description,
      },
      update: {
        name: roleDefinition.name,
        description: roleDefinition.description,
      },
    });

    await db.rolePermission.createMany({
      data: roleDefinition.permissions.map((permissionKey) => ({
        roleId: role.id,
        permissionKey,
      })),
      skipDuplicates: true,
    });

    if (role.key === 'COMPANY_ADMIN') {
      companyAdminRoleId = role.id;
    }
  }

  return { companyAdminRoleId };
}

export const ROLE_KEYS = roles.map((role) => role.key);
