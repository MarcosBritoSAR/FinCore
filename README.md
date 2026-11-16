# FinCore ERP

Aplicação web multiempresa com frontend React/Vite, API NestJS e persistência PostgreSQL. O acesso exige autenticação individual.

> **Estado atual:** autenticação, autorização por empresa, **Visão Geral**, **Fluxo de Caixa**, **Contas a Pagar** e **Contas a Receber** estão conectados ao backend e ao PostgreSQL. Conciliação Bancária e Relatórios gerais preservados do protótipo ainda são demonstrativos. O relatório de Contas a Receber pode ser impresso ou salvo em PDF a partir da consulta filtrada.

## Requisitos

- Node.js 24 LTS (ou 22.12+).
- npm 10+.
- Docker Desktop com Docker Compose v2 para subir PostgreSQL e Redis localmente.

## Ambiente local (PowerShell)

Na raiz do projeto:

```powershell
Copy-Item .env.example .env
$secret = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$databasePassword = node -p "require('node:crypto').randomBytes(24).toString('hex')"
$settings = Get-Content .env -Raw
$settings = $settings.Replace('replace-this-with-at-least-32-random-characters', $secret)
$settings = $settings.Replace('change-this-local-password', $databasePassword)
Set-Content .env -Value $settings -NoNewline

npm install
npm run db:generate
docker compose up --build
```

O Compose mantém os dados em volumes nomeados, gera o Prisma Client e executa `prisma migrate deploy` antes de iniciar a API. Os serviços publicados no host ficam limitados a `127.0.0.1`. Aguarde o backend concluir a migração; o frontend ficará em <http://localhost:5173> e a API em <http://localhost:3000>.

Para criar o primeiro usuário e a empresa inicial, em outro PowerShell na raiz:

```powershell
npm run admin:create
```

O comando solicita e oculta a senha no terminal, exige pelo menos 12 caracteres, armazena somente um hash bcrypt e cria empresa, vínculo de administrador, catálogo inicial de permissões e evento de auditoria em uma transação. Não há usuário ou senha padrão embutidos no código.

Para encerrar os serviços sem apagar o banco:

```powershell
docker compose down
```

### Desenvolvimento sem Compose

Com PostgreSQL e Redis já disponíveis, instale dependências e gere o cliente Prisma. Configure `DATABASE_URL`, `SESSION_SECRET` e `CORS_ORIGINS` no `.env`, aplique as migrações e inicie os dois processos:

```powershell
npm install
npm run db:generate
npm run db:migrate
npm run dev
```

`npm run db:migrate` é para desenvolvimento e pode criar uma nova migração. No Compose e em produção, use `npm run db:deploy`, que aplica somente migrações versionadas.

## Comandos

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | API e frontend em desenvolvimento |
| `npm run build` | Build de produção de frontend e backend |
| `npm run typecheck` | Typecheck estrito dos dois workspaces e testes |
| `npm test` | Testes unitários do frontend e backend |
| `npm run test:e2e` | Testes HTTP/Supertest com Prisma substituído por repositório de teste |
| `npm run db:generate` | Gera o cliente Prisma |
| `npm run db:migrate` | Cria/aplica migrações em desenvolvimento |
| `npm run db:deploy` | Aplica migrações versionadas |
| `npm run admin:create` | Cria o primeiro administrador por prompt seguro |

## Estrutura

```text
frontend/
  src/auth/                 # Tela de login e proteção da aplicação
  src/components/ui/        # Base de componentes Shadcn/UI
  src/lib/                  # Cliente HTTP e utilitários
  src/payables/             # Contas a pagar conectada à API
  src/overview/             # Visão Geral e fluxo de caixa conectados à API
  src/prototype/            # Outras telas preservadas do protótipo, marcadas como demonstração
backend/
  src/common/               # Guards, validação, logs, erros e respostas
  src/config/               # Validação de configuração por Zod
  src/modules/auth/         # Login, sessão e catálogo de autorização
  src/modules/companies/    # Contexto da empresa autenticada
  src/modules/health/       # Saúde da API e dependência PostgreSQL
  src/modules/overview/     # Agregações multiempresa para visão geral e fluxo de caixa
  src/modules/payables/     # Títulos, liquidações, estornos e contas financeiras
  src/modules/receivables/ # Títulos a receber, recebimentos, estornos e filtros
  src/prisma/               # Cliente Prisma
  prisma/                   # Schema e migrações PostgreSQL
docker-compose.yml          # PostgreSQL 16, Redis 7 e apps locais
```

## Modelo inicial do banco

- `Company`: empresas/tenants.
- `User`: identidade individual e hash de senha.
- `Membership`: vínculo único entre usuário e empresa, com papel por empresa.
- `Role`, `Permission`, `RolePermission`: catálogo de autorização.
- `Session`: sessões revogáveis, vinculadas a usuário e empresa; somente o hash do token fica no banco.
- `AuditLog`: eventos de autenticação e bootstrap vinculados à empresa e ator.
- `PayableTitle`, fornecedores, lojas, categorias, espécies e origens: títulos a pagar e seus cadastros, todos segregados por empresa.
- `Holding` e `Store`: grupo econômico e unidades de negócio; lojas vinculam-se a uma holding, e novos títulos a pagar/receber exigem uma loja.
- `Agent`: cadastro compartilhado de agentes PF/PJ, associado opcionalmente a títulos a pagar e a receber.
- `FinancialCategory`: plano de contas hierárquico com natureza credora/devedora; as sete categorias base e as cinco espécies documentais são disponibilizadas para cada empresa.
- `FinancialAccount` e `AccountMovement`: contas e livro de movimentos; o saldo é derivado dos movimentos, inclusive saldo inicial, liquidações e estornos.
- `PayableSettlement` e `PayableReversal`: baixas e estornos imutáveis, com chave de idempotência e usuário responsável.
- `ReceivableCustomer`, `ReceivableTitle`, `ReceivableSettlement` e `ReceivableReversal`: clientes, títulos a receber, recebimentos e estornos, também isolados por empresa e com chave de idempotência.

Os registros legados sem Holding/Loja ou tipo de pessoa são preservados. A migração instala restrições no PostgreSQL para exigir Holding em novas Lojas, Loja em novos títulos e natureza de categoria compatível com cada módulo; os novos cadastros também validam tipo de pessoa. Ao criar uma Loja junto de uma nova Holding, ambas são registradas na mesma transação.

As consultas autenticadas resolvem a empresa por vínculo ativo no backend. `X-Company-Id` não concede acesso: cada requisição verifica novamente a associação e permissões. Chaves estrangeiras compostas impedem associar um título, conta ou movimento a cadastros de outra empresa.

## API inicial

Prefixo: `/api`. Respostas de sucesso usam `{ "data": ... }`; erros usam `{ "error": { "code", "message", "details?" }, "requestId" }`.

| Método | Endpoint | Acesso |
| --- | --- | --- |
| `GET` | `/api/health` | Público; responde sucesso somente depois de executar `SELECT 1` no PostgreSQL |
| `POST` | `/api/auth/login` | Público, limite de 5 tentativas/minuto; define cookie de sessão `HttpOnly` |
| `GET` | `/api/auth/me` | Sessão válida; retorna usuário, empresa, permissões e token CSRF |
| `POST` | `/api/auth/logout` | Sessão e token CSRF válidos; revoga sessão e registra auditoria |
| `GET` | `/api/companies/current` | Sessão e permissão `company:read` |
| `GET` | `/api/payables` | `payables:read`; filtros, ordenação e paginação |
| `GET` | `/api/payables/options` | `payables:read`; cadastros e contas da empresa |
| `GET` | `/api/payables/:id` | `payables:read`; título e histórico, sem revelar títulos de outra empresa |
| `POST` | `/api/payables` | `payables:manage`; cria título e cadastra/associa referências |
| `PATCH` | `/api/payables/:id` | `payables:manage`; edita título aberto sem liquidações |
| `POST` | `/api/payables/accounts` | `payables:manage`; cria conta e registra saldo inicial |
| `GET` | `/api/payables/accounts/:id/movements` | `payables:read`; extrato da conta |
| `POST` | `/api/payables/:id/settlements` | `payables:manage`; baixa total ou parcial |
| `POST` | `/api/payables/:id/cancel` | `payables:manage`; cancela título aberto com justificativa |
| `POST` | `/api/payables/:id/renegotiate` | `payables:manage`; substitui título aberto, preservando o anterior |
| `POST` | `/api/payables/settlements/:settlementId/reverse` | `payables:manage`; estorna baixa com justificativa |
| `GET` | `/api/receivables/options` | `receivables:read`; clientes, filtros, contas e formas de recebimento da empresa |
| `GET` | `/api/receivables` | `receivables:read`; filtros, ordenação e paginação de títulos |
| `GET` | `/api/receivables/:id` | `receivables:read`; título e histórico, sem revelar dados de outra empresa |
| `POST` | `/api/receivables` | `receivables:manage`; cria título e associa cliente |
| `PATCH` | `/api/receivables/:id` | `receivables:manage`; edita título aberto sem recebimentos |
| `POST` | `/api/receivables/:id/settlements` | `receivables:manage`; registra baixa total ou parcial |
| `POST` | `/api/receivables/:id/cancel` | `receivables:manage`; cancela título aberto com justificativa |
| `POST` | `/api/receivables/:id/renegotiate` | `receivables:manage`; substitui o título aberto, preservando o anterior |
| `POST` | `/api/receivables/settlements/:settlementId/reverse` | `receivables:manage`; estorna recebimento com justificativa |
| `GET` | `/api/overview` | Leitura dos módulos a pagar e a receber; saldo, caixa realizado/projetado e próximos vencimentos |

O cookie contém token aleatório opaco, com validade de oito horas; o banco guarda somente SHA-256. Escritas autenticadas exigem token CSRF HMAC no cabeçalho `X-CSRF-Token`. CORS usa lista explícita de origens e credenciais. Cookies são `Secure` em `NODE_ENV=production`.

## Contas a Pagar

O módulo permite cadastrar, consultar, filtrar, ordenar e paginar títulos; editar somente títulos abertos sem liquidações; criar contas financeiras com saldo inicial; consultar extratos; liquidar total ou parcialmente; cancelar títulos abertos; renegociar títulos abertos; consultar histórico e imprimir recibos; e estornar liquidações. Cancelamentos, liquidações, renegociações e estornos mantêm trilha de auditoria. Títulos liquidados não são apagados.

Todos os valores monetários trafegam como strings decimais, são calculados com Decimal.js e persistidos como `DECIMAL(15,2)`/`NUMERIC(15,2)`. A regra de cada baixa é:

```text
saldo após a baixa =
  saldo anterior
  - valor debitado da conta
  + acréscimos
  + multa
  + juros
  - desconto
```

O movimento da conta é somente `-valor debitado`; os ajustes alteram o saldo do título, não o valor de caixa debitado. Exemplo: saldo de R$ 1.000,00, débito de R$ 600,00, acréscimos de R$ 50,00, multa de R$ 10,00, juros de R$ 5,00 e desconto de R$ 20,00 resultam em saldo pendente de R$ 445,00 e movimento na conta de `-R$ 600,00`. Uma renegociação marca o original como `RENEGOTIATED` e cria um novo título aberto com o mesmo documento e referências; somente um dos dois fica ativo. O estorno preserva a baixa e cria um movimento compensatório, exigindo justificativa.

Liquidações e estornos usam transações serializáveis e chaves de idempotência. O acesso a títulos, cadastros e contas sempre inclui a empresa da sessão. As opções de filtro incluem período por emissão, competência, vencimento e liquidação; status, tipo, fornecedor, loja, espécie, origem, valor e chave NF-e. Os indicadores exibidos na tela são totais da página atual, não totais gerais do período.

## Contas a Receber

O módulo permite cadastrar, consultar, editar títulos abertos, filtrar e paginar por loja, agente, cliente, espécie, categoria, centro de custo, holding, origem, situação, tipo e intervalos de emissão, vencimento e pagamento. A ordenação pode usar emissão, código/nome do cliente, vencimento, pagamento ou valor nominal. Não há exclusão física de títulos.

Recebimentos parciais e totais são registrados junto com um movimento de crédito na conta financeira, na mesma transação serializável. O valor informado reduz o saldo do título e credita a conta pelo mesmo valor, sem taxas ou descontos separados. Chaves de idempotência protegem recebimentos e estornos contra duplicidade; estornos mantêm o recebimento original e criam movimento compensatório, com motivo, responsável e auditoria. Renegociação preserva o título anterior e cria um novo título rastreável.

O relatório permite formatos analítico, sintético e consolidado, agrupamento pelos atributos disponíveis, controles de resumo e colunas opcionais. A ação **Imprimir / Salvar em PDF** usa a impressão nativa do navegador (selecione “Salvar como PDF” no destino de impressão) e busca todos os títulos correspondentes aos filtros, independentemente da página visível. Para manter a geração responsiva, a exportação limita-se a 10.000 títulos; refine os filtros se a consulta ultrapassar esse volume. A impressão usa inserção de texto escapada pelo DOM, sem interpolar conteúdo de títulos como HTML.

Valores são strings decimais na API e `NUMERIC(15,2)` no PostgreSQL. As consultas e referências de cliente/conta sempre incluem `companyId`; as chaves estrangeiras compostas impedem a associação de dados de outra empresa.

## Visão Geral e Fluxo de Caixa

`GET /api/overview` compõe a visão geral exclusivamente de movimentos de contas e títulos persistidos da empresa autenticada. O saldo considera movimentos até a data atual em contas ativas; receitas e despesas realizadas são liquidações líquidas de estornos no mês; o resultado é a diferença entre receitas e despesas realizadas. Próximos vencimentos listam títulos a pagar e a receber abertos/parciais vencidos ou com vencimento nos próximos 30 dias. O gráfico apresenta saldos diários dos últimos 14 dias e uma projeção de 30 dias, somando recebimentos pendentes e abatendo pagamentos na data de vencimento (títulos vencidos são projetados para hoje). A tela pode ser atualizada manualmente e consulta novamente a API periodicamente.

## Testes

- `npm test`: testes unitários de cálculos decimais, validação, isolamento multiempresa, operações de contas a pagar e receber, cliente HTTP e integração da tela de recebíveis.
- `npm run test:e2e`: verifica login, cookie, hash do token, CSRF, permissões, isolamento por empresa e falha do health check. Esses testes HTTP usam um Prisma de teste; **não substituem** validar migração/conexão contra PostgreSQL real.
- `npm run typecheck` e `npm run build`: verificam fontes reais do frontend e backend.

## Preparação para hospedagem

- Use frontend e API com HTTPS por proxy reverso ou plataforma gerenciada; configure `CORS_ORIGINS` apenas com as origens reais.
- Defina `SESSION_SECRET` aleatório com pelo menos 32 caracteres por gerenciador de segredos; nunca reutilize o `.env` local.
- Use PostgreSQL gerenciado em rede privada, sem porta pública; configure TLS e backups automatizados com retenção e teste de restauração.
- Redis está provisionado localmente, mas ainda não é consumido por BullMQ.
- Configure monitoramento, limites de conexão, política de rotação de sessão e logs/alertas no provedor de produção.
- O Compose é para desenvolvimento local; não publique suas portas nem use as credenciais de desenvolvimento em produção.

## Limitações conhecidas desta etapa

- As migrações de Contas a Pagar e Contas a Receber foram aplicadas ao PostgreSQL 16 local. Os fluxos de escrita ainda precisam de teste de integração dedicado contra banco real antes de uso comercial. Não remova volumes do Compose para aplicar atualizações; `docker compose down -v` apaga os dados persistidos.
- Os testes e2e validam a autorização HTTP com dependências Prisma substituídas; ainda é necessário executar os cenários com PostgreSQL 16 antes de aprovar a aplicação para produção.
- Conciliação Bancária e Relatórios gerais permanecem demonstrativos; a impressão PDF está disponível no módulo de Contas a Receber. Parcelamentos/recorrências, cobrança automática, importação OFX e transferências entre contas ainda não estão implementados.
- Não há ainda cadastro self-service, recuperação de senha, MFA, gerenciamento de usuários ou processo automatizado de backup.
