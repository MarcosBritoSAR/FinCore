CREATE TYPE "NaturezaReceita" AS ENUM (
    'ESPECIE_FISICA',
    'TRANSFERENCIA_INSTANT',
    'CARTAO_DEBITO',
    'CARTAO_CREDITO',
    'VOUCHER_BENEFICIO',
    'CARTEIRA_PRAZO',
    'CUSTOMIZADO'
);

CREATE TYPE "StatusFechamentoDia" AS ENUM (
    'ABERTO',
    'EM_CONFERENCIA',
    'CONSOLIDADO_FINANCEIRO'
);

CREATE TABLE "PontoCaixa" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "lojaId" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "ordemExibicao" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "PontoCaixa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeioEntrada" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "lojaId" UUID,
    "nome" TEXT NOT NULL,
    "natureza" "NaturezaReceita" NOT NULL,
    "controlaSangriaGaveta" BOOLEAN NOT NULL DEFAULT false,
    "compoeTotalCaixa" BOOLEAN NOT NULL DEFAULT true,
    "permiteMultiplosLotes" BOOLEAN NOT NULL DEFAULT true,
    "obrigatorioNoFechamento" BOOLEAN NOT NULL DEFAULT false,
    "ordemExibicao" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "contaFinanceiraDestinoId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "MeioEntrada_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FechamentoDiario" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "lojaId" UUID NOT NULL,
    "dataReferencia" DATE NOT NULL,
    "status" "StatusFechamentoDia" NOT NULL DEFAULT 'ABERTO',
    "observacaoGeral" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "FechamentoDiario_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SessaoCaixa" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fechamentoDiarioId" UUID NOT NULL,
    "pontoCaixaId" UUID NOT NULL,
    "operadorId" UUID,
    "identificadorTurno" TEXT NOT NULL DEFAULT 'UNICO',
    "semMovimento" BOOLEAN NOT NULL DEFAULT false,
    "suprimentoInicial" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "totalSangrias" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "fechamentoEmEspecie" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "diferencaCaixa" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "justificativaDif" TEXT,
    "valorEsperadoPdv" DECIMAL(12,2),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "SessaoCaixa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RegistroSangria" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sessaoCaixaId" UUID NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "dataHora" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "observacao" TEXT,
    CONSTRAINT "RegistroSangria_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeclaracaoReceitaSessao" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sessaoCaixaId" UUID NOT NULL,
    "meioEntradaId" UUID NOT NULL,
    "valorTotal" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "valorEsperadoPdv" DECIMAL(12,2),
    CONSTRAINT "DeclaracaoReceitaSessao_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ItemDeclaracaoReceitaSessao" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "declaracaoReceitaSessaoId" UUID NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "identificadorOrigem" TEXT,
    CONSTRAINT "ItemDeclaracaoReceitaSessao_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeclaracaoReceitaAvulsa" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fechamentoDiarioId" UUID NOT NULL,
    "meioEntradaId" UUID NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "descricao" TEXT,
    CONSTRAINT "DeclaracaoReceitaAvulsa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DestinacaoTesouraria" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fechamentoDiarioId" UUID NOT NULL,
    "contaDestino" TEXT NOT NULL,
    "valor" DECIMAL(12,2) NOT NULL,
    "observacaoDeposito" TEXT,
    "dataTransferencia" DATE NOT NULL,
    CONSTRAINT "DestinacaoTesouraria_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HistoricoFechamento" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "fechamentoDiarioId" UUID NOT NULL,
    "entidade" TEXT NOT NULL,
    "campoAlterado" TEXT NOT NULL,
    "valorAnterior" TEXT,
    "valorNovo" TEXT,
    "usuarioId" UUID NOT NULL,
    "justificativa" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoricoFechamento_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PontoCaixa_companyId_lojaId_codigo_key" ON "PontoCaixa"("companyId", "lojaId", "codigo");
CREATE UNIQUE INDEX "PontoCaixa_companyId_lojaId_nome_key" ON "PontoCaixa"("companyId", "lojaId", "nome");
CREATE UNIQUE INDEX "PontoCaixa_companyId_id_key" ON "PontoCaixa"("companyId", "id");
CREATE INDEX "PontoCaixa_companyId_lojaId_ativo_ordemExibicao_idx" ON "PontoCaixa"("companyId", "lojaId", "ativo", "ordemExibicao");

CREATE UNIQUE INDEX "MeioEntrada_companyId_lojaId_nome_key" ON "MeioEntrada"("companyId", "lojaId", "nome");
CREATE UNIQUE INDEX "MeioEntrada_companyId_id_key" ON "MeioEntrada"("companyId", "id");
CREATE INDEX "MeioEntrada_companyId_lojaId_ativo_ordemExibicao_idx" ON "MeioEntrada"("companyId", "lojaId", "ativo", "ordemExibicao");

CREATE UNIQUE INDEX "FechamentoDiario_companyId_lojaId_dataReferencia_key" ON "FechamentoDiario"("companyId", "lojaId", "dataReferencia");
CREATE UNIQUE INDEX "FechamentoDiario_companyId_id_key" ON "FechamentoDiario"("companyId", "id");
CREATE INDEX "FechamentoDiario_companyId_lojaId_status_dataReferencia_idx" ON "FechamentoDiario"("companyId", "lojaId", "status", "dataReferencia");

CREATE UNIQUE INDEX "SessaoCaixa_companyId_fechamentoDiarioId_pontoCaixaId_identificadorTurno_key"
    ON "SessaoCaixa"("companyId", "fechamentoDiarioId", "pontoCaixaId", "identificadorTurno");
CREATE UNIQUE INDEX "SessaoCaixa_companyId_id_key" ON "SessaoCaixa"("companyId", "id");
CREATE INDEX "SessaoCaixa_companyId_operadorId_idx" ON "SessaoCaixa"("companyId", "operadorId");

CREATE UNIQUE INDEX "RegistroSangria_companyId_id_key" ON "RegistroSangria"("companyId", "id");
CREATE INDEX "RegistroSangria_companyId_sessaoCaixaId_dataHora_idx" ON "RegistroSangria"("companyId", "sessaoCaixaId", "dataHora");

CREATE UNIQUE INDEX "DeclaracaoReceitaSessao_companyId_sessaoCaixaId_meioEntradaId_key"
    ON "DeclaracaoReceitaSessao"("companyId", "sessaoCaixaId", "meioEntradaId");
CREATE UNIQUE INDEX "DeclaracaoReceitaSessao_companyId_id_key" ON "DeclaracaoReceitaSessao"("companyId", "id");
CREATE INDEX "DeclaracaoReceitaSessao_companyId_meioEntradaId_idx" ON "DeclaracaoReceitaSessao"("companyId", "meioEntradaId");

CREATE UNIQUE INDEX "ItemDeclaracaoReceitaSessao_companyId_id_key" ON "ItemDeclaracaoReceitaSessao"("companyId", "id");
CREATE INDEX "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSessaoId_idx" ON "ItemDeclaracaoReceitaSessao"("companyId", "declaracaoReceitaSessaoId");

CREATE UNIQUE INDEX "DeclaracaoReceitaAvulsa_companyId_id_key" ON "DeclaracaoReceitaAvulsa"("companyId", "id");
CREATE INDEX "DeclaracaoReceitaAvulsa_companyId_fechamentoDiarioId_idx" ON "DeclaracaoReceitaAvulsa"("companyId", "fechamentoDiarioId");
CREATE INDEX "DeclaracaoReceitaAvulsa_companyId_meioEntradaId_idx" ON "DeclaracaoReceitaAvulsa"("companyId", "meioEntradaId");

CREATE UNIQUE INDEX "DestinacaoTesouraria_companyId_id_key" ON "DestinacaoTesouraria"("companyId", "id");
CREATE INDEX "DestinacaoTesouraria_companyId_fechamentoDiarioId_dataTransferencia_idx" ON "DestinacaoTesouraria"("companyId", "fechamentoDiarioId", "dataTransferencia");

CREATE UNIQUE INDEX "HistoricoFechamento_companyId_id_key" ON "HistoricoFechamento"("companyId", "id");
CREATE INDEX "HistoricoFechamento_companyId_fechamentoDiarioId_createdAt_idx" ON "HistoricoFechamento"("companyId", "fechamentoDiarioId", "createdAt");

ALTER TABLE "PontoCaixa"
    ADD CONSTRAINT "PontoCaixa_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "PontoCaixa_companyId_lojaId_fkey" FOREIGN KEY ("companyId", "lojaId") REFERENCES "PayableStore"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MeioEntrada"
    ADD CONSTRAINT "MeioEntrada_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "MeioEntrada_companyId_lojaId_fkey" FOREIGN KEY ("companyId", "lojaId") REFERENCES "PayableStore"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "MeioEntrada_companyId_contaFinanceiraDestinoId_fkey" FOREIGN KEY ("companyId", "contaFinanceiraDestinoId") REFERENCES "FinancialAccount"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FechamentoDiario"
    ADD CONSTRAINT "FechamentoDiario_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "FechamentoDiario_companyId_lojaId_fkey" FOREIGN KEY ("companyId", "lojaId") REFERENCES "PayableStore"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SessaoCaixa"
    ADD CONSTRAINT "SessaoCaixa_companyId_fechamentoDiarioId_fkey" FOREIGN KEY ("companyId", "fechamentoDiarioId") REFERENCES "FechamentoDiario"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "SessaoCaixa_companyId_pontoCaixaId_fkey" FOREIGN KEY ("companyId", "pontoCaixaId") REFERENCES "PontoCaixa"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "SessaoCaixa_operadorId_fkey" FOREIGN KEY ("operadorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RegistroSangria"
    ADD CONSTRAINT "RegistroSangria_companyId_sessaoCaixaId_fkey" FOREIGN KEY ("companyId", "sessaoCaixaId") REFERENCES "SessaoCaixa"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeclaracaoReceitaSessao"
    ADD CONSTRAINT "DeclaracaoReceitaSessao_companyId_sessaoCaixaId_fkey" FOREIGN KEY ("companyId", "sessaoCaixaId") REFERENCES "SessaoCaixa"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "DeclaracaoReceitaSessao_companyId_meioEntradaId_fkey" FOREIGN KEY ("companyId", "meioEntradaId") REFERENCES "MeioEntrada"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ItemDeclaracaoReceitaSessao"
    ADD CONSTRAINT "ItemDeclaracaoReceitaSessao_companyId_declaracaoReceitaSessaoId_fkey" FOREIGN KEY ("companyId", "declaracaoReceitaSessaoId") REFERENCES "DeclaracaoReceitaSessao"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeclaracaoReceitaAvulsa"
    ADD CONSTRAINT "DeclaracaoReceitaAvulsa_companyId_fechamentoDiarioId_fkey" FOREIGN KEY ("companyId", "fechamentoDiarioId") REFERENCES "FechamentoDiario"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "DeclaracaoReceitaAvulsa_companyId_meioEntradaId_fkey" FOREIGN KEY ("companyId", "meioEntradaId") REFERENCES "MeioEntrada"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DestinacaoTesouraria"
    ADD CONSTRAINT "DestinacaoTesouraria_companyId_fechamentoDiarioId_fkey" FOREIGN KEY ("companyId", "fechamentoDiarioId") REFERENCES "FechamentoDiario"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HistoricoFechamento"
    ADD CONSTRAINT "HistoricoFechamento_companyId_fechamentoDiarioId_fkey" FOREIGN KEY ("companyId", "fechamentoDiarioId") REFERENCES "FechamentoDiario"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "HistoricoFechamento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "MeioEntrada"
    ("id", "companyId", "lojaId", "nome", "natureza", "controlaSangriaGaveta",
     "compoeTotalCaixa", "permiteMultiplosLotes", "obrigatorioNoFechamento",
     "ordemExibicao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), company."id", NULL, seed."nome", seed."natureza"::"NaturezaReceita",
       seed."controlaSangriaGaveta", seed."compoeTotalCaixa", seed."permiteMultiplosLotes",
       seed."obrigatorioNoFechamento", seed."ordemExibicao", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Company" AS company
CROSS JOIN (VALUES
    ('Dinheiro', 'ESPECIE_FISICA', true, true, true, true, 0),
    ('PIX', 'TRANSFERENCIA_INSTANT', false, true, true, true, 1),
    ('Débito', 'CARTAO_DEBITO', false, true, true, false, 2),
    ('Crédito', 'CARTAO_CREDITO', false, true, true, false, 3),
    ('Crediário', 'CARTEIRA_PRAZO', false, false, false, false, 4),
    ('Vale Alimentação', 'VOUCHER_BENEFICIO', false, true, true, false, 5)
) AS seed("nome", "natureza", "controlaSangriaGaveta", "compoeTotalCaixa",
          "permiteMultiplosLotes", "obrigatorioNoFechamento", "ordemExibicao")
ON CONFLICT ("companyId", "lojaId", "nome") DO NOTHING;

INSERT INTO "Permission" ("key", "description")
VALUES
    ('cash_closing:read', 'Consultar fechamentos e sessões de caixa.'),
    ('cash_closing:manage', 'Gerenciar fechamentos, caixas e declarações operacionais.'),
    ('cash_closing:reopen', 'Reabrir fechamentos consolidados com justificativa.'),
    ('revenue_declaration:read', 'Consultar declarações e conciliações de receitas.'),
    ('revenue_declaration:manage', 'Gerenciar modalidades, receitas avulsas e tesouraria.')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("roleId", "permissionKey")
SELECT role."id", permissions."permissionKey"
FROM "Role" AS role
JOIN (
    VALUES
        ('COMPANY_ADMIN', 'cash_closing:read'),
        ('COMPANY_ADMIN', 'cash_closing:manage'),
        ('COMPANY_ADMIN', 'cash_closing:reopen'),
        ('COMPANY_ADMIN', 'revenue_declaration:read'),
        ('COMPANY_ADMIN', 'revenue_declaration:manage'),
        ('FINANCE_USER', 'cash_closing:read'),
        ('FINANCE_USER', 'cash_closing:manage'),
        ('FINANCE_USER', 'revenue_declaration:read'),
        ('FINANCE_USER', 'revenue_declaration:manage'),
        ('AUDITOR', 'cash_closing:read'),
        ('AUDITOR', 'revenue_declaration:read')
) AS permissions("roleKey", "permissionKey") ON role."key" = permissions."roleKey"
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
