import type { ActionTag, InstrumentRule, ParticipantTag } from "./types";

export type { ActionTag, InstrumentRule, ParticipantTag } from "./types";

export const actionTagOptions: ReadonlyArray<{ value: ActionTag; label: string }> = [
  { value: "pesquisa", label: "Pesquisa, ciência e estudos" },
  { value: "inovacao", label: "Inovação, testes e tecnologia" },
  { value: "formacao", label: "Ensino, formação e capacitação" },
  { value: "servico", label: "Serviços e atendimento à população" },
  { value: "cultura", label: "Cultura, arte e manifestações culturais" },
  { value: "voluntariado", label: "Voluntariado e ação comunitária" },
  { value: "ambiental", label: "Meio ambiente e preservação de áreas" },
  { value: "obra", label: "Obras, construção e reformas" },
  { value: "aquisicao", label: "Compras, materiais e equipamentos" },
  { value: "imovel", label: "Compra, aluguel ou uso de imóveis e terrenos" },
  { value: "gestao", label: "Gestão, planejamento e melhoria da administração" },
];

export const participantTagOptions: ReadonlyArray<{ value: ParticipantTag; label: string }> = [
  { value: "pessoa-fisica", label: "Pessoas físicas, moradores e profissionais autônomos" },
  { value: "estudante", label: "Estudantes e alunos" },
  { value: "pesquisador", label: "Pesquisadores, especialistas e inventores" },
  { value: "servidor-publico", label: "Servidores e empregados públicos do Município" },
  { value: "artista", label: "Artistas, mestres da cultura e agentes culturais" },
  { value: "voluntario", label: "Voluntários" },
  { value: "empresa", label: "Empresas e startups" },
  { value: "microempresa", label: "Microempreendedores (MEI), micro e pequenas empresas" },
  { value: "osc", label: "Organizações da sociedade civil, associações e fundações sem fins lucrativos" },
  { value: "cooperativa", label: "Cooperativas e grupos familiares ou comunitários" },
  { value: "instituicao-cientifica", label: "Instituições científicas, universidades e fundações de apoio" },
  { value: "proprietario", label: "Proprietários de imóveis particulares" },
];

export const actionTagLabels: Record<ActionTag, string> = Object.fromEntries(
  actionTagOptions.map((option) => [option.value, option.label]),
) as Record<ActionTag, string>;

export const participantTagLabels: Record<ParticipantTag, string> = Object.fromEntries(
  participantTagOptions.map((option) => [option.value, option.label]),
) as Record<ParticipantTag, string>;

export const instrumentRules: InstrumentRule[] = [
  {
    instrumentId: "q1-auxilio-pesquisa",
    questionNumber: 1,
    actionTags: ["pesquisa", "inovacao"],
    participantTags: ["instituicao-cientifica", "pesquisador"],
  },
  {
    instrumentId: "q2-bolsa-inovacao",
    questionNumber: 2,
    actionTags: ["pesquisa", "formacao", "inovacao"],
    participantTags: ["pessoa-fisica", "estudante", "pesquisador", "servidor-publico"],
  },
  {
    instrumentId: "q3-fundacao-apoio",
    questionNumber: 3,
    actionTags: ["pesquisa", "formacao", "inovacao"],
    participantTags: ["instituicao-cientifica", "osc"],
  },
  {
    instrumentId: "q4-adicional-variavel",
    questionNumber: 4,
    actionTags: ["servico", "pesquisa"],
    participantTags: ["servidor-publico"],
  },
  {
    instrumentId: "q5-participacao-criador",
    questionNumber: 5,
    actionTags: ["pesquisa", "inovacao"],
    participantTags: ["pesquisador", "pessoa-fisica", "estudante"],
  },
  {
    instrumentId: "q6-pesquisador-temporario",
    questionNumber: 6,
    actionTags: ["pesquisa", "inovacao"],
    participantTags: ["pesquisador", "pessoa-fisica"],
  },
  {
    instrumentId: "q7-subvencao",
    questionNumber: 7,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["empresa", "osc"],
  },
  {
    instrumentId: "q8-bonus",
    questionNumber: 8,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["empresa", "microempresa"],
  },
  {
    instrumentId: "q9-financiamento",
    questionNumber: 9,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["empresa", "osc"],
  },
  {
    instrumentId: "q10-participacao-societaria",
    questionNumber: 10,
    actionTags: ["inovacao"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q11-encomenda-tecnologica",
    questionNumber: 11,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["empresa", "instituicao-cientifica", "osc"],
  },
  {
    instrumentId: "q12-solucao-inovadora-teste",
    questionNumber: 12,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["pessoa-fisica", "empresa"],
  },
  {
    instrumentId: "q13-solucao-inovadora-compra",
    questionNumber: 13,
    actionTags: ["aquisicao", "inovacao"],
    participantTags: ["empresa", "pessoa-fisica"],
  },
  {
    instrumentId: "q14-inventor-independente",
    questionNumber: 14,
    actionTags: ["inovacao", "pesquisa"],
    participantTags: ["pesquisador", "pessoa-fisica"],
  },
  {
    instrumentId: "q15-credenciamento-pessoas-fisicas",
    questionNumber: 15,
    actionTags: ["servico"],
    participantTags: ["pessoa-fisica"],
  },
  {
    instrumentId: "q16-credenciamento-votacao",
    questionNumber: 16,
    actionTags: ["servico"],
    participantTags: ["pessoa-fisica"],
  },
  {
    instrumentId: "q17-credenciamento-empresas",
    questionNumber: 17,
    actionTags: ["servico"],
    participantTags: ["empresa", "microempresa", "cooperativa"],
  },
  {
    instrumentId: "q18-ambiental-imovel-publico",
    questionNumber: 18,
    actionTags: ["ambiental"],
    participantTags: ["pessoa-fisica", "cooperativa", "osc"],
  },
  {
    instrumentId: "q19-ambiental-imovel-privado",
    questionNumber: 19,
    actionTags: ["ambiental"],
    participantTags: ["proprietario", "pessoa-fisica", "cooperativa", "osc"],
  },
  {
    instrumentId: "q20-execucao-cultural",
    questionNumber: 20,
    actionTags: ["cultura"],
    participantTags: ["artista", "osc", "pessoa-fisica", "microempresa", "empresa"],
  },
  {
    instrumentId: "q21-premiacao-cultural",
    questionNumber: 21,
    actionTags: ["cultura"],
    participantTags: ["artista", "osc", "pessoa-fisica", "microempresa", "empresa"],
  },
  {
    instrumentId: "q22-bolsa-cultural",
    questionNumber: 22,
    actionTags: ["cultura", "formacao"],
    participantTags: ["artista", "osc", "pessoa-fisica", "microempresa", "empresa"],
  },
  {
    instrumentId: "q23-artista-consagrado",
    questionNumber: 23,
    actionTags: ["cultura"],
    participantTags: ["artista"],
  },
  {
    instrumentId: "q24-colaboracao",
    questionNumber: 24,
    actionTags: ["servico", "formacao", "cultura", "voluntariado"],
    participantTags: ["osc", "cooperativa"],
  },
  {
    instrumentId: "q25-servico-voluntario",
    questionNumber: 25,
    actionTags: ["voluntariado", "servico"],
    participantTags: ["voluntario", "pessoa-fisica"],
  },
  {
    instrumentId: "q26-compra-locacao-imovel",
    questionNumber: 26,
    actionTags: ["imovel"],
    participantTags: ["proprietario"],
  },
  {
    instrumentId: "q27-desapropriacao-utilidade",
    questionNumber: 27,
    actionTags: ["imovel"],
    participantTags: ["proprietario"],
  },
  {
    instrumentId: "q28-desapropriacao-interesse-social",
    questionNumber: 28,
    actionTags: ["imovel"],
    participantTags: ["proprietario"],
  },
  {
    instrumentId: "q29-direito-real-uso",
    questionNumber: 29,
    actionTags: ["imovel"],
    participantTags: ["osc", "cooperativa", "pessoa-fisica", "empresa"],
  },
  {
    instrumentId: "q54-concurso-arquitetura",
    questionNumber: 54,
    actionTags: ["obra"],
    participantTags: ["pessoa-fisica", "empresa"],
  },
  {
    instrumentId: "q55-contratacao-integrada",
    questionNumber: 55,
    actionTags: ["obra"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q56-contratacao-semi-integrada",
    questionNumber: 56,
    actionTags: ["obra"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q57-ppp",
    questionNumber: 57,
    actionTags: ["obra", "servico"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q58-concessao-servico-publico",
    questionNumber: 58,
    actionTags: ["servico", "obra"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q59-contrato-eficiencia",
    questionNumber: 59,
    actionTags: ["servico", "gestao"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q60-concurso-tecnico-cientifico",
    questionNumber: 60,
    actionTags: ["pesquisa"],
    participantTags: ["pessoa-fisica", "pesquisador", "estudante"],
  },
  {
    instrumentId: "q61-concurso-artistico",
    questionNumber: 61,
    actionTags: ["cultura"],
    participantTags: ["artista"],
  },
  {
    instrumentId: "q62-concurso-moradores",
    questionNumber: 62,
    actionTags: ["voluntariado"],
    participantTags: ["pessoa-fisica"],
  },
  {
    instrumentId: "q63-contrato-licitacao",
    questionNumber: 63,
    actionTags: ["aquisicao", "servico", "obra"],
    participantTags: ["empresa", "pessoa-fisica", "microempresa"],
  },
  {
    instrumentId: "q64-licitacao-exclusiva-me-epp",
    questionNumber: 64,
    actionTags: ["aquisicao", "servico"],
    participantTags: ["microempresa"],
  },
  {
    instrumentId: "q65-cota-reservada-me-epp",
    questionNumber: 65,
    actionTags: ["aquisicao"],
    participantTags: ["microempresa"],
  },
  {
    instrumentId: "q66-registro-precos",
    questionNumber: 66,
    actionTags: ["aquisicao"],
    participantTags: ["empresa", "microempresa", "pessoa-fisica"],
  },
  {
    instrumentId: "q67-fornecedor-exclusivo",
    questionNumber: 67,
    actionTags: ["aquisicao"],
    participantTags: ["empresa"],
  },
  {
    instrumentId: "q68-notoria-especializacao",
    questionNumber: 68,
    actionTags: ["servico"],
    participantTags: ["pessoa-fisica", "empresa", "pesquisador"],
  },
  {
    instrumentId: "q69-gratificacao-ideias",
    questionNumber: 69,
    actionTags: ["gestao"],
    participantTags: ["servidor-publico"],
  },
  {
    instrumentId: "q70-gratificacao-fiscalizacao",
    questionNumber: 70,
    actionTags: ["gestao"],
    participantTags: ["servidor-publico"],
  },
];
