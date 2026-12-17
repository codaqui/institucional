<!-- AGENT-INDEX
purpose: Inventário operacional dos tratamentos de dados pessoais da Codaqui — dados, finalidade, acesso, compartilhamento e retenção.
audience: DPO/canal de privacidade, diretoria, mantenedores e revisão jurídica.
status: baseline Fase 2; requer revisão humana antes da publicação em produção.
sections:
  - Titulares e dados
  - Compartilhamento com operadores
  - Retenção e visibilidade
  - Direitos e canal
related-docs:
  - docs/modules/privacy/README.md — regras de atualização e gates
  - docs/adrs/013-hour-ledger.md — horas, guests, declarações e badges
  - frontend/src/pages/sobre/privacidade.astro — versão pública
agent-protocol:
  - Atualizar esta tabela junto de qualquer mudança de coleta, snapshot ou retenção.
  - Usar dados sintéticos em exemplos; nunca incluir segredos ou PII real.
-->

# Inventário de tratamentos

## Titulares e dados

| Titular | Dados/fonte | Finalidade | Acesso/compartilhamento | Retenção |
|---|---|---|---|---|
| Visitante | Página, dispositivo, país e IP mascarado pelo Google Analytics | Medição e melhoria do site | Google Analytics | Conforme política da Google; não usado para publicidade |
| Membro | GitHub ID, handle, nome, avatar, e-mail e e-mails verificados | OAuth, conta e correspondência de inscrições; somente e-mails verificados vinculam guests | GitHub; banco Codaqui | Enquanto a conta estiver ativa ou houver obrigação legal |
| Membro | Bio, LinkedIn, roles, designations, entrada e histórico | Perfil público e representações | Visitantes, conforme `profileVisibility` | Preferência editável em Meus dados; histórico governança permanente |
| Membro | Doações, assinaturas, SortCoins, eventos e certificados | Apoio, clube, participação e prestação de contas | Stripe e banco Codaqui; exposição pública configurável em Meus dados | Registros financeiros conforme obrigação legal; históricos públicos configuráveis |
| Membro | Chave PIX informada no pedido de reembolso (e-mail, telefone, CPF, CNPJ ou chave aleatória) | Devolução do valor de reembolso aprovado | Banco Codaqui; somente a fila de revisão de reembolsos (`finance-analyzer` e `admin`). Fora da listagem do próprio membro, da página pública do reembolso, de snapshots, da exportação, da auditoria e de notificações | Enquanto a solicitação existir; sem rotina de expiração nesta fase. Solicitações anteriores ao campo ficam sem chave |
| Membro | Atividades, horas, aprovadores e declarações com código | Reconhecimento de contribuição, extrato e verificação | Banco Codaqui; total/extrato públicos somente com `hours=true`; verificação sem nome | Sem rotina de expiração nesta fase; declaração preserva o snapshot emitido e não tem prazo de validade |
| Membro | Nome, handle, ano de entrada e total de horas permitidos | Selo SVG opcional para README/sites | `static/badges/<handle>.svg`, somente com `badge=true`; ano/horas têm chaves próprias | Arquivo criado, atualizado ou removido no próximo sync e build; diretório preservado se a API falhar |
| Membro mentor | Datas e horários de indisponibilidade e motivo opcional em texto livre | Deixar de oferecer sessões de mentoria no período, sem alterar a disponibilidade semanal | Banco Codaqui; período e motivo visíveis somente ao próprio mentor; a página pública recebe apenas os horários livres | Sem rotina de expiração nesta fase; o mentor edita ou remove quando quiser, os registros saem na exportação de Meus dados e são apagados com o perfil de mentor |
| Candidato/embaixador de IES | Motivação, designation, IES, validade, nome, handle e avatar | Seleção, posse e representação no Codaqui Universitário | Motivação/candidaturas: próprio membro e gestor/admin; posse pública somente com nome, handle, avatar e validade | Histórico de governança permanente; snapshot contém somente posse ativa e válida, sem motivação ou e-mail |
| Mentorando convidado | Nome, e-mail, tema, consentimento, sessão e desafio Turnstile | Agendamento, comunicação, cancelamento, avaliação e prevenção de abuso | Cloudflare Turnstile, SMTP/Google e banco Codaqui; acompanhamento por token; snapshot somente com agregados, sem PII | Cron diário anonimiza nome/e-mail após 365 dias somente se não houver membro vinculado; sessões vinculadas ficam fora do job |
| Mentorando membro | Sessões vinculadas, resumo público do mentor, horário, temas, status, cancelamento e avaliação | Solicitação e acompanhamento em Minhas mentorias | Somente o titular autenticado pelas rotas `sessions/mine`; resposta sem token, e-mail ou IDs internos; vínculo retroativo somente por e-mail GitHub verificado | Sem nova retenção; sessões vinculadas ficam fora do job de anonimização de convidados |
| Empresa/PJ | CNPJ, responsável, assinatura e comprovantes | Gestão de apoio e transparência | Stripe, banco Codaqui e serviço externo de comprovantes | Obrigação legal e histórico empresarial |
| Empresa Aliada | Critério de engajamento, evidência, notas de validação, aprovador e validade | Due diligence e selo anual | Admin e banco Codaqui; badge público somente com nome/tier/validade, nunca evidência ou notas | Evidência/notas seguem retenção interna; badge removido no próximo sync após expiração ou downgrade |
| Palestrante C4P | Nome, e-mail, telefone e LinkedIn (opcionais), proposta (título, resumo, trilha, nível, bio), origem (formulário público ou importação CSV) e consentimento com timestamp | Submissão, curadoria e comunicação do resultado | Organizadores/avaliadores da campanha (notas e comentários restritos à curadoria, nunca públicos); resultado público somente com opt-in da campanha e apenas título, palestrante, trilha e nível das selecionadas; snapshot público sem e-mail nem notas | Sem rotina automática de expiração nesta fase; remoção sob solicitação via contato@codaqui.dev; submissão protegida por Cloudflare Turnstile |
| Participante de evento | Nome, e-mail, ingresso, presença, concessão e certificado | Inscrição, check-in, concessão independente, emissão e verificação | Banco Codaqui; certificado por código, salvo ocultação pelo membro vinculado | Histórico do evento e verificação pública configurável |
| Solicitante de convite de certificado | IDs de inscrição/membro, batch, estado, tentativas e erro técnico | Fila assíncrona, progresso e retry de convites | Somente admin ou o próprio solicitante; a fila não duplica nome, e-mail, token ou template | Jobs seguem a retenção operacional aplicável; cada tentativa continua em `email_logs` por até 365 dias |
| Destinatário de campanha de e-mail | Nome, e-mail, membro opcional, `marketingEmailOptIn`, hash do token de descadastro e status da fila (`email_campaign_recipients`, `email_suppressions`) | Comunicação institucional transacional ou promocional segmentada, fila persistente e descadastro sem login (`/descadastro`) | SMTP/Google e banco Codaqui; leitura de campanhas/logs restrita a `admin` e `finance-analyzer` (com ocultação de `name`/`email`/`emailNormalized` em recipients e redação de `to` nos logs para `finance-analyzer`, enquanto `/campaigns/suppressions` é exclusivo de `admin`); sem pixels de abertura ou rastreamento de cliques | Cron diário (`02:50`) anonimiza `email`, `name`, `emailNormalized` e `unsubscribeTokenHash` em `email_campaign_recipients` após 365 dias, preservando contagens agregadas; `email_suppressions` permanecem enquanto necessário para respeitar a revogação |
| Convidado de evento | Nome, e-mail, consentimento, presença e convite de certificado | Inscrição sem conta, confirmação, lembrete, QR, check-in e aceite de certificado pendente | Cloudflare Turnstile, banco Codaqui e SMTP; projeção pública tem e-mail mascarado; convites são transacionais, sem open tracking | Cron diário anonimiza nome/e-mail de guests sem conta quando o evento próprio ou a ativação externa tem início há mais de 365 dias; token, consentimento, concessão e presença preservados |

## Compartilhamento com operadores

- **GitHub:** OAuth, e-mails verificados, avatar, comentários Giscus e Discussions públicas.
- **Stripe:** checkout, cobrança, assinatura, reembolso e conciliação financeira.
- **Google:** Analytics, SMTP/Gmail e links externos de comprovantes quando escolhidos pela equipe.
- **Cloudflare:** hospedagem, proxy, Turnstile e metadados técnicos de requisição; tokens Turnstile não são persistidos pela Codaqui, somente hash temporário anti-reuso.
- **Dropbox, OneDrive, Imgur:** somente quando uma URL de comprovante é escolhida pela equipe; o backend não faz upload.

## Retenção e visibilidade

- Sessão JWT: até 7 dias; handoff OAuth: até 2 minutos.
- `email_logs`: até 365 dias; e-mails sem SMTP ficam `skipped`, não `failed`.
- `email_campaign_recipients` e `email_suppressions`: o cron das 02:50 anonimiza `email`, `name`, `emailNormalized` e `unsubscribeTokenHash` de destinatários criados há mais de 365 dias, preservando contagens e histórico de status; supressões (`email_suppressions`) permanecem enquanto necessário para respeitar o opt-out promocional ou bloqueio técnico. Reativação promocional exige ação autenticada do próprio titular em Meus dados (`confirmReactivation: true`).
- Logs operacionais de auditoria: 30 dias por padrão, configurável 7–365 dias.
- Logs de governança e designations: permanentes, sem IP.
- Ledger financeiro: preservado conforme obrigação legal e necessidade de prestação de contas. `hour_ledger` é separada e não contém valores financeiros.
- `hour_ledger` e `hour_statements`: sem rotina de expiração implementada. A verificação de uma declaração deixa de revelar período/total se o membro estiver inativo ou ocultar horas; não há data de validade no documento.
- Guests sem vínculo: o cron das 03:00 compara `managed_events.startAt` e `external_event_activations.startAt` com 365 dias e anonimiza somente nome/e-mail ainda presentes. Guests vinculados não entram nesse job; concessão, presença, consentimento e tokens permanecem.
- Mentorandos sem membro vinculado: o cron das 03:30 anonimiza nome/e-mail após 365 dias usando identificadores reservados `@anon.invalid`; sessões vinculadas não entram no job e horas/status/datas permanecem.
- `profileVisibility`: até edição pelo membro; alterações de visibilidade geram audit de governança. E-mail nunca é público.
- Aba Meus dados mostra fonte e finalidade e permite ocultar campos do perfil público após refresh/build aplicável. Horas e timeline consultam a API ao vivo; o HTML inicial da vanity page segue o build.
- Badges: `badge=false` oculta a área no perfil e remove o SVG no próximo sync válido; `hours=false` retira somente as horas e `memberSince=false` retira somente o ano. O primeiro sync deve terminar antes da publicação do frontend; depois, alterações dependem do workflow diário/dispatch e do build seguinte. Um SVG ausente fica oculto, sem fallback com dados alternativos.
- Exportação do titular: JSON gerado sob demanda, sem arquivo persistido; o audit operacional registra apenas metadados e segue a retenção configurada.
- Solicitações de exclusão: `account_deletion_requests` preserva membro, status, datas, revisor e nota como histórico de governança. Solicitar não exclui nem desativa; a diretoria executa o offboarding e conclui o pedido separadamente.

## Direitos e canal

Titulares podem solicitar confirmação/acesso, correção, portabilidade, eliminação quando cabível, informação sobre compartilhamento e revogação de consentimento por **contato@codaqui.dev**, assunto **LGPD — Direitos do Titular**. Também podem reclamar à ANPD. Não vendemos, alugamos nem cedemos dados pessoais a terceiros.
