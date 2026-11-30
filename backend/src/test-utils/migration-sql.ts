/**
 * Utilidades dos testes unitários de migrations: QueryRunner fake que grava
 * as queries executadas e concatena o SQL para asserções.
 */
export function createQueryRunnerMock() {
  return {
    query: jest.fn((_query: string): Promise<void> => Promise.resolve()),
  };
}

export function executedSql(queryRunner: {
  query: { mock: { calls: unknown[] } };
}): string {
  return (queryRunner.query.mock.calls as string[][])
    .map(([query]) => query)
    .join('\n');
}
