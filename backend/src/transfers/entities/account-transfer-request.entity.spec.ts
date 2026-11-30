import { AccountTransferRequest } from './account-transfer-request.entity';
import {
  expectNumericAmountColumn,
  findAmountColumn,
} from '../../../test/numeric-amount-column.helper';

describe('AccountTransferRequest entity — amount', () => {
  const amountColumn = findAmountColumn(AccountTransferRequest);

  it('persiste em numeric(10,2) para preservar centavos', () => {
    expectNumericAmountColumn(AccountTransferRequest);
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
