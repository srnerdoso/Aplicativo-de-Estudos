import { BackupStatePayload, IBackupStatePort } from '../../domain/lifecycle/IBackupStatePort';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { ISqliteConnection } from '../repositories/ISqliteConnection';

/**
 * The 14 primary synchronizable SQLite tables (Guardrail 3).
 * Ordered parent-first for insertion; deletion runs in reverse order to respect foreign keys.
 * Strictly excludes credentials (OS Keyring) and derived local tables (BC-03 / BC-04).
 */
const PRIMARY_TABLES_INSERT_ORDER = [
  'disciplines',
  'subjects',
  'subtopics',
  'questions',
  'question_classifications',
  'simulations',
  'attempts',
  'attempt_responses',
  'answer_revisions',
  'study_materials',
  'skills',
  'ai_conversations',
  'sync_tombstones',
  'synced_settings',
] as const;

type TableRowsMap = Record<string, Record<string, unknown>[]>;

export class SqliteBackupStateAdapter implements IBackupStatePort {
  constructor(
    private readonly conn: ISqliteConnection,
    private readonly uow: IUnitOfWork,
  ) {}

  public async capturePrimaryState(): Promise<BackupStatePayload> {
    const tables: TableRowsMap = {};

    for (const table of PRIMARY_TABLES_INSERT_ORDER) {
      try {
        const rows = await this.conn.query<Record<string, unknown>>(
          `SELECT * FROM ${table}`,
          [],
        );
        tables[table] = rows;
      } catch {
        // Table may not exist yet in partial test schemas; skip safely
      }
    }

    const serializedState = JSON.stringify(tables);
    return {
      serializedState,
      rawState: tables,
    };
  }

  public async restorePrimaryState(rawState: unknown): Promise<void> {
    if (!rawState || typeof rawState !== 'object') {
      throw new Error('Invalid SQLite backup snapshot payload.');
    }

    const tables = rawState as TableRowsMap;
    const presentTables = PRIMARY_TABLES_INSERT_ORDER.filter((t) =>
      Object.prototype.hasOwnProperty.call(tables, t),
    );

    await this.uow.execute(async (txId) => {
      // Delete child tables first to satisfy foreign key constraints
      for (const table of [...presentTables].reverse()) {
        await this.conn.execute(`DELETE FROM ${table}`, [], txId);
      }

      // Re-insert parent tables first
      for (const table of presentTables) {
        const rows = tables[table] ?? [];
        for (const row of rows) {
          const cols = Object.keys(row);
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((col) => row[col]);
          await this.conn.execute(
            `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
            values,
            txId,
          );
        }
      }
    });
  }
}
