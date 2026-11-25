import { describe, expect, it } from 'vitest';
import { RecoveryTracker } from '../../../../domain/analytics/RecoveryTracker';
import { ISqliteConnection } from '../../ISqliteConnection';
import { SqliteRecoveryTrackerRepository } from '../SqliteRecoveryTrackerRepository';

function createFakeSqliteConnection() {
  const rows = new Map<string, Record<string, unknown>>();
  const executedSql: string[] = [];

  const connection: ISqliteConnection = {
    async execute(sql: string, params: unknown[] = []): Promise<number> {
      executedSql.push(sql);
      const normalized = sql.trim().toUpperCase();
      if (normalized.startsWith('CREATE TABLE')) {
        return 0;
      }
      if (normalized.startsWith('INSERT INTO DERIVED_RECOVERY_TRACKERS')) {
        const [id, node_ref_id, consecutive_correct, accumulated_points, status, last_evaluated_at] =
          params as [string, string, number, number, string, string];
        rows.set(node_ref_id, {
          id,
          node_ref_id,
          consecutive_correct,
          accumulated_points,
          status,
          last_evaluated_at,
        });
        return 1;
      }
      if (normalized.startsWith('DELETE FROM DERIVED_RECOVERY_TRACKERS')) {
        const count = rows.size;
        rows.clear();
        return count;
      }
      return 0;
    },
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      executedSql.push(sql);
      if (sql.includes('WHERE node_ref_id = ?')) {
        const found = rows.get(String(params[0]));
        return found ? [found as T] : [];
      }
      return Array.from(rows.values()) as T[];
    },
  };

  return { connection, executedSql };
}

describe('SqliteRecoveryTrackerRepository (BC-03)', () => {
  it('saves, upserts, finds by nodeRefId, lists all, and clears recovery trackers', async () => {
    const { connection, executedSql } = createFakeSqliteConnection();
    const repo = new SqliteRecoveryTrackerRepository(connection);

    const tracker = RecoveryTracker.create('disc-const');
    tracker.registerResponse(true, 'EASY', '2026-10-30T10:00:00.000Z');
    tracker.registerResponse(true, 'MEDIUM', '2026-10-30T10:05:00.000Z');
    await repo.save(tracker);

    expect(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS derived_recovery_trackers'))).toBe(true);

    const found = await repo.findByNodeRefId('disc-const');
    expect(found).not.toBeNull();
    expect(found?.nodeRefId).toBe('disc-const');
    expect(found?.consecutiveCorrect).toBe(2);
    expect(found?.accumulatedPoints).toBe(1.75);
    expect(found?.status).toBe('in_recovery');

    // Upsert after 3rd correct HARD (+1.5 -> 3.25 >= 3.0 -> recovered)
    tracker.registerResponse(true, 'HARD', '2026-10-30T10:10:00.000Z');
    await repo.save(tracker);

    const updated = await repo.findByNodeRefId('disc-const');
    expect(updated?.consecutiveCorrect).toBe(3);
    expect(updated?.accumulatedPoints).toBe(3.25);
    expect(updated?.status).toBe('recovered');

    const all = await repo.listAll();
    expect(all).toHaveLength(1);

    await repo.clearAll();
    expect(await repo.listAll()).toHaveLength(0);
    expect(await repo.findByNodeRefId('disc-const')).toBeNull();
  });
});
