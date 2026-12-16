import { createHash } from 'node:crypto';

export function reconciliationUuid(key: string): string {
  const hex = createHash('sha256')
    .update(`codaqui:migration-062:${key}`)
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${((Number.parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0')}${hex.slice(18, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

export interface VendorSeed {
  projectKey: string;
  name: string;
  document: string | null;
  website: string | null;
  accountId: string;
  vendorId: string;
}

const vendor = (
  projectKey: string,
  name: string,
  document: string | null,
  website: string | null,
): VendorSeed => ({
  projectKey,
  name,
  document,
  website,
  accountId: reconciliationUuid(`account:${projectKey}`),
  vendorId: reconciliationUuid(`vendor:${projectKey}`),
});

export const reconciliationVendors: VendorSeed[] = [
  vendor(
    'vendor-db1-labs',
    'DB1 Labs LTDA',
    '48360293000144',
    'https://db1labs.com.br/',
  ),
  vendor(
    'vendor-four-pixel',
    'Four Pixel Tecnologia da Informacao LTDA',
    '33269419000100',
    null,
  ),
  vendor('vendor-meetup', 'Meetup LLC', null, 'https://www.meetup.com/'),
  vendor(
    'vendor-stone-pagamentos',
    'Stone Instituicao de Pagamento S.A.',
    '16501555000157',
    'https://www.stone.com.br/',
  ),
  vendor(
    'vendor-doadores-pix-ti-social',
    'Doadores PIX — TI Social',
    null,
    'https://tisocial.org.br/',
  ),
  vendor('vendor-renan-ceratto', 'Renan Ceratto', null, null),
  vendor(
    'vendor-aurum-contabilidade',
    'Aurum Contabilidade',
    '36561213000130',
    null,
  ),
  vendor('vendor-d4sign', 'D4Sign', '23691353000180', 'https://d4sign.com.br'),
  vendor(
    'vendor-ecr-tecnologia-ltda',
    'ECR TECNOLOGIA LTDA',
    '52318212000115',
    'https://onsafety.com.br/',
  ),
];

export interface VendorReceiptSeed {
  id: string;
  vendorProjectKey: string;
  destinationAccountKey: string;
  amountCents: number;
  description: string;
  occurredAt: string;
}

export interface VendorPaymentSeed {
  id: string;
  vendorProjectKey: string;
  sourceAccountKey: string;
  amountCents: number;
  description: string;
  occurredAt: string;
}

const receipt = (
  key: string,
  vendorProjectKey: string,
  destinationAccountKey: string,
  amountCents: number,
  description: string,
  occurredAt: string,
): VendorReceiptSeed => ({
  id: reconciliationUuid(`vendor-receipt:${key}`),
  vendorProjectKey,
  destinationAccountKey,
  amountCents,
  description,
  occurredAt,
});

const payment = (
  key: string,
  vendorProjectKey: string,
  sourceAccountKey: string,
  amountCents: number,
  description: string,
  occurredAt: string,
): VendorPaymentSeed => ({
  id: reconciliationUuid(`vendor-payment:${key}`),
  vendorProjectKey,
  sourceAccountKey,
  amountCents,
  description,
  occurredAt,
});

export const sponsorshipReceipts: VendorReceiptSeed[] = [
  receipt(
    'boleto:70460490638766632272',
    'vendor-db1-labs',
    'devparana',
    750_000,
    'Patrocínio DevPR Conf 2026 — DB1 Labs — Boleto 70460490638766632272',
    '2026-12-08 08:21:42.108',
  ),
  receipt(
    'boleto:94265602336068093204',
    'vendor-four-pixel',
    'devparana',
    375_333,
    'Patrocínio DevPR Conf 2026 — Four Pixel — Boleto 94265602336068093204',
    '2026-12-04 16:43:42.733',
  ),
  receipt(
    'boleto:65168922974162820672',
    'vendor-four-pixel',
    'devparana',
    375_333,
    'Patrocínio DevPR Conf 2026 — Four Pixel — Boleto 65168922974162820672',
    '2026-12-08 16:37:09.998',
  ),
  receipt(
    'boleto:64982493093756857152',
    'vendor-four-pixel',
    'devparana',
    60_000,
    'Patrocínio DevPR Conf 2026 — Four Pixel — Boleto 64982493093756857152',
    '2026-12-08 16:37:58.241',
  ),
];

export const stoneTariffPayments: VendorPaymentSeed[] = [
  payment(
    'boleto:94002534899201205602',
    'vendor-stone-pagamentos',
    'devparana',
    199,
    'Tarifa de boleto 94002534899201205602',
    '2026-11-04 16:10:54.503',
  ),
  payment(
    'boleto:94265602336068093204',
    'vendor-stone-pagamentos',
    'devparana',
    199,
    'Tarifa de boleto 94265602336068093204',
    '2026-12-04 16:43:42.733',
  ),
  payment(
    'boleto:70460490638766632272',
    'vendor-stone-pagamentos',
    'devparana',
    199,
    'Tarifa de boleto 70460490638766632272',
    '2026-12-08 08:21:42.108',
  ),
  payment(
    'boleto:65168922974162820672',
    'vendor-stone-pagamentos',
    'devparana',
    199,
    'Tarifa de boleto 65168922974162820672',
    '2026-12-08 16:37:09.998',
  ),
  payment(
    'boleto:64982493093756857152',
    'vendor-stone-pagamentos',
    'devparana',
    199,
    'Tarifa de boleto 64982493093756857152',
    '2026-12-08 16:37:58.241',
  ),
];

export const missingVendorPayments: VendorPaymentSeed[] = [
  payment(
    'd4sign:2026-07-11',
    'vendor-d4sign',
    'tesouro-geral',
    3_990,
    'Mensalidade do sistema de assinaturas — julho/2026',
    '2026-07-11 10:08:31.419',
  ),
  payment(
    'aurum:2026-12-10',
    'vendor-aurum-contabilidade',
    'tesouro-geral',
    25_000,
    'Mensalidade do escritório de contabilidade — dezembro/2026',
    '2026-12-10 11:13:26.025',
  ),
  payment(
    'd4sign:2026-12-11',
    'vendor-d4sign',
    'tesouro-geral',
    3_990,
    'Mensalidade do sistema de assinaturas — dezembro/2026',
    '2026-12-11 09:49:45.634',
  ),
  payment(
    'meetup:2026-12-12',
    'vendor-meetup',
    'devparana',
    108_399,
    'Assinatura da conta Meetup da DevParaná',
    '2026-12-12 11:05:35.523',
  ),
];

const tiSocialPix = (
  key: string,
  amountCents: number,
  payer: string,
  occurredAt: string,
) =>
  receipt(
    `ti-social:${key}`,
    'vendor-doadores-pix-ti-social',
    'tisocial',
    amountCents,
    `Doação via PIX — ${payer}`,
    occurredAt,
  );

export const tiSocialPixReceipts: VendorReceiptSeed[] = [
  tiSocialPix(
    '2026-11-19T11:58:43.053',
    6_500,
    'Jean da Silva Baldaia',
    '2026-11-19 11:58:43.053',
  ),
  tiSocialPix(
    '2026-11-23T11:55:16.022',
    1_000,
    'Hugo Vinícius Fonseca Zuin',
    '2026-11-23 11:55:16.022',
  ),
  tiSocialPix(
    '2026-11-23T12:00:17.735',
    2_000,
    'Jorge Luiz Amaral dos Santos',
    '2026-11-23 12:00:17.735',
  ),
  tiSocialPix(
    '2026-11-23T12:06:41.563',
    5_000,
    'THIAGO ALAN DOS SANTOS DANTAS',
    '2026-11-23 12:06:41.563',
  ),
  tiSocialPix(
    '2026-11-23T12:07:41.575',
    5_000,
    'CASSIA HANAKO KURODA',
    '2026-11-23 12:07:41.575',
  ),
  tiSocialPix(
    '2026-11-23T13:56:41.227',
    5_000,
    'ERIKA SOARES ALVES DA SILVA',
    '2026-11-23 13:56:41.227',
  ),
  tiSocialPix(
    '2026-11-23T14:55:00.207',
    1_000,
    'CAIO ANDREI SOUZA DE OLIVEIRA',
    '2026-11-23 14:55:00.207',
  ),
  tiSocialPix(
    '2026-11-23T15:25:09.262',
    10_000,
    'MARCELO PIZANI',
    '2026-11-23 15:25:09.262',
  ),
  tiSocialPix(
    '2026-11-23T15:51:46.669',
    1_000,
    'JOSIANA DE LIMA AZEVEDO',
    '2026-11-23 15:51:46.669',
  ),
  tiSocialPix(
    '2026-11-23T22:56:44.871',
    5_000,
    'GUILHERME ERICHSEN',
    '2026-11-23 22:56:44.871',
  ),
  tiSocialPix(
    '2026-11-24T09:07:16.138',
    6_000,
    'Camila Cristyna Braga da Silva',
    '2026-11-24 09:07:16.138',
  ),
  tiSocialPix(
    '2026-11-24T12:34:56.290',
    1_500,
    'NICOLE FERNANDES LUCAS DE LIMA BRAGA',
    '2026-11-24 12:34:56.290',
  ),
  tiSocialPix(
    '2026-11-25T10:03:56.021',
    8_000,
    'RODRIGO RAMALHO XAVIER',
    '2026-11-25 10:03:56.021',
  ),
  tiSocialPix(
    '2026-11-25T11:25:55.339',
    10_000,
    'ANDERSON PAIVA SANTIAGO',
    '2026-11-25 11:25:55.339',
  ),
  tiSocialPix(
    '2026-11-25T11:27:26.203',
    2_000,
    'KELLEN CRISTINA DA SILVA',
    '2026-11-25 11:27:26.203',
  ),
  tiSocialPix(
    '2026-11-25T11:29:17.270',
    5_000,
    'ANA CAROLINA SILVA TEIXEIRA',
    '2026-11-25 11:29:17.270',
  ),
  tiSocialPix(
    '2026-11-25T11:30:22.264',
    5_000,
    'Joao Thiago Silva Costa',
    '2026-11-25 11:30:22.264',
  ),
  tiSocialPix(
    '2026-11-25T12:09:47.083',
    2_000,
    'Nahiman Abdallah de Carvalho e Silva',
    '2026-11-25 12:09:47.083',
  ),
  tiSocialPix(
    '2026-11-25T12:44:24.419',
    2_000,
    'PAULO RICARDO R PAES',
    '2026-11-25 12:44:24.419',
  ),
  tiSocialPix(
    '2026-11-25T13:59:52.969',
    5_000,
    'Janaina Rocha Fernandes',
    '2026-11-25 13:59:52.969',
  ),
  tiSocialPix(
    '2026-11-26T08:19:09.070',
    1_000,
    'LEANDRO GUILHERME GOUVEA',
    '2026-11-26 08:19:09.070',
  ),
  tiSocialPix(
    '2026-11-26T08:26:08.708',
    5_000,
    'EVERTON THEODORO GUELFI',
    '2026-11-26 08:26:08.708',
  ),
  tiSocialPix(
    '2026-11-26T10:56:13.096',
    6_000,
    'Douglas Kellweyn de Araujo Garcia',
    '2026-11-26 10:56:13.096',
  ),
  tiSocialPix(
    '2026-11-27T09:15:24.670',
    3_000,
    'GISELE REIS DOS SANTOS DE OLIVEIRA',
    '2026-11-27 09:15:24.670',
  ),
  tiSocialPix(
    '2026-11-27T18:00:27.617',
    5_000,
    'JOAO HENRIQUE VIEIRA CARDOSO',
    '2026-11-27 18:00:27.617',
  ),
  tiSocialPix(
    '2026-11-27T18:04:38.467',
    4_000,
    'Yasmin Leski Borges',
    '2026-11-27 18:04:38.467',
  ),
  tiSocialPix(
    '2026-11-30T09:21:39.171',
    5_000,
    'Leticia da Silva Rios Cotrim',
    '2026-11-30 09:21:39.171',
  ),
];

const stoneInterest = (key: string, amountCents: number, occurredAt: string) =>
  receipt(
    `stone-interest:${key}`,
    'vendor-stone-pagamentos',
    'tesouro-geral',
    amountCents,
    'Rendimento/ajuste de conta Stone',
    occurredAt,
  );

export const stoneInterestReceipts: VendorReceiptSeed[] = [
  stoneInterest('2026-05-29T03:01:22.223', 2, '2026-05-29 03:01:22.223'),
  stoneInterest('2026-06-04T03:07:24.496', 1, '2026-06-04 03:07:24.496'),
  stoneInterest('2026-06-29T02:21:34.402', 2, '2026-06-29 02:21:34.402'),
  stoneInterest('2026-07-04T02:30:28.037', 1, '2026-07-04 02:30:28.037'),
  stoneInterest('2026-07-29T02:35:34.422', 1, '2026-07-29 02:35:34.422'),
  stoneInterest('2026-08-04T02:37:05.202', 1, '2026-08-04 02:37:05.202'),
  stoneInterest('2026-09-04T02:47:52.991', 1, '2026-09-04 02:47:52.991'),
  stoneInterest('2026-09-19T03:00:03.199', 1, '2026-09-19 03:00:03.199'),
  stoneInterest('2026-09-24T05:24:18.496', 1, '2026-09-24 05:24:18.496'),
  stoneInterest('2026-09-29T03:04:09.187', 1, '2026-09-29 03:04:09.187'),
  stoneInterest('2026-12-09T02:34:43.617', 2, '2026-12-09 02:34:43.617'),
];

export const identifiedMiscReceipts: VendorReceiptSeed[] = [
  receipt(
    'renan-ceratto:2026-05-11',
    'vendor-renan-ceratto',
    'tesouro-geral',
    1,
    'Recebimento via PIX — Renan Ceratto',
    '2026-05-11 15:43:43.461',
  ),
];

export interface AmountCorrection {
  table: 'vendor_payments' | 'reimbursement_requests';
  entityId: string;
  referenceId: string;
  previousAmountCents: number;
  amountCents: number;
}

export const amountCorrections: AmountCorrection[] = [
  {
    table: 'vendor_payments',
    entityId: 'ed3ca195-ee0e-4fb3-9e21-445af7586306',
    referenceId: 'vendor-payment:ed3ca195-ee0e-4fb3-9e21-445af7586306',
    previousAmountCents: 25_000,
    amountCents: 25_524,
  },
  {
    table: 'reimbursement_requests',
    entityId: 'ba372515-9a23-481a-b57f-6ce25735d819',
    referenceId:
      'reimbursement:ba372515-9a23-481a-b57f-6ce25735d819:1777586261690',
    previousAmountCents: 12_700,
    amountCents: 12_712,
  },
  {
    table: 'reimbursement_requests',
    entityId: '93e9d2f9-c5a8-460a-a179-bfe38362e695',
    referenceId:
      'reimbursement:93e9d2f9-c5a8-460a-a179-bfe38362e695:1777586534861',
    previousAmountCents: 16_000,
    amountCents: 15_954,
  },
  // O extrato agrega R$ 509,15; os R$ 0,15 ficam no último dos três reembolsos.
  {
    table: 'reimbursement_requests',
    entityId: '7ed19b86-1ec7-4696-8afd-57a3a9c15994',
    referenceId:
      'reimbursement:7ed19b86-1ec7-4696-8afd-57a3a9c15994:1779373378563',
    previousAmountCents: 17_800,
    amountCents: 17_815,
  },
  {
    table: 'vendor_payments',
    entityId: '9e8eec7b-fd7b-445e-9544-0a783b309c7d',
    referenceId: 'vendor-payment:9e8eec7b-fd7b-445e-9544-0a783b309c7d',
    previousAmountCents: 8_000,
    amountCents: 7_980,
  },
];

export const ecrGrossCorrection = {
  table: 'vendor_receipts' as const,
  entityId: '460754e6-f6d4-4e51-9b62-eaf21444e3d7',
  referenceId: 'vendor-receipt:460754e6-f6d4-4e51-9b62-eaf21444e3d7',
  previousAmountCents: 249_801,
  amountCents: 250_000,
};

export interface StripeFeeAssessment {
  paymentIntentId: string;
  chargeId: string;
  balanceTransactionId: string;
  feeCents: number;
  createdAt: string;
}

export const stripeFeeAssessments: StripeFeeAssessment[] = [
  {
    paymentIntentId: 'pi_3THu5PFtPCSoiGky0ZDkAvr9',
    chargeId: 'ch_3THu5PFtPCSoiGky0y579I7J',
    balanceTransactionId: 'txn_3THu5PFtPCSoiGky0yXHiiMb',
    feeCents: 438,
    createdAt: '2026-04-02T22:51:39.000Z',
  },
  {
    paymentIntentId: 'pi_3TI9OzFtPCSoiGky1We4vXT5',
    chargeId: 'ch_3TI9OzFtPCSoiGky1Ga9QtpB',
    balanceTransactionId: 'txn_3TI9OzFtPCSoiGky1DGHpGNF',
    feeCents: 79,
    createdAt: '2026-04-03T15:12:55.000Z',
  },
  {
    paymentIntentId: 'pi_3TIHaWFtPCSoiGky1XDYQviM',
    chargeId: 'ch_3TIHaWFtPCSoiGky1tOxhwE6',
    balanceTransactionId: 'txn_3TIHaWFtPCSoiGky1Pd4uRf9',
    feeCents: 438,
    createdAt: '2026-04-03T23:57:21.000Z',
  },
  {
    paymentIntentId: 'pi_3TIJBEFtPCSoiGky0vDaYgzQ',
    chargeId: 'ch_3TIJBEFtPCSoiGky0q2B0FEn',
    balanceTransactionId: 'txn_3TIJBEFtPCSoiGky0M8EibCR',
    feeCents: 438,
    createdAt: '2026-04-04T01:39:20.000Z',
  },
  {
    paymentIntentId: 'pi_3TIPa1FtPCSoiGky1rQAVjXj',
    chargeId: 'ch_3TIPa1FtPCSoiGky1WWLIdGz',
    balanceTransactionId: 'txn_3TIPa1FtPCSoiGky1ka0ZiEq',
    feeCents: 438,
    createdAt: '2026-04-04T08:29:21.000Z',
  },
  {
    paymentIntentId: 'pi_3TJITSFtPCSoiGky0CptHbNG',
    chargeId: 'ch_3TJITSFtPCSoiGky0zbEsYum',
    balanceTransactionId: 'txn_3TJITSFtPCSoiGky05RGnLWl',
    feeCents: 239,
    createdAt: '2026-04-06T19:06:15.000Z',
  },
  {
    paymentIntentId: 'pi_3TJKBQFtPCSoiGky0imGpqOC',
    chargeId: 'ch_3TJKBQFtPCSoiGky0RlgGDCV',
    balanceTransactionId: 'txn_3TJKBQFtPCSoiGky0ZP5pEKB',
    feeCents: 79,
    createdAt: '2026-04-06T20:55:45.000Z',
  },
  {
    paymentIntentId: 'pi_3TREKdFtPCSoiGky0fGWxamK',
    chargeId: 'ch_3TREKdFtPCSoiGky0D2hPLYZ',
    balanceTransactionId: 'txn_3TREKdFtPCSoiGky0fhcMZ3F',
    feeCents: 837,
    createdAt: '2026-04-28T16:17:56.000Z',
  },
  {
    paymentIntentId: 'pi_3TSH3JFtPCSoiGky1wUsFOJy',
    chargeId: 'ch_3TSH3JFtPCSoiGky1bnkoUn8',
    balanceTransactionId: 'txn_3TSH3JFtPCSoiGky1jCvYees',
    feeCents: 438,
    createdAt: '2026-05-01T13:24:22.000Z',
  },
  {
    paymentIntentId: 'pi_3TSH5vFtPCSoiGky1dk7Mqqc',
    chargeId: 'ch_3TSH5vFtPCSoiGky1AlGdHCN',
    balanceTransactionId: 'txn_3TSH5vFtPCSoiGky1tnFqHic',
    feeCents: 139,
    createdAt: '2026-05-01T13:27:03.000Z',
  },
  {
    paymentIntentId: 'pi_3TSJ0uFtPCSoiGky06csCZBj',
    chargeId: 'ch_3TSJ0uFtPCSoiGky08tzDqCI',
    balanceTransactionId: 'txn_3TSJ0uFtPCSoiGky0RMMecGY',
    feeCents: 438,
    createdAt: '2026-05-01T15:30:01.000Z',
  },
  {
    paymentIntentId: 'pi_3U2tmpFtPCSoiGky0WAjyRUj',
    chargeId: 'ch_3U2tmpFtPCSoiGky00szaZkr',
    balanceTransactionId: 'txn_3U2tmpFtPCSoiGky0UmJhhEA',
    feeCents: 837,
    createdAt: '2026-08-10T14:02:44.000Z',
  },
  {
    paymentIntentId: 'pi_3UE7mjFtPCSoiGky1OED5cxc',
    chargeId: 'ch_3UE7mjFtPCSoiGky1pTWcqHI',
    balanceTransactionId: 'txn_3UE7mjFtPCSoiGky1QvgZKQA',
    feeCents: 837,
    createdAt: '2026-09-10T13:13:02.000Z',
  },
  {
    paymentIntentId: 'pi_3UQ5zUFtPCSoiGky1u4KclbF',
    chargeId: 'ch_3UQ5zUFtPCSoiGky1cAhOC6p',
    balanceTransactionId: 'txn_3UQ5zUFtPCSoiGky1jYNaOf5',
    feeCents: 837,
    createdAt: '2026-10-13T13:43:40.000Z',
  },
  {
    paymentIntentId: 'pi_3UdX30FtPCSoiGky0llF58i2',
    chargeId: 'py_3UdX30FtPCSoiGky03XYdiSK',
    balanceTransactionId: 'txn_3UdX30FtPCSoiGky0gsPbU6z',
    feeCents: 119,
    createdAt: '2026-11-19T15:15:52.000Z',
  },
  {
    paymentIntentId: 'pi_3UdZqgFtPCSoiGky17OUP3oc',
    chargeId: 'py_3UdZqgFtPCSoiGky14qT65Oz',
    balanceTransactionId: 'txn_3UdZqgFtPCSoiGky1m1dMbsh',
    feeCents: 238,
    createdAt: '2026-11-19T18:15:16.000Z',
  },
  {
    paymentIntentId: 'pi_3UdZsUFtPCSoiGky1ijtEGTm',
    chargeId: 'py_3UdZsUFtPCSoiGky1BHIqpW9',
    balanceTransactionId: 'txn_3UdZsUFtPCSoiGky1Ttn11rR',
    feeCents: 119,
    createdAt: '2026-11-19T18:17:18.000Z',
  },
];

export const missingStripeFees: StripeFeeAssessment[] =
  stripeFeeAssessments.filter((row) => row.feeCents > 0);

export const cdbInvestmentYield = {
  id: reconciliationUuid(
    'transaction:investment-yield:opencollective-migration-20260406',
  ),
  sourceAccountKey: 'investment-cdb-stone',
  sourceAccountId: reconciliationUuid('account:investment-cdb-stone'),
  destinationAccountKey: 'tesouro-geral',
  amountCents: 31_138,
  description:
    'Rendimento de investimento — CDB Stone Pagamentos — migração Open Collective',
  referenceId: 'investment-yield:opencollective-migration-20260406',
  createdAt: '2026-04-07 17:00:11.39604',
};
