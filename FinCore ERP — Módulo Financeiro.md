# FinCore ERP — Módulo Financeiro

> Documento histórico do protótipo. A interface atualmente fica em `frontend/src/prototype/` e mostra dados exclusivamente demonstrativos; a aplicação não usa mais `localStorage` como persistência financeira. Para executar a fundação web, consulte o [README.md](./README.md).

Protótipo desktop local do FinCore ERP, construído em TypeScript strict + React + Vite. A interface foi desenhada para funcionar como um aplicativo financeiro de desktop no computador conectado, sem dependência de backend externo para a demonstração.

## Executar

```bash
cd /home/ubuntu/fincore-erp
npm install
npm run dev -- --host 0.0.0.0
```

Para gerar a build de produção:

```bash
npm run build
npm run preview
```

## Entregue nesta versão

- Dashboard executivo com saldo, contas a pagar/receber, resultado e fluxo realizado vs. previsto.
- Contas a pagar e contas a receber com busca, status, vencimentos, saldo residual e baixa total.
- Cadastro de novo título com direção financeira, parceiro, competência e vencimento.
- Cálculo monetário com `Decimal.js` na baixa e persistência local em centavos representados por números decimais, evitando cálculos de ponto flutuante no fluxo de negócio.
- Fluxo de caixa projetado com entradas, saídas e geração de caixa.
- Conciliação bancária com extrato OFX simulado, FITID/idempotência indicada e sugestões de matching por valor/data.
- DRE simplificado por competência com margem e indicadores gerenciais.
- Cadastros base: plano de contas, centros de custo, contas financeiras e parceiros.
- Configuração de fechamento financeiro, bloqueio visual de baixa em período fechado e indicação de auditoria imutável.
- Persistência local dos lançamentos em `localStorage` para permitir uso imediato e demonstração do fluxo sem banco configurado.

## Evolução para produção

A camada visual está pronta para ser conectada ao modular monolith recomendado: NestJS + Prisma + PostgreSQL `DECIMAL(15,2)` + Redis/BullMQ. Os pontos de integração naturais são `Entry`, `Settlement`, `AccountTransaction` e `AuditLog`; o protótipo deliberadamente não finge persistência transacional de produção.
