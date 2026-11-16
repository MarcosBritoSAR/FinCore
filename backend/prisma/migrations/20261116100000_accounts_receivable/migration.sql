CREATE TYPE "ReceivableTitleStatus" AS ENUM ('OPEN', 'PARTIALLY_SETTLED', 'SETTLED', 'RENEGOTIATED', 'CANCELED');
CREATE TYPE "ReceivableTitleType" AS ENUM ('EFFECTIVE', 'FORECAST');

ALTER TYPE "AccountMovementType" ADD VALUE 'RECEIVABLE_SETTLEMENT';
ALTER TYPE "AccountMovementType" ADD VALUE 'RECEIVABLE_REVERSAL';

CREATE TABLE "ReceivableCustomer" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "holdingName" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReceivableCustomer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceivableTitle" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "documentNumber" TEXT NOT NULL,
    "activeDocumentKey" TEXT,
    "description" TEXT NOT NULL,
    "type" "ReceivableTitleType" NOT NULL DEFAULT 'EFFECTIVE',
    "status" "ReceivableTitleStatus" NOT NULL DEFAULT 'OPEN',
    "issuedAt" DATE NOT NULL,
    "competenceAt" DATE NOT NULL,
    "dueAt" DATE NOT NULL,
    "nominalAmount" DECIMAL(15,2) NOT NULL,
    "customerId" UUID NOT NULL,
    "storeName" TEXT,
    "agentName" TEXT,
    "categoryName" TEXT NOT NULL,
    "costCenterName" TEXT,
    "documentSpeciesName" TEXT,
    "documentOriginName" TEXT,
    "ourNumber" TEXT,
    "notes" TEXT,
    "lastSettlementAt" DATE,
    "replacesTitleId" UUID,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ReceivableTitle_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceivableSettlement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "titleId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "paymentDate" DATE NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "remainingAfter" DECIMAL(15,2) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReceivableSettlement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReceivableReversal" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReceivableReversal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReceivableCustomer_companyId_code_key" ON "ReceivableCustomer"("companyId", "code");
CREATE UNIQUE INDEX "ReceivableCustomer_companyId_id_key" ON "ReceivableCustomer"("companyId", "id");
CREATE INDEX "ReceivableCustomer_companyId_name_idx" ON "ReceivableCustomer"("companyId", "name");
CREATE INDEX "ReceivableCustomer_companyId_holdingName_idx" ON "ReceivableCustomer"("companyId", "holdingName");

CREATE UNIQUE INDEX "ReceivableTitle_companyId_activeDocumentKey_key" ON "ReceivableTitle"("companyId", "activeDocumentKey");
CREATE UNIQUE INDEX "ReceivableTitle_companyId_id_key" ON "ReceivableTitle"("companyId", "id");
CREATE UNIQUE INDEX "ReceivableTitle_companyId_replacesTitleId_key" ON "ReceivableTitle"("companyId", "replacesTitleId");
CREATE INDEX "ReceivableTitle_companyId_status_dueAt_idx" ON "ReceivableTitle"("companyId", "status", "dueAt");
CREATE INDEX "ReceivableTitle_companyId_issuedAt_idx" ON "ReceivableTitle"("companyId", "issuedAt");
CREATE INDEX "ReceivableTitle_companyId_customerId_idx" ON "ReceivableTitle"("companyId", "customerId");
CREATE INDEX "ReceivableTitle_companyId_agentName_idx" ON "ReceivableTitle"("companyId", "agentName");
CREATE INDEX "ReceivableTitle_companyId_storeName_idx" ON "ReceivableTitle"("companyId", "storeName");
CREATE INDEX "ReceivableTitle_companyId_categoryName_idx" ON "ReceivableTitle"("companyId", "categoryName");
CREATE INDEX "ReceivableTitle_companyId_costCenterName_idx" ON "ReceivableTitle"("companyId", "costCenterName");
CREATE INDEX "ReceivableTitle_companyId_lastSettlementAt_idx" ON "ReceivableTitle"("companyId", "lastSettlementAt");

CREATE UNIQUE INDEX "ReceivableSettlement_companyId_idempotencyKey_key" ON "ReceivableSettlement"("companyId", "idempotencyKey");
CREATE UNIQUE INDEX "ReceivableSettlement_companyId_id_key" ON "ReceivableSettlement"("companyId", "id");
CREATE INDEX "ReceivableSettlement_companyId_titleId_paymentDate_idx" ON "ReceivableSettlement"("companyId", "titleId", "paymentDate");
CREATE INDEX "ReceivableSettlement_companyId_accountId_paymentDate_idx" ON "ReceivableSettlement"("companyId", "accountId", "paymentDate");

CREATE UNIQUE INDEX "ReceivableReversal_companyId_idempotencyKey_key" ON "ReceivableReversal"("companyId", "idempotencyKey");
CREATE UNIQUE INDEX "ReceivableReversal_companyId_settlementId_key" ON "ReceivableReversal"("companyId", "settlementId");
CREATE INDEX "ReceivableReversal_companyId_createdAt_idx" ON "ReceivableReversal"("companyId", "createdAt");

ALTER TABLE "ReceivableCustomer" ADD CONSTRAINT "ReceivableCustomer_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle" ADD CONSTRAINT "ReceivableTitle_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle" ADD CONSTRAINT "ReceivableTitle_companyId_customerId_fkey"
    FOREIGN KEY ("companyId", "customerId") REFERENCES "ReceivableCustomer"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle" ADD CONSTRAINT "ReceivableTitle_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle" ADD CONSTRAINT "ReceivableTitle_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle" ADD CONSTRAINT "ReceivableTitle_companyId_replacesTitleId_fkey"
    FOREIGN KEY ("companyId", "replacesTitleId") REFERENCES "ReceivableTitle"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReceivableSettlement" ADD CONSTRAINT "ReceivableSettlement_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableSettlement" ADD CONSTRAINT "ReceivableSettlement_companyId_titleId_fkey"
    FOREIGN KEY ("companyId", "titleId") REFERENCES "ReceivableTitle"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableSettlement" ADD CONSTRAINT "ReceivableSettlement_companyId_accountId_fkey"
    FOREIGN KEY ("companyId", "accountId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableSettlement" ADD CONSTRAINT "ReceivableSettlement_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReceivableReversal" ADD CONSTRAINT "ReceivableReversal_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableReversal" ADD CONSTRAINT "ReceivableReversal_companyId_settlementId_fkey"
    FOREIGN KEY ("companyId", "settlementId") REFERENCES "ReceivableSettlement"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableReversal" ADD CONSTRAINT "ReceivableReversal_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Permission" ("key", "description")
VALUES
    ('receivables:read', 'Consultar títulos e recebimentos de contas a receber.'),
    ('receivables:manage', 'Cadastrar e processar títulos de contas a receber.')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("roleId", "permissionKey")
SELECT role."id", permissions."permissionKey"
FROM "Role" AS role
JOIN (
    VALUES
        ('COMPANY_ADMIN', 'receivables:read'),
        ('COMPANY_ADMIN', 'receivables:manage'),
        ('FINANCE_USER', 'receivables:read'),
        ('FINANCE_USER', 'receivables:manage'),
        ('AUDITOR', 'receivables:read')
) AS permissions("roleKey", "permissionKey") ON role."key" = permissions."roleKey"
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
