-- CreateEnum
CREATE TYPE "PayableTitleStatus" AS ENUM ('OPEN', 'PARTIALLY_SETTLED', 'SETTLED', 'RENEGOTIATED', 'CANCELED', 'EXCLUDED', 'NEGOTIATION_CANCELED');

-- CreateEnum
CREATE TYPE "PayableTitleType" AS ENUM ('EFFECTIVE', 'FORECAST');

-- CreateEnum
CREATE TYPE "AccountMovementType" AS ENUM ('OPENING_BALANCE', 'PAYABLE_SETTLEMENT', 'PAYABLE_REVERSAL');

-- CreateTable
CREATE TABLE "PayableSupplier" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableSupplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableStore" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableCategory" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableDocumentSpecies" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableDocumentSpecies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableOrigin" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableOrigin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialAccount" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "openingDate" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "FinancialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableTitle" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentNumber" TEXT NOT NULL,
    "activeDocumentKey" TEXT,
    "description" TEXT NOT NULL,
    "type" "PayableTitleType" NOT NULL DEFAULT 'EFFECTIVE',
    "status" "PayableTitleStatus" NOT NULL DEFAULT 'OPEN',
    "issuedAt" DATE NOT NULL,
    "competenceAt" DATE NOT NULL,
    "dueAt" DATE NOT NULL,
    "nominalAmount" DECIMAL(15,2) NOT NULL,
    "nfAccessKey" TEXT,
    "supplierId" UUID NOT NULL,
    "storeId" UUID,
    "categoryId" UUID NOT NULL,
    "documentSpeciesId" UUID,
    "originId" UUID,
    "lastSettlementAt" DATE,
    "replacesTitleId" UUID,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PayableTitle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableSettlement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "titleId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "paymentDate" DATE NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "additions" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "fine" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "interest" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "remainingAfter" DECIMAL(15,2) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableReversal" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableReversal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountMovement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "type" "AccountMovementType" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "movementDate" DATE NOT NULL,
    "sourceId" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayableSupplier_companyId_active_idx" ON "PayableSupplier"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayableSupplier_companyId_name_key" ON "PayableSupplier"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayableSupplier_companyId_id_key" ON "PayableSupplier"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableStore_companyId_active_idx" ON "PayableStore"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayableStore_companyId_name_key" ON "PayableStore"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayableStore_companyId_id_key" ON "PayableStore"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableCategory_companyId_active_idx" ON "PayableCategory"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayableCategory_companyId_name_key" ON "PayableCategory"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayableCategory_companyId_id_key" ON "PayableCategory"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableDocumentSpecies_companyId_active_idx" ON "PayableDocumentSpecies"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayableDocumentSpecies_companyId_name_key" ON "PayableDocumentSpecies"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayableDocumentSpecies_companyId_id_key" ON "PayableDocumentSpecies"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableOrigin_companyId_active_idx" ON "PayableOrigin"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayableOrigin_companyId_name_key" ON "PayableOrigin"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayableOrigin_companyId_id_key" ON "PayableOrigin"("companyId", "id");

-- CreateIndex
CREATE INDEX "FinancialAccount_companyId_active_idx" ON "FinancialAccount"("companyId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialAccount_companyId_name_key" ON "FinancialAccount"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialAccount_companyId_id_key" ON "FinancialAccount"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_status_dueAt_idx" ON "PayableTitle"("companyId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_issuedAt_idx" ON "PayableTitle"("companyId", "issuedAt");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_competenceAt_idx" ON "PayableTitle"("companyId", "competenceAt");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_lastSettlementAt_idx" ON "PayableTitle"("companyId", "lastSettlementAt");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_supplierId_idx" ON "PayableTitle"("companyId", "supplierId");

-- CreateIndex
CREATE INDEX "PayableTitle_companyId_storeId_idx" ON "PayableTitle"("companyId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayableTitle_companyId_activeDocumentKey_key" ON "PayableTitle"("companyId", "activeDocumentKey");

-- CreateIndex
CREATE UNIQUE INDEX "PayableTitle_companyId_id_key" ON "PayableTitle"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PayableTitle_companyId_replacesTitleId_key" ON "PayableTitle"("companyId", "replacesTitleId");

-- CreateIndex
CREATE INDEX "PayableSettlement_companyId_titleId_paymentDate_idx" ON "PayableSettlement"("companyId", "titleId", "paymentDate");

-- CreateIndex
CREATE INDEX "PayableSettlement_companyId_accountId_paymentDate_idx" ON "PayableSettlement"("companyId", "accountId", "paymentDate");

-- CreateIndex
CREATE UNIQUE INDEX "PayableSettlement_companyId_idempotencyKey_key" ON "PayableSettlement"("companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PayableSettlement_companyId_id_key" ON "PayableSettlement"("companyId", "id");

-- CreateIndex
CREATE INDEX "PayableReversal_companyId_createdAt_idx" ON "PayableReversal"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PayableReversal_companyId_idempotencyKey_key" ON "PayableReversal"("companyId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PayableReversal_companyId_settlementId_key" ON "PayableReversal"("companyId", "settlementId");

-- CreateIndex
CREATE INDEX "AccountMovement_companyId_accountId_movementDate_idx" ON "AccountMovement"("companyId", "accountId", "movementDate");

-- CreateIndex
CREATE UNIQUE INDEX "AccountMovement_companyId_type_sourceId_key" ON "AccountMovement"("companyId", "type", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountMovement_companyId_idempotencyKey_key" ON "AccountMovement"("companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "PayableSupplier" ADD CONSTRAINT "PayableSupplier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableStore" ADD CONSTRAINT "PayableStore_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableCategory" ADD CONSTRAINT "PayableCategory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableDocumentSpecies" ADD CONSTRAINT "PayableDocumentSpecies_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableOrigin" ADD CONSTRAINT "PayableOrigin_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_supplierId_fkey" FOREIGN KEY ("companyId", "supplierId") REFERENCES "PayableSupplier"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_storeId_fkey" FOREIGN KEY ("companyId", "storeId") REFERENCES "PayableStore"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_categoryId_fkey" FOREIGN KEY ("companyId", "categoryId") REFERENCES "PayableCategory"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_documentSpeciesId_fkey" FOREIGN KEY ("companyId", "documentSpeciesId") REFERENCES "PayableDocumentSpecies"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_originId_fkey" FOREIGN KEY ("companyId", "originId") REFERENCES "PayableOrigin"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableTitle" ADD CONSTRAINT "PayableTitle_companyId_replacesTitleId_fkey" FOREIGN KEY ("companyId", "replacesTitleId") REFERENCES "PayableTitle"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableSettlement" ADD CONSTRAINT "PayableSettlement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableSettlement" ADD CONSTRAINT "PayableSettlement_companyId_titleId_fkey" FOREIGN KEY ("companyId", "titleId") REFERENCES "PayableTitle"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableSettlement" ADD CONSTRAINT "PayableSettlement_companyId_accountId_fkey" FOREIGN KEY ("companyId", "accountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableSettlement" ADD CONSTRAINT "PayableSettlement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableReversal" ADD CONSTRAINT "PayableReversal_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableReversal" ADD CONSTRAINT "PayableReversal_companyId_settlementId_fkey" FOREIGN KEY ("companyId", "settlementId") REFERENCES "PayableSettlement"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableReversal" ADD CONSTRAINT "PayableReversal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountMovement" ADD CONSTRAINT "AccountMovement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountMovement" ADD CONSTRAINT "AccountMovement_companyId_accountId_fkey" FOREIGN KEY ("companyId", "accountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountMovement" ADD CONSTRAINT "AccountMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed payables permissions for installations that already have roles.
INSERT INTO "Permission" ("key", "description")
VALUES
    ('payables:read', 'Consultar títulos e liquidações de contas a pagar.'),
    ('payables:manage', 'Cadastrar e processar títulos de contas a pagar.')
ON CONFLICT ("key") DO UPDATE
SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("roleId", "permissionKey")
SELECT role."id", permissions."permissionKey"
FROM "Role" AS role
JOIN (
    VALUES
        ('COMPANY_ADMIN', 'payables:read'),
        ('COMPANY_ADMIN', 'payables:manage'),
        ('FINANCE_USER', 'payables:read'),
        ('FINANCE_USER', 'payables:manage'),
        ('AUDITOR', 'payables:read')
) AS permissions("roleKey", "permissionKey")
    ON role."key" = permissions."roleKey"
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
