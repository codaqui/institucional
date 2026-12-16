<!-- AGENT-INDEX
purpose: Reconciliar o ledger de produção com o extrato Stone completo, taxas Stripe e saldo histórico do Open Collective.
audience: AI agents, maintainers
status: implementado e verificado localmente em develop; produção pendente da migration
sections:
  - Contexto
  - Escopo
  - Abordagens
  - Desenho escolhido
  - Reversão e verificação
related-docs:
  - ../../../backend/src/migrations/1775163746253-Migration002_20260406.ts
  - ../../../backend/src/stripe/stripe.service.ts
  - ../../../backend/src/vendors/vendors.service.ts
-->

# Reconciliação financeira por migration — desenho

## Contexto

O dump de produção e o extrato Stone de 2022 a 2026 mostram receitas, pagamentos, tarifas e divergências históricas ainda não refletidos corretamente no ledger. O objetivo é uma migração única, retroativa, transacional e idempotente que faça o caixa virtual convergir com os documentos sem duplicar doações ou receitas.

## Escopo

- Cadastrar DB1 Labs, Four Pixel, Meetup, Stone e contrapartes necessárias aos recebimentos, com documentos públicos confirmados; Meetup não possui CNPJ brasileiro identificado e ficará sem documento.
- Lançar DB1 (R$ 7.500,00), Four Pixel (duas vezes R$ 3.753,33 e R$ 600,00) como receitas brutas da DevParaná.
- Lançar uma tarifa de R$ 1,99 por boleto para Stone na data bancária. Corrigir o recebimento ECR de R$ 2.498,01 para R$ 2.500,00 e criar sua tarifa separada.
- Registrar individualmente os 27 Pix da TI Social de 19 a 30/11/2026, total de R$ 1.170,00. O nome do pagador vai na descrição; documentos mascarados não serão armazenados. Um fornecedor agregador de doadores Pix evita cadastros públicos incompletos de pessoas físicas.
- Criar retroativamente os pagamentos D4Sign de 11/07 e 11/12, Aurum de 10/12 e Meetup de 12/12.
- Corrigir os registros originais e suas transações: Aurum 11/04 para R$ 255,24; reembolso Everton para R$ 127,12; coffee para R$ 159,54; reembolso de R$ 178,00 para R$ 178,15, fechando o pagamento agregado Nestor de R$ 509,15; D4Sign outubro/novembro para R$ 79,80. O extrato não divide os R$ 0,15 entre os três reembolsos, portanto a alocação ao último item afeta apenas sua atribuição individual.
- Consultar o Stripe em modo somente leitura e lançar as taxas reais das 17 doações identificadas, usando `stripe-fee:<balanceTransactionId>`, a conta Stripe Fees existente, a conta de destino da doação e a data da balance transaction. Taxas inexistentes ou zero não geram lançamento.
- Classificar os pequenos créditos Stone como rendimentos e o Pix de R$ 0,01 como recebimento identificado.
- Criar a conta externa `Investimento: CDB Stone Pagamentos` e lançar R$ 311,38 como rendimento no tesouro geral na data do seed Open Collective, conforme escolha do usuário.

## Abordagens

- **Escolhida: migration de correção dos registros originais.** Atualiza entidade e transação correspondente na mesma migration e insere os movimentos ausentes com IDs e referências determinísticas. Produz o histórico desejado diretamente e evita lançamentos manuais.
- **Estornos e novos lançamentos.** Preservaria os valores originais como eventos adicionais, mas criaria ruído e exigiria reversões para correções de centavos. O usuário escolheu ajuste direto por migration.
- **Lançamentos pela API/admin.** Manteria o fluxo operacional, mas não aceita retroatividade em todos os campos e seria mais sujeito a duplicidade e erro manual.

## Desenho escolhido

Uma migration posterior à `Migration061` executará todas as escritas em uma única transação do TypeORM. Contas e fornecedores serão localizados por `projectKey`/documento ou criados com UUID determinístico. Entidades e transações usarão UUIDs fixos e `referenceId` único derivado do identificador bancário ou Stripe. `ON CONFLICT`/guardas equivalentes impedirão duplicação; atualizações só ocorrerão quando o valor anterior esperado ainda estiver presente.

O registro administrativo usará o membro administrador já identificado no dump. Datas de ocorrência e criação dos novos registros usarão os timestamps bancários; taxas Stripe usarão o timestamp da balance transaction. Nenhuma chave ou segredo será persistido no repositório ou na migration.

## Reversão e verificação

O `down` remove somente registros criados pela migration e restaura os valores anteriores das correções. As correções aceitam o valor original ou o valor já reconciliado; qualquer outra divergência aborta sem sobrescrever dados.

A execução em dois dumps restaurados e descartáveis confirmou idempotência, integridade entre entidades e ledger e saldo virtual final de **R$ 25.283,95**. O banco terminava em R$ 25.016,88, deixando o virtual R$ 267,07 acima; esse residual permanece associado aos saldos/repasses Stripe e ao histórico, sem novo ajuste automático. O build e a suíte completa passaram, com 160 suítes e 2.045 testes; a integração PostgreSQL também passou sem `forceExit`.
