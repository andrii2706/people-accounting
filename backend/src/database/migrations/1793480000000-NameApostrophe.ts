import type { MigrationInterface, QueryRunner } from 'typeorm';
import { fixApostropheCase } from '../../employees/utils/employee-text.utils.js';

/**
 * 01.12.2026: the names were capitalised after the apostrophe too («В’Ячеслав», «Дар’Я»). The rule is fixed; the
 * names already saved get a small я, ю, є, ї after the apostrophe again («О’Браєн», «Д’Артаньян» stay).
 */
export class NameApostrophe1793480000000 implements MigrationInterface {
  name = 'NameApostrophe1793480000000';

  public async up(q: QueryRunner): Promise<void> {
    const rows: { id: string; lastName: string; firstName: string; middleName: string }[] = await q.query(
      `SELECT "id", "lastName", "firstName", "middleName" FROM "employees"
        WHERE "lastName" ~ '[''’ʼ][ЯЮЄЇ]' OR "firstName" ~ '[''’ʼ][ЯЮЄЇ]' OR "middleName" ~ '[''’ʼ][ЯЮЄЇ]'`,
    );
    for (const r of rows) {
      await q.query(`UPDATE "employees" SET "lastName" = $2, "firstName" = $3, "middleName" = $4 WHERE "id" = $1`, [
        r.id,
        fixApostropheCase(r.lastName),
        fixApostropheCase(r.firstName),
        fixApostropheCase(r.middleName),
      ]);
    }
  }

  public async down(): Promise<void> {
    // the wrong capitals are not brought back
  }
}
