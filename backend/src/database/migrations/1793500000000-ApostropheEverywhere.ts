import type { MigrationInterface, QueryRunner } from 'typeorm';
import { decryptField, encryptField } from '../../common/crypto/field-encryption.js';
import { fixApostropheCase } from '../../employees/utils/employee-text.utils.js';

/** Every mark typed as an apostrophe (as in employee-text.utils); the SQL only narrows the rows, the fix is in JS. */
const ANY_APOSTROPHE = `~ '[''’ʼ‘\`´ʹ′]'`;

/** Plain-text columns that hold names: a capital after an apostrophe becomes small. */
const PLAIN: { table: string; columns: string[] }[] = [
  { table: 'employees', columns: ['lastName', 'firstName', 'middleName'] },
  { table: 'family_members', columns: ['lastName', 'firstName', 'middleName'] },
  { table: 'employee_changes', columns: ['oldValue', 'newValue'] },
  { table: 'change_notices', columns: ['employeeName'] },
  { table: 'outgoing_letters', columns: ['subject'] },
];

/** The fields of the encrypted snapshot of a notice (NoticeSnapshot) that may hold a name. */
const SNAPSHOT_FIELDS = ['lastName', 'firstName', 'middleName', 'change', 'basis'] as const;

/**
 * 02.12.2026: after an apostrophe the letter is always small («Мар’янович», not «Мар’Янович») — also after the
 * look-alike marks (‘ ` ´) and in foreign names. The saved names, the pending changes, the notices already made
 * (their encrypted snapshots too) and the subjects of the letters get the small letter.
 */
export class ApostropheEverywhere1793500000000 implements MigrationInterface {
  name = 'ApostropheEverywhere1793500000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const { table, columns } of PLAIN) {
      const where = columns.map((c) => `"${c}" ${ANY_APOSTROPHE}`).join(' OR ');
      const rows: Record<string, string>[] = await q.query(
        `SELECT "id", ${columns.map((c) => `"${c}"`).join(', ')} FROM "${table}" WHERE ${where}`,
      );
      for (const row of rows) {
        const fixed = columns.map((c) => (row[c] == null ? row[c] : fixApostropheCase(row[c])));
        if (fixed.every((v, i) => v === row[columns[i]])) continue;
        const set = columns.map((c, i) => `"${c}" = $${i + 2}`).join(', ');
        await q.query(`UPDATE "${table}" SET ${set} WHERE "id" = $1`, [row['id'], ...fixed]);
      }
    }

    // the snapshot is encrypted — every notice is read (a company makes a few hundred at most)
    const notices: { id: string; content: string }[] = await q.query(`SELECT "id", "content" FROM "change_notices"`);
    for (const n of notices) {
      const plain = decryptField(n.content);
      if (!plain) continue;
      let snapshot: Record<string, unknown>;
      try {
        snapshot = JSON.parse(plain) as Record<string, unknown>;
      } catch {
        continue;
      }
      let changed = false;
      for (const field of SNAPSHOT_FIELDS) {
        const value = snapshot[field];
        if (typeof value !== 'string') continue;
        const fixed = fixApostropheCase(value);
        if (fixed !== value) {
          snapshot[field] = fixed;
          changed = true;
        }
      }
      if (changed) {
        await q.query(`UPDATE "change_notices" SET "content" = $2 WHERE "id" = $1`, [
          n.id,
          encryptField(JSON.stringify(snapshot)),
        ]);
      }
    }
  }

  public async down(): Promise<void> {
    // the wrong capitals are not brought back
  }
}
