# Financial Reconciliation Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reconciliar o dump de produção ao extrato Stone e às taxas Stripe com uma migration retroativa, idempotente e reversível.

**Architecture:** Um módulo de dados contém os movimentos confirmados e as taxas Stripe consultadas em modo leitura. A `Migration062` aplica contas, fornecedores, entidades e ledger em uma transação; testes unitários e PostgreSQL descartável verificam integridade, idempotência e reversão.

**Tech Stack:** TypeScript, TypeORM, PostgreSQL, Stripe SDK existente, Jest.

**Spec:** `docs/superpowers/specs/2026-12-16-financial-reconciliation-migration-design.md`

## Global Constraints

- Não persistir `AGENT_API_KEY`, outras chaves, documentos mascarados ou segredos.
- Preservar `referenceId` único e a associação entre entidades financeiras e transações.
- Receitas de boletos são brutas; cada tarifa Stone de R$ 1,99 é um pagamento separado na data bancária.
- Doações e repasses Stripe/Asaas já existentes não serão recriados.
- A diferença Open Collective de R$ 311,38 será rendimento no tesouro geral, com origem na conta externa CDB Stone.
- Usar UUIDs e referências determinísticas; o `down` reverte apenas esta migration.

## Review Focus

- Reexecução parcial ou repetida: não pode duplicar contas, fornecedores ou movimentos; teste de dupla execução na Task 3.
- Doação reembolsada ou balance transaction sem taxa: não pode criar taxa zero ou receita nova; teste na Task 1.
- Correção em banco já alterado: update condicionado ao valor original, sem sobrescrever mudanças posteriores; teste na Task 3.
- Datas locais do banco versus UTC do Stripe: preservar timestamps de origem; teste na Task 3.
- Entidade sem transação correspondente ou valor divergente: validação por `referenceId` e saldos na Task 3.

---

### Task 1: Dados confirmados da reconciliação

**Files:**
- Create: `backend/src/migrations/financial-reconciliation-2026.data.ts`
- Test: `backend/src/ledger/financial-reconciliation-2026.data.spec.ts`

**Interfaces:**
- Produces: constantes tipadas para contas, fornecedores, receitas, pagamentos, correções e `missingStripeFees: Array<{ paymentIntentId: string; balanceTransactionId: string; chargeId: string; feeCents: number; createdAt: string }>`.

- [ ] **Step 1: Escrever o teste de completude dos dados**

Verificar 4 receitas novas de boletos (R$ 15.606,66 brutos), 5 tarifas Stone, 27 Pix TI Social (R$ 1.170,00), 4 pagamentos ausentes (R$ 1.413,79), 5 correções, 17 PaymentIntents avaliados e unicidade das referências/UUIDs. Taxas positivas devem ter `balanceTransactionId`, `chargeId`, `feeCents > 0` e timestamp ISO; ausências devem ser explícitas.

- [ ] **Step 2: Rodar o teste e confirmar falha**

Run: `cd backend && npx jest src/ledger/financial-reconciliation-2026.data.spec.ts --runInBand`
Expected: FAIL porque o módulo de dados ainda não existe.

- [ ] **Step 3: Consultar as 17 cobranças no Stripe sem escritas**

Usar o SDK Stripe existente e `AGENT_API_KEY` apenas no ambiente do processo. Recuperar cada PaymentIntent com `latest_charge.balance_transaction` expandido; salvar somente IDs, taxa e timestamps no módulo de dados. Não imprimir nem persistir a chave. Se uma cobrança não estiver disponível, interromper a implementação e informar o item bloqueado.

- [ ] **Step 4: Preencher o módulo com os dados do extrato e Stripe**

Incluir DB1 `48360293000144`, Four Pixel `33269419000100`, Stone `16501555000157`, Meetup sem CNPJ e os websites oficiais. Registrar todas as datas, valores, descrições e IDs bancários definidos no desenho, incluindo ECR bruto, pequenos rendimentos, Pix de R$ 0,01 e rendimento CDB de R$ 311,38.

- [ ] **Step 5: Rodar o teste e confirmar sucesso**

Run: `cd backend && npx jest src/ledger/financial-reconciliation-2026.data.spec.ts --runInBand`
Expected: PASS.

---

### Task 2: Migration retroativa e correções

**Files:**
- Create: `backend/src/migrations/1796600000000-Migration062_FinancialReconciliation2026.ts`
- Test: `backend/src/ledger/financial-reconciliation-2026.migration.spec.ts`
- Uses: `backend/src/migrations/financial-reconciliation-2026.data.ts`

**Interfaces:**
- Produces: `Migration062FinancialReconciliation20261796600000000 implements MigrationInterface`, com `up(queryRunner)` e `down(queryRunner)`.

- [ ] **Step 1: Escrever testes unitários da migration**

Cobrir criação/lookup de contas e fornecedores, inserts de entidades e ledger, updates condicionados aos valores antigos, origem/destino das taxas Stripe e rendimento CDB, referências determinísticas e presença do `down`.

- [ ] **Step 2: Rodar os testes e confirmar falha**

Run: `cd backend && npx jest src/ledger/financial-reconciliation-2026.migration.spec.ts --runInBand`
Expected: FAIL porque a migration não existe.

- [ ] **Step 3: Implementar `up`**

Executar helpers locais tipados para garantir contas/fornecedores, inserir receitas/pagamentos com entidade e transação no mesmo `QueryRunner`, corrigir pares originais por IDs conhecidos e inserir taxas Stripe pelo `paymentIntentId` original. Usar o membro administrador existente no dump como registrante. Todos os inserts terão UUID fixo e guardas de existência.

- [ ] **Step 4: Implementar `down`**

Excluir apenas UUIDs/referências criados pela migration e restaurar os cinco pares corrigidos aos valores anteriores, também de forma condicionada ao valor reconciliado.

- [ ] **Step 5: Rodar os testes e confirmar sucesso**

Run: `cd backend && npx jest src/ledger/financial-reconciliation-2026.migration.spec.ts --runInBand`
Expected: PASS.

---

### Task 3: Verificação PostgreSQL e saldo final

**Files:**
- Test: `backend/src/ledger/financial-reconciliation-2026.migration.integration.spec.ts`
- Modify only if behavior changes: `docs/superpowers/specs/2026-12-16-financial-reconciliation-migration-design.md`

**Interfaces:**
- Consumes: `Migration062FinancialReconciliation20261796600000000` e os dados da Task 1.

- [ ] **Step 1: Escrever teste PostgreSQL descartável**

Com `TEST_POSTGRES_URL`, criar schema temporário com as tabelas envolvidas e fixtures mínimas das contas, doações e registros originais. Executar `up`, verificar contagens, valores, datas, associação entidade/ledger e saldos; executar `up` novamente e exigir o mesmo estado. Alterar um valor original antes de uma nova execução e confirmar que a migration aborta sem sobrescrevê-lo. Executar `down` e comparar o estado ao snapshot anterior.

- [ ] **Step 2: Rodar o teste de integração**

Run: `cd backend && TEST_POSTGRES_URL="$TEST_POSTGRES_URL" npx jest src/ledger/financial-reconciliation-2026.migration.integration.spec.ts --runInBand`
Expected: PASS; sem `TEST_POSTGRES_URL`, informar que o teste PostgreSQL ficou bloqueado e providenciar banco descartável antes de concluir.

- [ ] **Step 3: Validar sobre o dump real em banco descartável**

Restaurar o dump sem tocar no banco de desenvolvimento, executar somente a Migration062 e conferir: 4 boletos novos + ECR bruto, 5 tarifas Stone, 27 Pix TI Social, 4 pagamentos ausentes, 5 correções, todas as taxas Stripe positivas e rendimento CDB. Recalcular os saldos das carteiras e apresentar o total final e o residual contra R$ 25.016,88; investigar qualquer diferença além dos saldos Stripe ainda não pagos documentados.

- [ ] **Step 4: Rodar gates do backend**

Run: `cd backend && npm run build && npx jest --silent`
Expected: build e todos os testes PASS.

- [ ] **Step 5: Revisar artefatos**

Conferir `git status`, remover dumps restaurados, caches e saídas temporárias criados durante a verificação. Não incluir segredos, CSVs ou dados pessoais novos no commit.
