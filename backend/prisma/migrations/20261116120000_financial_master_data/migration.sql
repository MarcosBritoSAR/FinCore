CREATE TYPE "FinancialCategoryNature" AS ENUM ('CREDORA', 'DEVEDORA');
CREATE TYPE "PersonType" AS ENUM ('INDIVIDUAL', 'LEGAL_ENTITY');

CREATE TABLE "Holding" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "cnpjRoot" CHAR(8) NOT NULL,
    "legalName" VARCHAR(160) NOT NULL,
    "taxRegime" VARCHAR(40) NOT NULL DEFAULT 'LUCRO REAL',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "Holding_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Holding_cnpjRoot_format_check" CHECK ("cnpjRoot" ~ '^[0-9]{8}$')
);

CREATE TABLE "Agent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "personType" "PersonType",
    "taxDocument" VARCHAR(14),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PayableStore" ADD COLUMN "holdingId" UUID;
ALTER TABLE "PayableCategory"
    ADD COLUMN "parentId" UUID,
    ADD COLUMN "nature" "FinancialCategoryNature" NOT NULL DEFAULT 'DEVEDORA',
    ADD COLUMN "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PayableTitle" ADD COLUMN "agentId" UUID;
ALTER TABLE "ReceivableCustomer"
    ADD COLUMN "personType" "PersonType",
    ADD COLUMN "taxDocument" VARCHAR(14),
    ADD COLUMN "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ReceivableTitle"
    ADD COLUMN "storeId" UUID,
    ADD COLUMN "agentId" UUID,
    ADD COLUMN "categoryId" UUID,
    ADD COLUMN "documentSpeciesId" UUID;

DROP INDEX "PayableCategory_companyId_name_key";
CREATE UNIQUE INDEX "PayableCategory_companyId_name_nature_key"
    ON "PayableCategory"("companyId", "name", "nature");
CREATE INDEX "PayableCategory_companyId_parentId_idx"
    ON "PayableCategory"("companyId", "parentId");
CREATE INDEX "PayableTitle_companyId_agentId_idx"
    ON "PayableTitle"("companyId", "agentId");
CREATE INDEX "PayableTitle_companyId_categoryId_idx"
    ON "PayableTitle"("companyId", "categoryId");
CREATE INDEX "PayableStore_companyId_holdingId_idx"
    ON "PayableStore"("companyId", "holdingId");
CREATE INDEX "ReceivableTitle_companyId_storeId_idx"
    ON "ReceivableTitle"("companyId", "storeId");
CREATE INDEX "ReceivableTitle_companyId_agentId_idx"
    ON "ReceivableTitle"("companyId", "agentId");
CREATE INDEX "ReceivableTitle_companyId_categoryId_idx"
    ON "ReceivableTitle"("companyId", "categoryId");
CREATE INDEX "ReceivableTitle_companyId_documentSpeciesId_idx"
    ON "ReceivableTitle"("companyId", "documentSpeciesId");

CREATE UNIQUE INDEX "Holding_companyId_id_key" ON "Holding"("companyId", "id");
CREATE INDEX "Holding_companyId_active_idx" ON "Holding"("companyId", "active");
CREATE UNIQUE INDEX "Agent_companyId_name_key" ON "Agent"("companyId", "name");
CREATE UNIQUE INDEX "Agent_companyId_id_key" ON "Agent"("companyId", "id");
CREATE INDEX "Agent_companyId_active_idx" ON "Agent"("companyId", "active");

INSERT INTO "PayableCategory"
    ("id", "companyId", "name", "nature", "active", "createdAt", "updatedAt")
SELECT gen_random_uuid(), company."id", seed."name", seed."nature", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Company" AS company
CROSS JOIN (VALUES
    ('Venda de mercadoria', 'CREDORA'::"FinancialCategoryNature"),
    ('Ajuste de saldo', 'CREDORA'::"FinancialCategoryNature"),
    ('Descontos obtidos', 'CREDORA'::"FinancialCategoryNature"),
    ('Pagamento de fornecedor', 'DEVEDORA'::"FinancialCategoryNature"),
    ('Energia elétrica', 'DEVEDORA'::"FinancialCategoryNature"),
    ('Folha de pagamento', 'DEVEDORA'::"FinancialCategoryNature"),
    ('Pró-labore', 'DEVEDORA'::"FinancialCategoryNature")
) AS seed("name", "nature")
ON CONFLICT ("companyId", "name", "nature") DO NOTHING;

INSERT INTO "PayableDocumentSpecies" ("id", "companyId", "name", "active", "createdAt")
SELECT gen_random_uuid(), company."id", seed."name", true, CURRENT_TIMESTAMP
FROM "Company" AS company
CROSS JOIN (VALUES
    ('Boleto'),
    ('À vista'),
    ('Antecipado'),
    ('Cartão de Crédito'),
    ('Promissória')
) AS seed("name")
ON CONFLICT ("companyId", "name") DO NOTHING;

INSERT INTO "PayableStore" ("id", "companyId", "holdingId", "name", "active", "createdAt")
SELECT gen_random_uuid(), title."companyId", NULL, btrim(title."storeName"), true, CURRENT_TIMESTAMP
FROM "ReceivableTitle" AS title
WHERE title."storeName" IS NOT NULL AND btrim(title."storeName") <> ''
GROUP BY title."companyId", btrim(title."storeName")
ON CONFLICT ("companyId", "name") DO NOTHING;

INSERT INTO "Agent" ("id", "companyId", "name")
SELECT gen_random_uuid(), title."companyId", btrim(title."agentName")
FROM "ReceivableTitle" AS title
WHERE title."agentName" IS NOT NULL AND btrim(title."agentName") <> ''
GROUP BY title."companyId", btrim(title."agentName")
ON CONFLICT ("companyId", "name") DO NOTHING;

INSERT INTO "PayableCategory"
    ("id", "companyId", "name", "nature", "active", "createdAt", "updatedAt")
SELECT gen_random_uuid(), title."companyId", btrim(title."categoryName"),
       'CREDORA', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "ReceivableTitle" AS title
WHERE btrim(title."categoryName") <> ''
GROUP BY title."companyId", btrim(title."categoryName")
ON CONFLICT ("companyId", "name", "nature") DO NOTHING;

INSERT INTO "PayableDocumentSpecies" ("id", "companyId", "name", "active", "createdAt")
SELECT gen_random_uuid(), title."companyId", btrim(title."documentSpeciesName"), true, CURRENT_TIMESTAMP
FROM "ReceivableTitle" AS title
WHERE title."documentSpeciesName" IS NOT NULL AND btrim(title."documentSpeciesName") <> ''
GROUP BY title."companyId", btrim(title."documentSpeciesName")
ON CONFLICT ("companyId", "name") DO NOTHING;

UPDATE "ReceivableTitle" AS title
SET "storeId" = store."id"
FROM "PayableStore" AS store
WHERE store."companyId" = title."companyId"
  AND store."name" = btrim(title."storeName")
  AND title."storeName" IS NOT NULL;

UPDATE "ReceivableTitle" AS title
SET "agentId" = agent."id"
FROM "Agent" AS agent
WHERE agent."companyId" = title."companyId"
  AND agent."name" = btrim(title."agentName")
  AND title."agentName" IS NOT NULL;

UPDATE "ReceivableTitle" AS title
SET "categoryId" = category."id"
FROM "PayableCategory" AS category
WHERE category."companyId" = title."companyId"
  AND category."name" = btrim(title."categoryName")
  AND category."nature" = 'CREDORA';

UPDATE "ReceivableTitle" AS title
SET "documentSpeciesId" = species."id"
FROM "PayableDocumentSpecies" AS species
WHERE species."companyId" = title."companyId"
  AND species."name" = btrim(title."documentSpeciesName")
  AND title."documentSpeciesName" IS NOT NULL;

ALTER TABLE "Holding"
    ADD CONSTRAINT "Holding_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayableStore"
    ADD CONSTRAINT "PayableStore_companyId_holdingId_fkey"
    FOREIGN KEY ("companyId", "holdingId") REFERENCES "Holding"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayableCategory"
    ADD CONSTRAINT "PayableCategory_companyId_parentId_fkey"
    FOREIGN KEY ("companyId", "parentId") REFERENCES "PayableCategory"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Agent"
    ADD CONSTRAINT "Agent_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayableTitle"
    ADD CONSTRAINT "PayableTitle_companyId_agentId_fkey"
    FOREIGN KEY ("companyId", "agentId") REFERENCES "Agent"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReceivableTitle"
    ADD CONSTRAINT "ReceivableTitle_companyId_storeId_fkey"
    FOREIGN KEY ("companyId", "storeId") REFERENCES "PayableStore"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ReceivableTitle_companyId_agentId_fkey"
    FOREIGN KEY ("companyId", "agentId") REFERENCES "Agent"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ReceivableTitle_companyId_categoryId_fkey"
    FOREIGN KEY ("companyId", "categoryId") REFERENCES "PayableCategory"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "ReceivableTitle_companyId_documentSpeciesId_fkey"
    FOREIGN KEY ("companyId", "documentSpeciesId") REFERENCES "PayableDocumentSpecies"("companyId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReceivableTitle"
    DROP COLUMN "storeName",
    DROP COLUMN "agentName",
    DROP COLUMN "categoryName",
    DROP COLUMN "documentSpeciesName";

CREATE FUNCTION enforce_financial_master_data_rules() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    category_nature "FinancialCategoryNature";
BEGIN
    IF TG_TABLE_NAME = 'PayableStore' THEN
        IF NEW."holdingId" IS NULL THEN
            RAISE EXCEPTION 'A Loja deve estar vinculada a uma Holding.'
                USING ERRCODE = '23514', CONSTRAINT = 'PayableStore_holding_required';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'Agent' OR TG_TABLE_NAME = 'ReceivableCustomer' THEN
        IF NEW."personType" IS NULL THEN
            RAISE EXCEPTION 'Informe o tipo de pessoa do cadastro.'
                USING ERRCODE = '23514', CONSTRAINT = 'financial_master_person_type_required';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."storeId" IS NULL THEN
        RAISE EXCEPTION 'O título financeiro deve estar vinculado a uma Loja.'
            USING ERRCODE = '23514', CONSTRAINT = 'financial_title_store_required';
    END IF;

    SELECT category."nature" INTO category_nature
    FROM "PayableCategory" AS category
    WHERE category."companyId" = NEW."companyId"
      AND category."id" = NEW."categoryId";

    IF TG_TABLE_NAME = 'PayableTitle'
       AND category_nature IS DISTINCT FROM 'DEVEDORA'::"FinancialCategoryNature" THEN
        RAISE EXCEPTION 'Contas a pagar devem usar uma categoria de natureza devedora.'
            USING ERRCODE = '23514', CONSTRAINT = 'PayableTitle_category_nature_check';
    ELSIF TG_TABLE_NAME = 'ReceivableTitle'
       AND category_nature IS DISTINCT FROM 'CREDORA'::"FinancialCategoryNature" THEN
        RAISE EXCEPTION 'Contas a receber devem usar uma categoria de natureza credora.'
            USING ERRCODE = '23514', CONSTRAINT = 'ReceivableTitle_category_nature_check';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "PayableStore_holding_required_on_insert"
    BEFORE INSERT ON "PayableStore"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "PayableStore_holding_required_on_update"
    BEFORE UPDATE OF "holdingId" ON "PayableStore"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();

CREATE TRIGGER "Agent_person_type_required_on_insert"
    BEFORE INSERT ON "Agent"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "Agent_person_type_required_on_update"
    BEFORE UPDATE OF "personType" ON "Agent"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "Customer_person_type_required_on_insert"
    BEFORE INSERT ON "ReceivableCustomer"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "Customer_person_type_required_on_update"
    BEFORE UPDATE OF "personType" ON "ReceivableCustomer"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();

CREATE TRIGGER "PayableTitle_store_category_check_on_insert"
    BEFORE INSERT ON "PayableTitle"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "PayableTitle_store_category_check_on_update"
    BEFORE UPDATE OF "storeId", "categoryId" ON "PayableTitle"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "ReceivableTitle_store_category_check_on_insert"
    BEFORE INSERT ON "ReceivableTitle"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
CREATE TRIGGER "ReceivableTitle_store_category_check_on_update"
    BEFORE UPDATE OF "storeId", "categoryId" ON "ReceivableTitle"
    FOR EACH ROW EXECUTE FUNCTION enforce_financial_master_data_rules();
