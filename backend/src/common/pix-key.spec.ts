import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateReimbursementDto } from '../reimbursements/dto/create-reimbursement.dto';
import { isPixKey, PIX_KEY_MESSAGE } from './pix-key';

// Todas as chaves abaixo são fictícias (documentos de exemplo, domínio reservado).
describe('isPixKey', () => {
  it.each([
    ['e-mail', 'maria@exemplo.example'],
    ['celular com máscara', '(11) 90000-0000'],
    ['celular com +55', '+5511900000000'],
    ['telefone fixo', '11 3000-0000'],
    ['CPF com máscara', '111.444.777-35'],
    ['CPF só com dígitos', '11144477735'],
    ['CNPJ com máscara', '11.222.333/0001-81'],
    ['CNPJ só com dígitos', '11222333000181'],
    ['chave aleatória', '123e4567-e89b-42d3-a456-426614174000'],
    ['chave com espaços em volta', '  maria@exemplo.example  '],
  ])('aceita %s', (_label, key) => {
    expect(isPixKey(key)).toBe(true);
  });

  it.each([
    ['vazio', ''],
    ['só espaços', '   '],
    ['texto solto', 'minha chave'],
    ['e-mail sem domínio', 'maria@'],
    ['CPF com dígito verificador errado', '111.444.777-36'],
    ['CPF de dígitos repetidos', '000.000.000-00'],
    ['CNPJ com dígito verificador errado', '11.222.333/0001-82'],
    ['telefone sem DDD', '90000-0000'],
    ['chave aleatória incompleta', '123e4567-e89b-42d3-a456'],
    ['e-mail acima de 77 caracteres', `${'a'.repeat(70)}@exemplo.example`],
    ['número', 11144477735],
    ['nulo', null],
  ])('recusa %s', (_label, key) => {
    expect(isPixKey(key)).toBe(false);
  });
});

describe('CreateReimbursementDto — pixKey', () => {
  const validBody = {
    accountId: '11111111-1111-4111-8111-111111111111',
    amount: 75.5,
    description: 'Material do encontro',
    receiptUrl: 'https://example.com/recibo.pdf',
    pixKey: 'maria@exemplo.example',
  };

  const pixKeyErrors = async (body: Record<string, unknown>) =>
    (await validate(plainToInstance(CreateReimbursementDto, body))).filter(
      (error) => error.property === 'pixKey',
    );

  it('aceita o corpo com uma chave válida', async () => {
    await expect(
      validate(plainToInstance(CreateReimbursementDto, validBody)),
    ).resolves.toEqual([]);
  });

  it.each([
    ['ausente', undefined],
    ['inválida', 'minha chave'],
  ])('recusa chave %s com a mensagem em português', async (_label, pixKey) => {
    const errors = await pixKeyErrors({ ...validBody, pixKey });

    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toEqual({ isPixKey: PIX_KEY_MESSAGE });
  });
});
