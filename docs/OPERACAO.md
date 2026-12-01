# Operação do FinCore ERP

Procedimentos de rotina e resposta a incidentes para o ambiente de produção descrito em [IMPLANTACAO.md](IMPLANTACAO.md). Os comandos assumem a raiz do repositório no servidor.

```bash
alias fc='docker compose -f docker-compose.prod.yml --env-file .env.production'
```

## Backup

`deploy/backup.sh` gera um dump lógico comprimido (`pg_dump --format=custom`), confere que o arquivo é legível (`pg_restore --list`), grava o SHA-256 ao lado e remove dumps com mais de `RETENTION_DAYS` (padrão 35 dias).

Agendamento diário (cron do servidor, 02:30):

```cron
30 2 * * * cd /opt/fincore && deploy/backup.sh /var/backups/fincore >> /var/log/fincore-backup.log 2>&1
```

Copie os arquivos para armazenamento externo com versionamento e bloqueio contra exclusão (S3 Object Lock, Azure Immutable Blob). Um backup que fica só no mesmo servidor não protege contra perda do servidor.

Política recomendada: diários por 35 dias, mensais por 12 meses. Com PostgreSQL gerenciado, use também o backup contínuo (point-in-time recovery) do provedor.

## Restauração

**Teste mensal (obrigatório):** restaura o último backup em um banco temporário e confere contagens, sem tocar na produção:

```bash
deploy/restore.sh /var/backups/fincore/fincore-<data>.dump
# saída: migrações | empresas | movimentos
```

**Restauração real** (perda de dados ou rollback de versão):

```bash
fc stop backend web                       # ninguém grava durante a restauração
deploy/backup.sh /var/backups/fincore     # guarda o estado atual, mesmo que corrompido
CONFIRM=yes deploy/restore.sh /var/backups/fincore/fincore-<data>.dump fincore
fc up -d backend web
```

Depois de restaurar, comunique aos usuários o horário do backup: lançamentos posteriores precisam ser refeitos. Confira na **Auditoria** os eventos do período perdido (a trilha também estará no backup do estado atual).

## Monitoramento e alertas

| Sinal | Como observar | Alertar quando |
| --- | --- | --- |
| Disponibilidade | `GET https://<domínio>/api/health` (verifica a API e o PostgreSQL) a cada minuto, por serviço externo (UptimeRobot, Better Stack, CloudWatch Synthetics) | 2 falhas seguidas |
| Erros da API | Logs JSON no stdout (`level: "error"`), coletados por Loki, CloudWatch ou Datadog | > 5 erros/min |
| Login | Eventos `AUTH_LOGIN` na auditoria; respostas 401/429 em `/api/auth/login` nos logs do Caddy | pico de 429 ou de `ACCOUNT_LOCKED` (possível ataque de senha) |
| Operações financeiras | Respostas 409 `CONCURRENT_FINANCIAL_OPERATION` e 500 em `/settlements`, `/transfers`, `/reverse` | qualquer 500; 409 frequentes |
| Migração | `fc logs migrate` ao implantar | código de saída ≠ 0 |
| Recursos | `docker stats`, métricas do host; conexões e disco do PostgreSQL | memória da API > 80% do limite; disco > 80% |
| Backup | Log do cron | dump ausente ou com falha no dia |

Cada resposta da API traz `x-request-id`; o mesmo identificador aparece nos logs e nas respostas de erro, facilitando localizar uma falha relatada por um usuário.

Os logs não contêm senhas, tokens de sessão, segredos de 2FA nem corpo de requisições. Os IPs e user-agents ficam na tabela de sessões e na auditoria.

## Runbooks de incidentes

### A aplicação não abre / health check falhando

1. `fc ps` — algum serviço reiniciando?
2. `fc logs --tail 100 backend` — erro de configuração aparece na inicialização com `level: "fatal"` (por exemplo, `SESSION_SECRET` de exemplo ou `CORS_ORIGINS` sem HTTPS são recusados em produção).
3. Se `database: "error"` no health: `fc logs postgres`, espaço em disco (`df -h`), limite de conexões.
4. Certificado: `fc logs caddy` — o DNS precisa apontar para o servidor e as portas 80/443 precisam estar abertas para a emissão Let's Encrypt.

### Usuários não conseguem entrar

- **Uma pessoa:** em **Usuários e acesso**, verifique se está *Bloqueado* (5 senhas erradas → 15 min; botão *Desbloquear*), *Inativo*, ou se esqueceu a senha (*Redefinir senha* gera senha provisória). Perdeu o celular do 2FA: *Remover 2FA*. Se o usuário acessa várias empresas, a redefinição precisa ser feita pelo suporte diretamente no banco, com registro do chamado.
- **Todos:** confira o health check e se o `SESSION_SECRET` foi alterado (alterar o segredo invalida todas as sessões e exige reconfigurar o 2FA de todos).
- **Suspeita de ataque de senha:** muitos `429`/`ACCOUNT_LOCKED` nos logs. Bloqueie os IPs no firewall/WAF; os bloqueios por conta já contêm a tentativa.

### Conta comprometida

1. Em **Usuários e acesso**: *Desativar* o usuário (encerra todas as sessões dele na empresa).
2. Se exclusivo da empresa: *Redefinir senha* e *Remover 2FA*; reative quando a pessoa confirmar a identidade e cadastrar novo 2FA.
3. Em **Auditoria**, filtre pelo usuário e período para levantar o que foi feito; estorne operações indevidas (os estornos ficam registrados).

### Pagamento ou recebimento lançado errado

Nada é apagado. Use *Estornar* na liquidação (exige justificativa); o título volta a aberto e a conta recebe o movimento compensatório. Se o lançamento já foi conciliado com o extrato, desfaça a conciliação antes. Transferências têm estorno próprio em **Contas e transferências**.

### Fechamento de caixa consolidado com erro

Um usuário com a permissão de reabertura usa *Reabrir auditado* (justificativa obrigatória), corrige e consolida novamente. Todo o histórico fica no fechamento.

### Divergência entre saldo do sistema e banco

Em **Conciliação**, importe o OFX do período; o cartão "Diferença na data do extrato" mostra a divergência. Linhas pendentes sem par geralmente são tarifas ou rendimentos (use *Lançar ajuste*); lançamentos do sistema sem extrato são pagamentos registrados mas não compensados, ou lançados na conta errada.

## Retenção de dados e privacidade (LGPD)

| Dado | Retenção | Observação |
| --- | --- | --- |
| Lançamentos financeiros, títulos, conciliações | Mínimo de 5 anos (prazo fiscal) | Nunca excluídos pela aplicação; estornos preservam o original |
| Trilha de auditoria | Mínimo de 5 anos | Imutável pela aplicação |
| Sessões | Removidas 30 dias após expirar ou ser revogada | Rotina automática na API; login/logout permanecem na auditoria |
| Usuários desligados | Desativar, não excluir | A identidade é necessária para a autoria dos lançamentos |
| Backups | 35 dias (diários) e 12 meses (mensais) | Armazenamento cifrado e com acesso restrito |

Dados pessoais tratados: nome e e-mail de usuários, IP e navegador das sessões, nome e CPF/CNPJ de clientes, fornecedores e agentes. Pedidos de titulares devem ser atendidos por anonimização dos campos pessoais (não exclusão dos lançamentos), registrada em chamado.

## Revisões periódicas

- **Mensal:** teste de restauração; revisão dos usuários ativos e papéis (desligar quem saiu); conferir quem ainda não ativou 2FA.
- **A cada versão:** CI verde; backup antes de migrar; roteiro de homologação para mudanças em regras financeiras.
- **Semestral:** atualização de dependências e imagens base (`npm audit`, `docker pull`); revisão de segurança dos endpoints novos.
