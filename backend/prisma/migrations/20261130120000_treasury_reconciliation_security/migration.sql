-- Tesouraria (transferências), conciliação bancária OFX, despesas pagas no caixa e segurança de conta (MFA, troca de senha, bloqueio).

-- CreateEnum
CREATE TYPE "BankStatementLineStatus" AS ENUM ('PENDING', 'RECONCILED', 'IGNORED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AccountMovementType" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "AccountMovementType" ADD VALUE 'TRANSFER_IN';
ALTER TYPE "AccountMovementType" ADD VALUE 'TRANSFER_REVERSAL_OUT';
ALTER TYPE "AccountMovementType" ADD VALUE 'TRANSFER_REVERSAL_IN';
ALTER TYPE "AccountMovementType" ADD VALUE 'BANK_ADJUSTMENT';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMPTZ(6),
ADD COLUMN     "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaPendingSecret" TEXT,
ADD COLUMN     "mfaSecret" TEXT,
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordChangedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "AccountMovement" ADD COLUMN     "description" TEXT;

-- CreateTable
CREATE TABLE "DespesaCaixa" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sessaoCaixaId" UUID NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "descricao" TEXT NOT NULL,
    "documento" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DespesaCaixa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountTransfer" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fromAccountId" UUID NOT NULL,
    "toAccountId" UUID NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "transferDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMPTZ(6),
    "reversedById" UUID,
    "reversalReason" TEXT,

    CONSTRAINT "AccountTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" CHAR(64) NOT NULL,
    "bankId" TEXT,
    "bankAccount" TEXT,
    "periodStart" DATE,
    "periodEnd" DATE,
    "ledgerBalance" DECIMAL(15,2),
    "totalLines" INTEGER NOT NULL DEFAULT 0,
    "newLines" INTEGER NOT NULL DEFAULT 0,
    "importedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatementLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "statementId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "fitId" TEXT NOT NULL,
    "postedAt" DATE NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "transactionType" TEXT,
    "description" TEXT NOT NULL,
    "status" "BankStatementLineStatus" NOT NULL DEFAULT 'PENDING',
    "movementId" UUID,
    "reconciledById" UUID,
    "reconciledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DespesaCaixa_companyId_sessaoCaixaId_createdAt_idx" ON "DespesaCaixa"("companyId", "sessaoCaixaId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DespesaCaixa_companyId_id_key" ON "DespesaCaixa"("companyId", "id");

-- CreateIndex
CREATE INDEX "AccountTransfer_companyId_transferDate_idx" ON "AccountTransfer"("companyId", "transferDate");

-- CreateIndex
CREATE UNIQUE INDEX "AccountTransfer_companyId_idempotencyKey_key" ON "AccountTransfer"("companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "AccountTransfer_companyId_id_key" ON "AccountTransfer"("companyId", "id");

-- CreateIndex
CREATE INDEX "BankStatement_companyId_accountId_createdAt_idx" ON "BankStatement"("companyId", "accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatement_companyId_accountId_fileHash_key" ON "BankStatement"("companyId", "accountId", "fileHash");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatement_companyId_id_key" ON "BankStatement"("companyId", "id");

-- CreateIndex
CREATE INDEX "BankStatementLine_companyId_accountId_status_postedAt_idx" ON "BankStatementLine"("companyId", "accountId", "status", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_companyId_accountId_fitId_key" ON "BankStatementLine"("companyId", "accountId", "fitId");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_companyId_movementId_key" ON "BankStatementLine"("companyId", "movementId");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_companyId_id_key" ON "BankStatementLine"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AccountMovement_companyId_id_key" ON "AccountMovement"("companyId", "id");

-- AddForeignKey
ALTER TABLE "DespesaCaixa" ADD CONSTRAINT "DespesaCaixa_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DespesaCaixa" ADD CONSTRAINT "DespesaCaixa_companyId_sessaoCaixaId_fkey" FOREIGN KEY ("companyId", "sessaoCaixaId") REFERENCES "SessaoCaixa"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DespesaCaixa" ADD CONSTRAINT "DespesaCaixa_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_companyId_fromAccountId_fkey" FOREIGN KEY ("companyId", "fromAccountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_companyId_toAccountId_fkey" FOREIGN KEY ("companyId", "toAccountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_companyId_accountId_fkey" FOREIGN KEY ("companyId", "accountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_companyId_statementId_fkey" FOREIGN KEY ("companyId", "statementId") REFERENCES "BankStatement"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_companyId_accountId_fkey" FOREIGN KEY ("companyId", "accountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_companyId_movementId_fkey" FOREIGN KEY ("companyId", "movementId") REFERENCES "AccountMovement"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_reconciledById_fkey" FOREIGN KEY ("reconciledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridade adicional
ALTER TABLE "DespesaCaixa" ADD CONSTRAINT "DespesaCaixa_valor_positive" CHECK ("valor" > 0);
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "AccountTransfer" ADD CONSTRAINT "AccountTransfer_distinct_accounts" CHECK ("fromAccountId" <> "toAccountId");
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_reconciled_has_movement"
    CHECK (("status" = 'RECONCILED') = ("movementId" IS NOT NULL));

-- Catálogo de permissões
INSERT INTO "Permission" ("key", "description")
VALUES
    ('treasury:read', 'Consultar contas financeiras, extratos e transferências.'),
    ('treasury:manage', 'Registrar e estornar transferências entre contas financeiras.'),
    ('reconciliation:read', 'Consultar extratos importados e conciliações bancárias.'),
    ('reconciliation:manage', 'Importar extratos OFX e confirmar conciliações bancárias.'),
    ('reports:read', 'Consultar relatórios gerenciais e DRE.')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("roleId", "permissionKey")
SELECT role."id", permissions."permissionKey"
FROM "Role" AS role
JOIN (
    VALUES
        ('COMPANY_ADMIN', 'treasury:read'),
        ('COMPANY_ADMIN', 'treasury:manage'),
        ('COMPANY_ADMIN', 'reconciliation:read'),
        ('COMPANY_ADMIN', 'reconciliation:manage'),
        ('COMPANY_ADMIN', 'reports:read'),
        ('FINANCE_USER', 'treasury:read'),
        ('FINANCE_USER', 'treasury:manage'),
        ('FINANCE_USER', 'reconciliation:read'),
        ('FINANCE_USER', 'reconciliation:manage'),
        ('FINANCE_USER', 'reports:read'),
        ('AUDITOR', 'treasury:read'),
        ('AUDITOR', 'reconciliation:read'),
        ('AUDITOR', 'reports:read')
) AS permissions("roleKey", "permissionKey") ON role."key" = permissions."roleKey"
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;

-- Correção de divergências entre o schema Prisma e o banco (detectadas por prisma migrate diff contra PostgreSQL 16).
-- 1) Recebíveis legados sem categoria: classificar em categoria credora padrão antes de exigir NOT NULL.
INSERT INTO "PayableCategory" ("id", "companyId", "name", "nature", "active", "createdAt", "updatedAt")
SELECT gen_random_uuid(), title."companyId", 'Receitas não classificadas', 'CREDORA', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "ReceivableTitle" AS title
WHERE title."categoryId" IS NULL
GROUP BY title."companyId"
ON CONFLICT ("companyId", "name", "nature") DO NOTHING;

UPDATE "ReceivableTitle" AS title
SET "categoryId" = category."id"
FROM "PayableCategory" AS category
WHERE title."categoryId" IS NULL
  AND category."companyId" = title."companyId"
  AND category."name" = 'Receitas não classificadas'
  AND category."nature" = 'CREDORA';

ALTER TABLE "ReceivableTitle" ALTER COLUMN "categoryId" SET NOT NULL;

-- 2) Chaves estrangeiras de empresa ausentes.
ALTER TABLE "DestinacaoTesouraria" ADD CONSTRAINT "DestinacaoTesouraria_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HistoricoFechamento" ADD CONSTRAINT "HistoricoFechamento_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3) Nomes truncados pelo limite de 63 caracteres do PostgreSQL alinhados aos nomes esperados pelo Prisma.
ALTER TABLE "ItemDeclaracaoReceitaSessao" RENAME CONSTRAINT "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSessaoId" TO "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSes_fkey";
ALTER INDEX "DeclaracaoReceitaSessao_companyId_sessaoCaixaId_meioEntradaId_k" RENAME TO "DeclaracaoReceitaSessao_companyId_sessaoCaixaId_meioEntrada_key";
ALTER INDEX "DestinacaoTesouraria_companyId_fechamentoDiarioId_dataTransfere" RENAME TO "DestinacaoTesouraria_companyId_fechamentoDiarioId_dataTrans_idx";
ALTER INDEX "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSessaoId" RENAME TO "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSess_idx";
ALTER INDEX "SessaoCaixa_companyId_fechamentoDiarioId_pontoCaixaId_identific" RENAME TO "SessaoCaixa_companyId_fechamentoDiarioId_pontoCaixaId_ident_key";
