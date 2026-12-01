# Implantação do FinCore ERP

Guia para colocar o FinCore em homologação ou produção. Pressupõe um servidor Linux com Docker Engine e Docker Compose v2, e um domínio cujo DNS aponta para esse servidor.

## 1. Arquitetura de produção

```text
Internet ──HTTPS──▶ Caddy :443 ──▶ nginx (web :8080) ──/api──▶ API NestJS (:3000) ──▶ PostgreSQL 16
                      │                 └── arquivos estáticos do frontend
                      └── certificado Let's Encrypt automático
```

- Só o Caddy publica portas (80/443). API e PostgreSQL ficam na rede interna do Compose.
- Frontend e API estão na mesma origem, então não há CORS entre domínios; `CORS_ORIGINS` é preenchido com o próprio domínio.
- A API roda como usuário `node` (sem privilégios), com limite de memória e health check.
- As migrações rodam no serviço `migrate` (imagem separada, com o Prisma CLI) antes da API iniciar. Se a migração falhar, a API não sobe e a versão anterior continua intacta no banco.

## 2. Ambientes

Mantenha **homologação** e **produção** separados: servidores (ou projetos Compose) distintos, bancos distintos, domínios distintos e `SESSION_SECRET` distintos. Nunca restaure dados de produção em homologação sem anonimizar dados pessoais.

## 3. Primeira implantação

```bash
git clone <repositório> fincore && cd fincore
cp .env.production.example .env.production
chmod 600 .env.production
```

Preencha `.env.production`:

| Variável | Como definir |
| --- | --- |
| `FINCORE_DOMAIN` | Domínio público, por exemplo `erp.suaempresa.com.br` |
| `SESSION_SECRET` | `node -p "require('node:crypto').randomBytes(32).toString('hex')"` — exclusivo por ambiente |
| `POSTGRES_PASSWORD` | Outro valor aleatório longo |
| `DATABASE_URL` | `postgresql://fincore:<POSTGRES_PASSWORD>@postgres:5432/fincore?schema=public` |
| `APP_TIMEZONE` | Fuso do negócio (padrão `America/Sao_Paulo`) |

Em ambientes com gerenciador de segredos (AWS Secrets Manager, Azure Key Vault, Doppler, Vault), injete essas variáveis pelo gerenciador em vez de manter o arquivo no disco.

Suba a pilha:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

Crie a primeira empresa e o administrador (interativo):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm -it migrate npx tsx scripts/create-admin.ts
```

Acesse `https://<FINCORE_DOMAIN>`, entre com o administrador, ative o 2FA em **Minha conta** e crie os demais usuários em **Usuários e acesso**.

### PostgreSQL gerenciado (recomendado)

Para Amazon RDS, Azure Database, Cloud SQL ou similar:

1. Remova o serviço `postgres` do `docker-compose.prod.yml` (e o `depends_on` do `migrate`).
2. Use acesso privado (VPC/peering) e bloqueie acesso público ao banco.
3. Defina `DATABASE_URL=postgresql://usuario:senha@host:5432/fincore?schema=public&sslmode=require`.
4. Ative backups automáticos com retenção mínima de 35 dias e point-in-time recovery.
5. Limite de conexões: cada instância da API abre um pool do driver `pg` (padrão 10 conexões). Dimensione `max_connections` para o número de instâncias × 10 + folga para manutenção.

### TLS por balanceador gerenciado

Se o TLS for terminado por um balanceador da nuvem, remova o serviço `caddy`, publique a porta do `web` apenas para o balanceador e ajuste `TRUST_PROXY` da API para o número de proxies na frente dela (balanceador + nginx = 2). O valor correto é necessário para que limite de tentativas de login e IPs registrados na auditoria usem o IP real do cliente.

## 4. Atualização de versão

```bash
deploy/backup.sh                         # backup antes de qualquer migração
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production logs migrate
```

As migrações são aditivas e transacionais por arquivo. Para manter a disponibilidade:

- Escreva migrações compatíveis com a versão anterior da API (adicionar colunas com padrão ou nulas, criar tabelas). Remoção ou renomeação de colunas é feita em duas versões: primeiro a aplicação deixa de usar a coluna, depois uma migração a remove.
- Migrações que reescrevem tabelas grandes devem ser agendadas em janela de manutenção.
- Toda migração é validada na CI contra um banco vazio, e o passo de *drift check* garante que o resultado é idêntico ao `schema.prisma`.

### Rollback

1. Volte o código para a versão anterior (`git checkout <tag>`) e reconstrua as imagens.
2. Se a nova versão aplicou migração incompatível com o código antigo, restaure o backup feito antes da atualização (veja [OPERACAO.md](OPERACAO.md#restauração)). Por isso o backup antes da atualização é obrigatório.

## 5. Checklist de liberação

- [ ] CI verde (typecheck, unitários, e2e, integração com PostgreSQL, drift check, build, imagens).
- [ ] `SESSION_SECRET` exclusivo e fora do repositório; `.env.production` com permissão 600 ou segredos no gerenciador.
- [ ] HTTPS ativo e redirecionamento HTTP→HTTPS funcionando (`curl -I http://<domínio>`).
- [ ] PostgreSQL sem porta pública; backup automático configurado e **uma restauração testada** (`deploy/restore.sh`).
- [ ] Monitoramento de `/api/health` e alertas configurados ([OPERACAO.md](OPERACAO.md#monitoramento-e-alertas)).
- [ ] Administrador com 2FA ativo.
- [ ] Homologação dos fluxos com usuários reais ([roteiro na seção 6](#6-roteiro-de-homologação)).

## 6. Roteiro de homologação

Executar em homologação, com dados representativos, por um usuário do financeiro e conferido por outra pessoa:

1. Login com 2FA; troca de empresa (usuário com duas empresas).
2. Contas a pagar: criar, editar, liquidar parcial e total com juros/desconto, estornar, cancelar, renegociar; conferir o extrato da conta.
3. Contas a receber: criar, receber parcial e total, estornar; relatório analítico impresso em PDF.
4. Transferência entre contas e estorno; conferir os dois extratos.
5. Fechamento de caixa de um dia real: declarações, sangria, despesa paga no caixa, diferença justificada, consolidação e reabertura.
6. Importar o OFX real do banco de um mês fechado, conciliar e comparar o saldo final com o extrato do banco.
7. DRE do mês por competência e por caixa, comparada com a apuração atual da contabilidade; exportar CSV.
8. Criar usuário Auditor e confirmar que ele consulta mas não altera nada; consultar a trilha de auditoria das ações acima.
