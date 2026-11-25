import { IRecoveryTrackerRepository } from '../../../domain/analytics/IRecoveryTrackerRepository';
import { RecoveryTracker } from '../../../domain/analytics/RecoveryTracker';
import { WeakPointRecoveryStatus } from '../../../domain/analytics/WeakPointModels';
import { ISqliteConnection } from '../ISqliteConnection';

interface DerivedRecoveryTrackerRow {
  id: string;
  node_ref_id: string;
  consecutive_correct: number;
  accumulated_points: number;
  status: WeakPointRecoveryStatus;
  last_evaluated_at: string;
}

/**
 * SQLite implementation of IRecoveryTrackerRepository (BC-03, Guardrail 3 / RN-21).
 *
 * Stores local derived recovery tracker state in `derived_recovery_trackers`, which is
 * 100% rebuildable from primary `attempts` history and never synced to cloud storage.
 *
 * CompositionRoot wiring (to be connected in `app/src/infrastructure/composition/CompositionRoot.ts`):
 * ```ts
 * const recoveryTrackerRepo = new SqliteRecoveryTrackerRepository(sqliteConn);
 * const analyticsApp = new AnalyticsApplicationService(
 *   attemptRepo,
 *   wpRepo,
 *   recoveryTrackerRepo,
 *   root.eventBus
 * );
 * ```
 */
export class SqliteRecoveryTrackerRepository implements IRecoveryTrackerRepository {
  private tableInitialized = false;

  constructor(private readonly connection: ISqliteConnection) {}

  private async ensureTable(txId?: string | null): Promise<void> {
    if (this.tableInitialized) return;
    await this.connection.execute(
      `CREATE TABLE IF NOT EXISTS derived_recovery_trackers (
        id TEXT PRIMARY KEY NOT NULL,
        node_ref_id TEXT NOT NULL UNIQUE,
        consecutive_correct INTEGER NOT NULL DEFAULT 0,
        accumulated_points REAL NOT NULL DEFAULT 0.0,
        status TEXT NOT NULL CHECK (status IN ('active', 'in_recovery', 'recovered')),
        last_evaluated_at TEXT NOT NULL
      );`,
      [],
      txId
    );
    this.tableInitialized = true;
  }

  private mapRowToEntity(row: DerivedRecoveryTrackerRow): RecoveryTracker {
    return RecoveryTracker.reconstitute({
      id: row.id,
      nodeRefId: row.node_ref_id,
      consecutiveCorrect: row.consecutive_correct,
      accumulatedPoints: row.accumulated_points,
      status: row.status,
      lastEvaluatedAt: row.last_evaluated_at,
    });
  }

  public async save(tracker: RecoveryTracker, txId?: string | null): Promise<void> {
    await this.ensureTable(txId);

    const sql = `
      INSERT INTO derived_recovery_trackers (
        id, node_ref_id, consecutive_correct, accumulated_points, status, last_evaluated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(node_ref_id) DO UPDATE SET
        id = excluded.id,
        consecutive_correct = excluded.consecutive_correct,
        accumulated_points = excluded.accumulated_points,
        status = excluded.status,
        last_evaluated_at = excluded.last_evaluated_at;
    `;

    await this.connection.execute(
      sql,
      [
        tracker.id,
        tracker.nodeRefId,
        tracker.consecutiveCorrect,
        tracker.accumulatedPoints,
        tracker.status,
        tracker.lastEvaluatedAt,
      ],
      txId
    );
  }

  public async findByNodeRefId(
    nodeRefId: string,
    txId?: string | null
  ): Promise<RecoveryTracker | null> {
    await this.ensureTable(txId);

    const rows = await this.connection.query<DerivedRecoveryTrackerRow>(
      `SELECT * FROM derived_recovery_trackers WHERE node_ref_id = ? LIMIT 1;`,
      [nodeRefId],
      txId
    );
    if (!rows || rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(txId?: string | null): Promise<RecoveryTracker[]> {
    await this.ensureTable(txId);

    const rows = await this.connection.query<DerivedRecoveryTrackerRow>(
      `SELECT * FROM derived_recovery_trackers ORDER BY last_evaluated_at DESC;`,
      [],
      txId
    );
    if (!rows || rows.length === 0) return [];
    return rows.map((row) => this.mapRowToEntity(row));
  }

  public async clearAll(txId?: string | null): Promise<void> {
    await this.ensureTable(txId);
    await this.connection.execute(`DELETE FROM derived_recovery_trackers;`, [], txId);
  }
}
