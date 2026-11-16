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
];

const roles = [
  {
    key: 'COMPANY_ADMIN',
    name: 'Administrador da empresa',
    description: 'Administra os usuários e configurações da empresa vinculada.',
    permissions: ['company:read', 'members:manage', 'audit:read', 'payables:read', 'payables:manage', 'receivables:read', 'receivables:manage'],
  },
  {
    key: 'FINANCE_USER',
    name: 'Usuário financeiro',
    description: 'Acesso operacional aos módulos da empresa vinculada.',
    permissions: ['company:read', 'payables:read', 'payables:manage', 'receivables:read', 'receivables:manage'],
  },
  {
    key: 'AUDITOR',
    name: 'Auditor',
    description: 'Acesso de leitura às informações autorizadas da empresa vinculada.',
    permissions: ['company:read', 'audit:read', 'payables:read', 'receivables:read'],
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
