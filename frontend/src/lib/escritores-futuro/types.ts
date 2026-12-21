export const IDEA_SCHEMA_VERSION = "escritores-do-futuro/ideia-v1" as const;

export type ActionTag =
  | "pesquisa"
  | "inovacao"
  | "formacao"
  | "servico"
  | "cultura"
  | "voluntariado"
  | "ambiental"
  | "obra"
  | "aquisicao"
  | "imovel"
  | "gestao";

export type ParticipantTag =
  | "pessoa-fisica"
  | "estudante"
  | "pesquisador"
  | "servidor-publico"
  | "artista"
  | "voluntario"
  | "empresa"
  | "microempresa"
  | "osc"
  | "cooperativa"
  | "instituicao-cientifica"
  | "proprietario";

export type ConceptQuestionNumber = 72 | 73 | 74 | 75 | 76 | 77 | 78 | 79;

export type ConceptData = {
  [K in `q${ConceptQuestionNumber}`]: string;
};

export type CommunicationQuestionNumber =
  | 80 | 81 | 82 | 83 | 84 | 85 | 86 | 87 | 88 | 89
  | 90 | 91 | 92 | 93 | 94 | 95 | 96 | 97 | 98 | 99
  | 100 | 101 | 102 | 103 | 104 | 105;

export type CommunicationData = {
  [K in `q${CommunicationQuestionNumber}`]: string;
};

export type LocationStatus = "known" | "unknown";

export type LocationSource = "manual" | "osm" | "municipal";

export interface LocationGeometry {
  type: "Point" | "Polygon" | "MultiPolygon";
  coordinates: unknown;
}

export interface LocationData {
  status: LocationStatus;
  text: string;
  address: string;
  neighborhood: string;
  reference: string;
  point: [number, number] | null;
  registration: string;
  propertyId: string | null;
  geometry: LocationGeometry | null;
  source: LocationSource | null;
  sourceUpdatedAt: string | null;
}

export interface ExecutionData {
  actionTags: ActionTag[];
  participantTags: ParticipantTag[];
  hasWorks: boolean;
  answers: Record<string, string>;
  selectedInstruments: string[];
  justification?: string;
}

export interface OpenQuestion {
  questionNumber: number;
  message: string;
}

export type KitDocumentKind = "anexo-i" | "anexo-ii" | "regras-comuns" | "caderno";

export interface KitDocumentRef {
  name: string;
  publicPath: string;
  sourceSha256: string;
  sha256: string;
  kind: KitDocumentKind;
  required: boolean;
}

export interface IdeaDraftV1 {
  schemaVersion: typeof IDEA_SCHEMA_VERSION;
  proposalId: string;
  createdAt: string;
  updatedAt: string;
  sourceVersion: string;
  concept: ConceptData;
  location: LocationData;
  execution: ExecutionData;
  communication: CommunicationData;
  openQuestions: OpenQuestion[];
  files: KitDocumentRef[];
}

export interface KitManifestFileEntry {
  path: string;
  name: string;
  role: string;
  kind: string;
  sha256: string;
  bytes: number;
  sourceSha256?: string;
  publicPath?: string;
  required?: boolean;
}

export interface KitManifest {
  schemaVersion: IdeaDraftV1["schemaVersion"];
  manifestVersion: 2;
  proposalId: string;
  sourceVersion: string;
  sourceSha256: string;
  hashAlgorithm: "SHA-256";
  hashScope: string;
  sequence: string[];
  files: KitManifestFileEntry[];
}

export type MissingFieldKind = "question" | "instrument-selection" | "instrument-answer";

export interface MissingField {
  kind: MissingFieldKind;
  message: string;
  questionNumber?: number;
  instrumentId?: string;
}

export interface InstrumentRule {
  instrumentId: string;
  questionNumber: number;
  actionTags: ActionTag[];
  participantTags: ParticipantTag[];
}

export interface InstrumentDefinition {
  instrumentId: string;
  questionNumber: number;
  title: string;
  prompt: string;
  purpose: string;
  participants: string;
  caderno: string;
  cadernoLabel: string;
  documentNumber: number;
  anexoIIRef: string;
  actionTags: ActionTag[];
  participantTags: ParticipantTag[];
}
