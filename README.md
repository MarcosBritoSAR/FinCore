# FinCore ERP

Aplicação web multiempresa de gestão financeira: frontend React/Vite, API NestJS e PostgreSQL 16. O acesso exige autenticação individual, com sessão segura, papéis por empresa e verificação em duas etapas opcional.

> **Estado atual:** todos os módulos da aplicação usam dados persistidos — Visão Geral, Contas a Pagar, Contas a Receber, Fechamento de Caixas, Receitas, Tesouraria (contas e transferências), Conciliação Bancária (OFX), Fluxo de Caixa, Relatórios (DRE e indicadores), Cadastros, Usuários e acesso, Auditoria e Minha conta. Não há telas demonstrativas. Os fluxos financeiros são validados por testes de integração contra PostgreSQL 16 real (veja [Testes](#testes)).

Documentação complementar:

- [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md) — implantação em produção/homologação, HTTPS, segredos, atualização e rollback.
- [docs/OPERACAO.md](docs/OPERACAO.md) — backup e restauração, monitoramento, runbooks de incidentes, retenção de dados.

## Requisitos

- Node.js 24 LTS (ou 22.12+) e npm 10+.
- Docker Desktop com Docker Compose v2 (PostgreSQL local e testes de integração).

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

O Compose mantém os dados em volumes nomeados, gera o Prisma Client e executa `prisma migrate deploy` antes de iniciar a API. Os serviços publicados ficam limitados a `127.0.0.1`. O frontend fica em <http://localhost:5173> e a API em <http://localhost:3000>.

Para criar o primeiro usuário e a empresa inicial, em outro terminal na raiz:

```powershell
npm run admin:create
```

O comando pede nome, e-mail, senha (mínimo de 12 caracteres, oculta no terminal) e nome da empresa. Em uma transação, cria a empresa, o administrador, o catálogo de permissões, as categorias e espécies documentais padrão, as formas de entrada padrão do caixa (Dinheiro, PIX, Débito, Crédito, Crediário, Vale) e o evento de auditoria. Não há usuário ou senha padrão no código. Para provisionamento automatizado, o comando aceita `FINCORE_ADMIN_NAME`, `FINCORE_ADMIN_EMAIL`, `FINCORE_ADMIN_PASSWORD` e `FINCORE_ADMIN_COMPANY` (remova a senha do ambiente após o uso).

Os demais usuários são criados pela tela **Usuários e acesso**.

### Desenvolvimento sem Compose

Com PostgreSQL disponível, configure `DATABASE_URL`, `SESSION_SECRET` e `CORS_ORIGINS` no `.env` e execute:

```powershell
npm install
npm run db:generate
npm run db:migrate
npm run dev
```

`npm run db:migrate` é para desenvolvimento e pode criar migrações. Em homologação e produção use `npm run db:deploy` (ou a imagem `migrate`), que aplica somente migrações versionadas.

## Comandos

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | API e frontend em desenvolvimento |
| `npm run build` | Build de produção de frontend e backend |
| `npm run typecheck` | Typecheck estrito dos dois workspaces e testes |
| `npm test` | Testes unitários (frontend e backend) |
| `npm run test:e2e` | Testes HTTP com Prisma substituído (autorização, CSRF, cookies) |
| `npm run test:integration` | Testes de integração contra PostgreSQL 16 real, com migrações aplicadas do zero |
| `npm run db:generate` | Gera o Prisma Client |
| `npm run db:migrate` | Cria/aplica migrações em desenvolvimento |
| `npm run db:deploy` | Aplica migrações versionadas |
| `npm run admin:create` | Cria a primeira empresa e o administrador |

## Estrutura

```text
frontend/src/
  app/                    # Shell da aplicação: navegação por permissão, troca de empresa
  auth/                   # Login (com 2FA) e troca obrigatória de senha provisória
  account/                # Minha conta: senha, 2FA, sessões
  admin/                  # Usuários e acesso, trilha de auditoria
  payables/ receivables/  # Contas a pagar e a receber
  cash-closing/           # Fechamento de caixas, receitas e configurações de caixa
  treasury/               # Contas financeiras, extrato e transferências
  reconciliation/         # Conciliação bancária OFX
  reports/                # DRE, indicadores, vencimentos, evolução mensal
  overview/               # Visão geral e fluxo de caixa
  registrations/          # Cadastros mestres
  components/ lib/        # Componentes e utilitários compartilhados
backend/src/
  common/                 # Guards, validação, CSRF, logs, erros, utilitários financeiros, segurança (TOTP, cifragem)
  config/                 # Validação de configuração por Zod (com regras de produção)
  modules/auth            # Login, sessão, troca de empresa, catálogo de permissões
  modules/account         # Senha, 2FA, sessões do próprio usuário; limpeza de sessões expiradas
  modules/members         # Gestão de usuários da empresa e consulta de auditoria
  modules/payables        # Títulos a pagar, liquidações, estornos
  modules/receivables     # Títulos a receber, recebimentos, estornos, relatório
  modules/cash-closing    # Pontos de caixa, sessões, declarações, sangrias, despesas, consolidação
  modules/revenue-declaration # Formas de entrada, receitas avulsas, destinação à tesouraria
  modules/treasury        # Saldos, extrato com saldo acumulado, transferências
  modules/reconciliation  # Importação OFX, sugestões de pareamento, conciliação e ajustes
  modules/reports         # DRE (competência/caixa), indicadores, série mensal
  modules/registrations   # Cadastros mestres
  modules/overview        # Visão geral e fluxo de caixa
backend/prisma/           # Schema e migrações PostgreSQL
backend/test/             # Testes HTTP (e2e) e de integração (PostgreSQL real)
deploy/                   # nginx, Caddy (HTTPS), scripts de backup/restauração
docker-compose.yml        # Ambiente local
docker-compose.prod.yml   # Pilha de produção
.github/workflows/ci.yml  # CI: typecheck, testes (incl. PostgreSQL), drift de schema, build e imagens
```

## Segurança e acesso

- Senhas com bcrypt (custo 12); política de no mínimo 12 caracteres, sem repetição excessiva, diferente da atual e sem conter o e-mail.
- Sessão por token opaco aleatório em cookie `HttpOnly`/`SameSite=Lax` (`Secure` em produção); o banco guarda só o SHA-256. Validade absoluta de 8 horas e expiração por **2 horas de inatividade**. Sessões expiradas ou revogadas há mais de 30 dias são removidas automaticamente (o histórico permanece na auditoria).
- Escritas autenticadas exigem token CSRF (HMAC) no cabeçalho `X-CSRF-Token`.
- Login com limite de 5 tentativas/minuto por IP e **bloqueio da conta por 15 minutos após 5 falhas** (desbloqueio pelo administrador).
- **Verificação em duas etapas (TOTP, RFC 6238)** opcional por usuário; o segredo é cifrado em repouso com AES-256-GCM.
- Usuários criados pelo administrador recebem senha provisória exibida uma única vez e **precisam trocá-la** antes de usar qualquer outra função.
- Papéis por empresa: Administrador, Usuário financeiro e Auditor (somente leitura). A interface mostra apenas as funções permitidas; a API valida a permissão em cada requisição.
- Alterar papel ou desativar um usuário encerra suas sessões na empresa. A empresa sempre mantém pelo menos um administrador ativo; ninguém altera o próprio papel.
- Redefinição de senha/2FA pelo administrador só é permitida para usuários exclusivos da empresa (evita que o administrador de uma empresa afete o acesso de alguém a outra).
- Recuperação de senha é feita pelo administrador da empresa (senha provisória). Não há envio de e-mail.

## API

Prefixo `/api`. Sucesso: `{ "data": ... }`. Erro: `{ "error": { "code", "message", "details?" }, "requestId" }`.

| Método | Endpoint | Acesso |
| --- | --- | --- |
| `GET` | `/api/health` | Público; executa `SELECT 1` no PostgreSQL |
| `POST` | `/api/auth/login` | Público; aceita `totpCode` quando o 2FA está ativo (`MFA_REQUIRED`) |
| `GET` | `/api/auth/me` | Sessão válida |
| `GET` | `/api/auth/companies` | Empresas do usuário |
| `POST` | `/api/auth/switch-company` | Troca a sessão para outra empresa do usuário |
| `POST` | `/api/auth/logout` | Revoga a sessão |
| `GET` `POST` | `/api/account`, `/api/account/password` | Perfil e troca de senha do próprio usuário |
| `POST` | `/api/account/mfa/setup`, `/enable`, `/disable` | Configuração do 2FA |
| `GET` `POST` `DELETE` | `/api/account/sessions[...]` | Listar e encerrar sessões próprias |
| `GET` `POST` `PATCH` | `/api/members[...]` | `members:manage`; usuários, papéis, redefinição de senha/2FA, desbloqueio |
| `GET` | `/api/audit` | `audit:read`; filtros por período, usuário, ação e entidade, paginado |
| | `/api/payables[...]` | `payables:read` / `payables:manage` — títulos, liquidações, cancelamento, renegociação, estorno |
| | `/api/receivables[...]` | `receivables:read` / `receivables:manage` — idem para recebíveis |
| | `/api/cash-closing[...]` | `cash_closing:*` — pontos, sessões, declarações, sangrias, **despesas**, consolidação, reabertura |
| | `/api/revenue-declaration[...]` | `revenue_declaration:*` — formas de entrada, receitas avulsas, tesouraria |
| `GET` | `/api/treasury/accounts` | `treasury:read`; saldos e pendências de conciliação |
| `GET` | `/api/treasury/accounts/:id/statement?from&to` | `treasury:read`; extrato com saldo anterior e acumulado |
| `GET` `POST` | `/api/treasury/transfers` | `treasury:read` / `treasury:manage`; transferência com idempotência |
| `POST` | `/api/treasury/transfers/:id/reverse` | `treasury:manage`; estorno com justificativa |
| `POST` | `/api/reconciliation/accounts/:id/statements` | `reconciliation:manage`; importa OFX (até 4 MB) |
| `GET` | `/api/reconciliation/accounts/:id/workspace?status` | `reconciliation:read`; linhas, sugestões e lançamentos sem extrato |
| `POST` | `/api/reconciliation/lines/:id/match`, `/unmatch`, `/ignore`, `/restore`, `/adjustment`; `/lines/bulk-match` | `reconciliation:manage` |
| `GET` | `/api/reports/dre?from&to&basis&storeId` | `reports:read`; DRE por competência ou caixa, com período anterior |
| `GET` | `/api/reports/indicators`, `/api/reports/monthly` | `reports:read` |
| `GET` | `/api/overview` | Visão geral e fluxo de caixa |

## Regras financeiras

Valores monetários trafegam como strings decimais, são calculados com Decimal.js e persistidos como `NUMERIC(15,2)`. O saldo de cada conta é sempre derivado do livro de movimentos (`AccountMovement`); nada é apagado — estornos criam movimentos compensatórios.

**Contas a pagar** — saldo após a baixa = saldo anterior − valor debitado + acréscimos + multa + juros − desconto. O movimento da conta é somente o valor debitado. Renegociação marca o original como `RENEGOTIATED` e cria um título substituto rastreável.

**Contas a receber** — o recebimento reduz o saldo do título e credita a conta pelo mesmo valor, na mesma transação.

**Transferências** — geram débito na origem e crédito no destino na mesma transação serializável; a chave de idempotência impede duplicidade por clique duplo ou repetição. O estorno lança os movimentos inversos na data do estorno e preserva o registro original.

**Fechamento de caixa** — diferença = fechamento em espécie + sangrias + despesas pagas no caixa − suprimento inicial − vendas em dinheiro declaradas. A diferença é recalculada a cada sangria, despesa ou declaração em dinheiro. Um dia só pode ser consolidado quando toda sobra/quebra estiver justificada; após consolidado, alterações exigem reabertura com justificativa e permissão específica.

**Conciliação bancária** — o OFX (SGML 1.x ou XML 2.x, UTF-8 ou Windows-1252) é importado por conta. O mesmo arquivo não é importado duas vezes (hash SHA-256) e cada transação é única por conta pelo FITID, então extratos sobrepostos só acrescentam linhas novas. As sugestões pareiam valores idênticos com datas em até ±3 dias (mais próxima primeiro, um-para-um). Linhas podem ser confirmadas, pareadas manualmente, ignoradas ou transformadas em **ajuste bancário** (tarifas, IOF, rendimentos), que cria o movimento e já o concilia. Desfazer um ajuste reverte também seu efeito contábil.

**DRE** — *competência*: títulos efetivos pela data de competência, excluindo cancelados e renegociados (conta o substituto), mais vendas declaradas em fechamentos consolidados (exceto crediário, reconhecido pelos títulos) e despesas pagas no caixa. *Caixa*: liquidações não estornadas pela data de pagamento. Transferências e ajustes não afetam o resultado. Exportação CSV (abre no Excel) e impressão/PDF.

**Datas de negócio** — "hoje" (vencimentos, estornos, limites de mês) usa o fuso `APP_TIMEZONE` (padrão `America/Sao_Paulo`), não UTC.

## Testes

| Suíte | Conteúdo |
| --- | --- |
| `npm test` | Cálculos decimais, OFX (SGML/XML, FITID, datas e valores), pareamento, TOTP (vetores RFC 4226/6238), cifragem, política de senha, DRE, vencimentos, configuração, datas de negócio, telas e cliente HTTP |
| `npm run test:e2e` | Login, cookie, hash do token, CSRF, permissões e isolamento por empresa via HTTP |
| `npm run test:integration` | Aplicação real + PostgreSQL 16: liquidação parcial/total, idempotência, **4 liquidações concorrentes do mesmo título** (só uma passa), **rollback forçado** de título/liquidação/movimento quando a auditoria falha, estornos, cancelamento, renegociação, recebimentos, transferências, isolamento entre empresas, importação OFX e conciliação, DRE, onboarding com senha provisória, papéis, 2FA, bloqueio, sessões, auditoria e fechamento de caixa |

Os testes de integração usam `TEST_DATABASE_URL` ou, na ausência, o `DATABASE_URL` com o banco renomeado para `<nome>_test`. O banco é apagado e migrado do zero a cada execução; por segurança, a suíte se recusa a rodar se o nome não terminar em `_test`. Com o Compose local ativo, basta `npm run test:integration`.

A CI (`.github/workflows/ci.yml`) executa typecheck, as três suítes contra PostgreSQL 16, verifica que as migrações produzem exatamente o `schema.prisma` (sem drift), faz o build e constrói as imagens de produção.

## Produção

Resumo (detalhes em [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md)):

```bash
cp .env.production.example .env.production   # preencha domínio e segredos
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

A pilha de produção publica apenas o Caddy (HTTPS automático); nginx serve o frontend e encaminha `/api` à API na mesma origem; a API roda como usuário sem privilégios, com health check; as migrações rodam em um contêiner próprio antes da API subir. Em produção a API recusa iniciar com `SESSION_SECRET` de exemplo ou `CORS_ORIGINS` sem HTTPS.

## Decisões e limites conhecidos

- **Redis**: provisionado no Compose de desenvolvimento, mas não usado. Nenhum processo atual exige fila: as operações financeiras são síncronas e transacionais, e a limpeza de sessões é idempotente. A pilha de produção não inclui Redis. Uma fila durável (por exemplo, BullMQ) passa a fazer sentido quando houver cobrança automática, notificações por e-mail ou integrações bancárias.
- **Não implementado** (depende de decisão de produto ou de contrato com terceiros): parcelamento e recorrência de títulos, cobrança automática/lembretes, integração direta com bancos/PIX/boletos, envio de e-mails (incluindo recuperação de senha self-service), cadastro self-service de empresas, centros de custo estruturados (hoje é um texto livre nos recebíveis).
- Indicadores exibidos nas listas de Contas a Pagar/Receber são totais da página atual; os totais gerais estão nos Relatórios.
- `docker compose down -v` apaga os volumes de dados locais.
