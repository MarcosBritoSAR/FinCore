# Resumo completo do FinCore ERP

Data da consolidação: 1º de dezembro de 2026.

## 1. Visão geral

O FinCore ERP é uma aplicação web multiempresa de gestão financeira operacional para empresas varejistas e grupos econômicos. Reúne autenticação individual com verificação em duas etapas, segregação por empresa, cadastros, contas a pagar e a receber, tesouraria, conciliação bancária, fechamento diário de caixas, receitas, fluxo de caixa, relatórios gerenciais, administração de usuários e auditoria.

Tecnologia:

- Frontend: React 18, TypeScript, Vite, Tailwind CSS e componentes próprios.
- Backend: NestJS 11 e TypeScript.
- Banco: PostgreSQL 16, com Prisma 7 para schema, migrações e acesso.
- Testes: Vitest (unitários, HTTP e integração contra PostgreSQL real).
- Entrega: Docker (imagens de produção), Caddy (HTTPS), nginx, GitHub Actions (CI).

No modelo, a empresa é o tenant. Um usuário pode pertencer a várias empresas, com um papel em cada uma; cada sessão fica associada a uma empresa e pode ser trocada para outra empresa do mesmo usuário.

## 2. Objetivo do sistema

Centralizar o controle financeiro e operacional de várias empresas, holdings e lojas, com rastreabilidade, isolamento de dados e consistência contábil:

- Controlar obrigações, recebimentos esperados e movimentos efetivos de caixa.
- Registrar baixas, estornos, cancelamentos e renegociações sem apagar histórico.
- Acompanhar saldos, vencimentos e fluxo realizado × projetado.
- Organizar o fechamento físico dos caixas por loja, ponto, turno e operador.
- Conciliar as contas com os extratos bancários.
- Apurar o resultado (DRE) por competência e por caixa.
- Restringir operações por usuário, empresa e papel, com trilha de auditoria.
- Calcular valores sempre em decimal exato.

## 3. Arquitetura

### 3.1 Interface web

O `AuthGate` verifica a sessão, conduz o login (com código do autenticador quando o 2FA está ativo) e obriga a troca de senhas provisórias antes de liberar o uso. O shell da aplicação mostra somente as funções permitidas ao papel do usuário, agrupadas em:

- **Operação:** Visão geral, Contas a pagar, Contas a receber, Fechamento de caixas, Receitas e tesouraria.
- **Controle:** Contas e transferências, Conciliação, Fluxo de caixa, Relatórios.
- **Administração:** Cadastros, Usuários e acesso, Auditoria, Configurações.
- **Minha conta:** senha, 2FA e sessões ativas.

Não há mais telas demonstrativas; o protótipo antigo foi removido.

### 3.2 API

Prefixo `/api`; sucesso em `{ "data": ... }`; erros em `{ "error": { "code", "message", "details?" }, "requestId" }`.

Módulos: `auth`, `account`, `members`, `companies`, `health`, `overview`, `payables`, `receivables`, `cash-closing`, `revenue-declaration`, `treasury`, `reconciliation`, `reports`, `registrations`, `prisma` e `common`.

### 3.3 Banco de dados

Além do modelo anterior (empresas, usuários, papéis, sessões, auditoria, cadastros, plano de contas, títulos, liquidações, estornos, contas e movimentos, caixas e receitas), a migração `20261130120000_treasury_reconciliation_security` adicionou:

- `AccountTransfer` — transferências com idempotência e estorno.
- `BankStatement` e `BankStatementLine` — extratos OFX, unicidade por arquivo (SHA-256) e por FITID.
- `DespesaCaixa` — despesas pagas com dinheiro do caixa.
- Campos de segurança no usuário: senha provisória, data da troca de senha, 2FA, contador de falhas e bloqueio.
- Novos tipos de movimento: transferências, estornos de transferência e ajuste bancário.
- Permissões `treasury:*`, `reconciliation:*` e `reports:read`.
- Correção de divergências antigas entre o banco e o schema (recebíveis legados sem categoria, chaves estrangeiras ausentes, nomes truncados), confirmada por *drift check* sem diferenças.

## 4. Funcionalidades

### 4.1 Autenticação e segurança

- Login com e-mail e senha (bcrypt); política de no mínimo 12 caracteres.
- Sessão por token opaco em cookie `HttpOnly`, somente o hash no banco; validade de 8 horas e expiração por 2 horas de inatividade; limpeza automática de sessões antigas.
- CSRF em todas as escritas; CORS por lista explícita; cookie `Secure` em produção.
- Limite de tentativas por IP e bloqueio da conta por 15 minutos após 5 falhas.
- Verificação em duas etapas (TOTP), com segredo cifrado (AES-256-GCM).
- Senha provisória obrigatoriamente trocada no primeiro acesso.
- Troca de empresa sem novo login; listagem e encerramento das próprias sessões.
- Em produção, a API recusa iniciar com segredo de exemplo ou origens sem HTTPS.
- "Hoje" calculado no fuso do negócio (`APP_TIMEZONE`), não em UTC.

### 4.2 Usuários e auditoria

- Adicionar usuário (novo, com senha provisória exibida uma vez, ou existente em outra empresa).
- Alterar papel, desativar/reativar (encerra as sessões), redefinir senha, remover 2FA e desbloquear.
- Proteções: ninguém altera o próprio acesso; sempre há um administrador ativo; credenciais de usuários compartilhados entre empresas não podem ser alteradas por um administrador de uma só empresa.
- Consulta da trilha de auditoria com filtros por período, usuário, ação e entidade, detalhes e exportação.

### 4.3 Contas a pagar e a receber

Inalterados em regra: criação, edição, filtros, liquidação parcial/total (com acréscimos, multa, juros e desconto no pagar), cancelamento, renegociação, estorno, histórico, recibos e relatório de recebíveis, com idempotência e transações serializáveis. Agora validados contra PostgreSQL real, inclusive concorrência e rollback.

### 4.4 Tesouraria

- Saldos por conta e consolidado; pendências de conciliação por conta.
- Extrato por período com saldo anterior, entradas, saídas, saldo acumulado por linha, descrição legível (título e contraparte) e marcação de conciliado; exportação CSV e impressão.
- Transferências entre contas com débito e crédito na mesma transação, chave de idempotência e estorno com justificativa.

### 4.5 Conciliação bancária

- Importação de OFX (SGML/XML, UTF-8 ou Windows-1252), com saldo do banco quando informado.
- Arquivo repetido é recusado; transações repetidas entre arquivos são ignoradas pelo FITID.
- Sugestões automáticas por valor idêntico e data em até ±3 dias, com confirmação individual ou em lote das de mesma data.
- Pareamento manual, ignorar/reativar, desfazer, e ajuste bancário (tarifas, IOF, rendimentos) que cria e concilia o movimento.
- Resumo com saldo contábil, saldo do banco e diferença na data do extrato.

### 4.6 Fechamento de caixas e receitas

- Despesas pagas com dinheiro do caixa entram no cálculo da diferença (o antigo valor fixo zero foi removido).
- A declaração de vendas em dinheiro, que não podia ser informada na tela, passou a existir; a diferença é recalculada a cada sangria, despesa ou declaração.
- O dia só é consolidado com todas as sobras/quebras justificadas; falhas de consolidação e reabertura são exibidas ao usuário.
- Novas empresas já recebem as formas de entrada padrão (antes, só as empresas existentes na época da migração as tinham).

### 4.7 Relatórios

- DRE por competência ou caixa, por loja, com período anterior equivalente, variação por categoria, resultado e margem.
- Indicadores: saldo, margem operacional do mês, inadimplência, cobertura de caixa em meses.
- Vencimentos a receber e a pagar por faixa de atraso.
- Entradas e saídas realizadas dos últimos 12 meses (gráfico com tabela alternativa).
- Exportação CSV compatível com Excel e impressão/PDF.

### 4.8 Cadastros

Holdings, lojas, fornecedores, clientes, agentes, contas correntes, pontos de caixa, formas de entrada, categorias, espécies documentais e origens. Papéis somente leitura veem os cadastros sem os controles de alteração.

## 5. Ambiente e entrega

- Desenvolvimento: Docker Compose com PostgreSQL 16 (Redis provisionado, não utilizado).
- Produção: `docker-compose.prod.yml` com Caddy (HTTPS automático), nginx (frontend e `/api` na mesma origem, cabeçalhos de segurança), API sem privilégios com health check e limite de memória, migrações em contêiner próprio e PostgreSQL sem porta pública (ou PostgreSQL gerenciado).
- Scripts de backup (com verificação e retenção) e de restauração (por padrão em banco temporário, com trava para produção) — ambos testados.
- CI: typecheck, testes unitários, HTTP e de integração com PostgreSQL 16, *drift check* das migrações, build e imagens de produção.
- Documentação: `README.md`, `docs/IMPLANTACAO.md` (implantação, atualização, rollback, checklist e roteiro de homologação) e `docs/OPERACAO.md` (backup, monitoramento, runbooks, retenção/LGPD).

## 6. Testes

| Suíte | Quantidade | Escopo |
| --- | --- | --- |
| Unitários backend | 61 | Cálculos, OFX, pareamento, TOTP (vetores RFC), cifragem, senha, DRE, vencimentos, configuração, datas de negócio |
| Unitários frontend | 14 | Cliente HTTP, telas, formatação, validação de senha |
| HTTP (e2e) | 5 | Login, cookie, CSRF, permissões, isolamento |
| Integração (PostgreSQL 16) | 19 | Fluxos financeiros completos, concorrência, idempotência, rollback, isolamento, conciliação, DRE, segurança e administração, fechamento de caixa |

Todas as migrações são aplicadas a partir de um banco vazio a cada execução da suíte de integração.

## 7. Estado atual

O sistema está funcionalmente completo para o escopo definido: não há funcionalidades críticas demonstrativas, os fluxos financeiros foram provados contra PostgreSQL real (inclusive concorrência e rollback), e há caminho de implantação segura, backup testado e documentação operacional.

## 8. O que ainda depende de ações fora do código

Estes itens não podem ser concluídos apenas no repositório:

1. **Homologação com usuários reais**, seguindo o roteiro de `docs/IMPLANTACAO.md`: comparar DRE e saldos com a contabilidade e conciliar um mês real com o OFX do banco.
2. **Provisionar a infraestrutura**: servidor ou nuvem, domínio, PostgreSQL gerenciado (recomendado), gerenciador de segredos, armazenamento externo de backups.
3. **Configurar monitoramento e alertas** no provedor escolhido (sinais e limites definidos em `docs/OPERACAO.md`).
4. **Teste de carga** no ambiente de homologação com volume representativo (consultas de títulos e liquidações).
5. **Revisão de segurança independente** antes da liberação comercial.
6. **Publicar a tabela de navegadores suportados** (a aplicação usa recursos padrão de navegadores atuais: Chrome, Edge, Firefox e Safari recentes).

## 9. Fora do escopo atual (decisões de produto)

Exigem definição de produto ou contrato com terceiros antes de implementar:

- Parcelamento e recorrência de títulos.
- Cobrança automática e lembretes; envio de e-mails (inclusive recuperação de senha self-service — hoje feita pelo administrador).
- Integração direta com bancos, PIX ou boletos (hoje a integração é por OFX).
- Cadastro self-service de empresas.
- Centros de custo estruturados (hoje texto livre nos recebíveis).
- Fila assíncrona (Redis/BullMQ): só passa a ser necessária com os itens acima.

## 10. Critérios de pronto para produção

| Critério | Situação |
| --- | --- |
| Módulos financeiros críticos validados em PostgreSQL real | Atendido (testes de integração) |
| Nenhuma funcionalidade crítica apenas demonstrativa | Atendido |
| Conciliação implementada | Atendido (OFX) |
| Relatórios principais a partir de dados persistidos | Atendido |
| Cadastros e gerenciamento de usuários completos | Atendido |
| Recuperação de senha e MFA definidos e implementados | Atendido (redefinição pelo administrador; TOTP) |
| HTTPS, segredo dedicado, banco privado, backup testado, monitoramento | Artefatos prontos e testados; provisionamento e alertas dependem do ambiente |
| Procedimento seguro de atualização de migrações | Atendido (backup prévio, migrações compatíveis, rollback documentado) |
| Testes automatizados contra banco real em CI | Atendido |
| Concorrência e idempotência validadas | Atendido; carga pendente (item 8.4) |
| Auditoria, retenção e privacidade revisadas | Política documentada; revisão jurídica pendente |
| Build, typecheck e testes em ambiente limpo | Atendido (CI e imagens Docker) |

## 11. Conclusão

O FinCore saiu de uma fundação com telas demonstrativas para um ERP financeiro completo no escopo definido, com conciliação bancária, tesouraria, relatórios, administração de usuários, verificação em duas etapas e caminho de produção testado. Durante a validação contra banco real foram encontrados e corrigidos defeitos que os testes com banco simulado não mostravam: divergências entre migrações e schema, despesas de caixa ignoradas, declaração de dinheiro inexistente na tela, formas de entrada ausentes em empresas novas, datas calculadas em UTC e uma falha de empacotamento da imagem Docker.

O que resta é homologar com usuários e dados reais, provisionar a infraestrutura e configurar monitoramento — atividades de implantação, não de desenvolvimento.
