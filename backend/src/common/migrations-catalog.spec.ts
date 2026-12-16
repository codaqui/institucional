import { ConnectionMetadataBuilder } from 'typeorm/connection/ConnectionMetadataBuilder';
import { ObjectUtils } from 'typeorm/util/ObjectUtils';
import { AppDataSource } from '../data-source';

describe('migrations catalog', () => {
  it('loads only migration classes with a JavaScript timestamp', async () => {
    const migrations = ObjectUtils.mixedListToArray(
      AppDataSource.options.migrations || [],
    );
    const loaded = await new ConnectionMetadataBuilder(
      AppDataSource,
    ).buildMigrations(migrations);
    const names = loaded.map(
      (migration) => migration.name ?? migration.constructor.name,
    );

    expect(names).toContain(
      'Migration062FinancialReconciliation20261796600000000',
    );
    for (const name of names) {
      expect(name).toMatch(/\d{13}$/);
    }
  });
});
