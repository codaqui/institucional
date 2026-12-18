import { createEmptyIdea, selectKitDocuments } from "../../lib/escritores-futuro/catalog";
import type { CommunicationData, IdeaDraftV1 } from "../../lib/escritores-futuro/types";

const FIXTURE_NOW = "2026-12-18T12:00:00.000Z";
const FIXTURE_UUID = "3f6b2a90-4c7d-4e1a-9b2c-8d5e0f1a2b3c";

function buildReadyCommunication(): CommunicationData {
  const data: Record<string, string> = {};
  for (let question = 80; question <= 99; question += 1) {
    data[`q${question}`] = `Resposta de divulgação ${question} preenchida para teste.`;
  }
  for (let question = 100; question <= 105; question += 1) {
    data[`q${question}`] = "";
  }
  return data as CommunicationData;
}

export function createKitReadyDraft(overrides?: Partial<IdeaDraftV1>): IdeaDraftV1 {
  const base = createEmptyIdea(FIXTURE_NOW, FIXTURE_UUID);
  const execution = {
    ...base.execution,
    actionTags: ["cultura" as const],
    participantTags: ["osc" as const],
    selectedInstruments: ["q24-colaboracao"],
    answers: {
      "24": "Oficinas gratuitas de leitura e mediação literária aos sábados nas praças do bairro, com associações locais.",
    },
    ...overrides?.execution,
  };

  return {
    ...base,
    ...overrides,
    concept: {
      ...base.concept,
      q72: "Literatura nos bairros",
      q73: "Crianças e famílias do Jardim Novo ficam sem atividades gratuitas de leitura aos sábados há anos.",
      q74: "Crianças de 6 a 12 anos e suas famílias, priorizando quem mora mais longe da biblioteca central.",
      q75: "Praças públicas do Jardim Novo, em Maringá, começando pela praça central do bairro.",
      q76: "Montar tendas de leitura aos sábados com voluntários e associações, com empréstimo de livros e oficinas.",
      q77: "Aumentar o hábito de leitura e a convivência no bairro já nos primeiros três meses de funcionamento.",
      q78: "Aproxima a biblioteca pública dos bairros e cria um modelo que pode ser repetido em outras regiões da cidade.",
      q79: "Moradores, professores aposentados, bibliotecários voluntários e associações comunitárias.",
      ...overrides?.concept,
    },
    location: {
      ...base.location,
      status: "known",
      text: "Praça central do Jardim Novo",
      address: "Avenida XV de Novembro, região central do bairro",
      neighborhood: "Jardim Novo",
      reference: "Em frente à escola municipal",
      point: [-51.9386, -23.4205] as [number, number],
      source: "manual",
      ...overrides?.location,
    },
    execution,
    communication: {
      ...buildReadyCommunication(),
      ...overrides?.communication,
    },
    openQuestions: overrides?.openQuestions ?? [],
    files: overrides?.files ?? selectKitDocuments(execution),
  };
}
