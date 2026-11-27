import { getMetadataArgsStorage } from 'typeorm';
import { AccountTransferRequest } from './account-transfer-request.entity';

describe('AccountTransferRequest entity — amount', () => {
  const amountColumn = getMetadataArgsStorage().columns.find(
    (column) =>
      column.target === AccountTransferRequest &&
      column.propertyName === 'amount',
  );

  it('persiste em numeric(10,2) para preservar centavos', () => {
    expect(amountColumn?.options.type).toBe('numeric');
    expect(amountColumn?.options.precision).toBe(10);
    expect(amountColumn?.options.scale).toBe(2);
  });

  it('converte o valor vindo do banco (string) de volta para number', () => {
    const transformer = amountColumn?.options.transformer as
      | { to: (value: unknown) => unknown; from: (value: unknown) => unknown }
      | undefined;
    expect(transformer).toBeDefined();
    expect(transformer?.from?.('75.50')).toBe(75.5);
    expect(transformer?.from?.('0.01')).toBe(0.01);
  });

  it('não trunca nem arredonda o valor ao persistir', () => {
    const transformer = amountColumn?.options.transformer as
      | { to: (value: unknown) => unknown }
      | undefined;
    expect(transformer?.to?.(0.01)).toBe(0.01);
    expect(transformer?.to?.(75.5)).toBe(75.5);
  });
});
