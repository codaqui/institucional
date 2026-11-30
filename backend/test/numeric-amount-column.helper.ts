import { getMetadataArgsStorage } from 'typeorm';

/**
 * Asserções compartilhadas dos testes de entidade que persistem `amount` em
 * numeric(10,2) para preservar centavos (transfers e reimbursements).
 */
type EntityTarget = new (...args: never[]) => unknown;

export const findAmountColumn = (target: EntityTarget) =>
  getMetadataArgsStorage().columns.find(
    (column) => column.target === target && column.propertyName === 'amount',
  );

export const expectNumericAmountColumn = (target: EntityTarget): void => {
  const amountColumn = findAmountColumn(target);
  expect(amountColumn?.options.type).toBe('numeric');
  expect(amountColumn?.options.precision).toBe(10);
  expect(amountColumn?.options.scale).toBe(2);
};
