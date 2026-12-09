import { describe, expect, it } from 'vitest';
import type { ISqliteConnection } from '../../ISqliteConnection';
import { SqliteSyncRepository } from '../SqliteSyncRepository';
import { SyncConflict, Tombstone } from '../../../../domain/sync/SyncDomainModels';

class FakeSyncSqliteConnection implements ISqliteConnection {
  public readonly tombstones = new Map<string, Record<string, unknown>>();
  public readonly conflicts = new Map<string, Record<string, unknown>>();
  public readonly tables = new Map<string, Map<string, Record<string, unknown>>>();
  public readonly executedCalls: Array<{ sql: string; params: unknown[]; txId?: string | null }> = [];

  async execute(sql: string, params: unknown[] = [], txId?: string | null): Promise<number> {
    this.executedCalls.push({ sql, params, txId });

    if (sql.includes('INSERT INTO sync_tombstones')) {
      const [entity_type, entity_id, last_revision, deleted_at, deleted_by_device_id, sync_revision, updated_at] = params;
      this.tombstones.set(`${entity_type}:${entity_id}`, {
        entity_type,
        entity_id,
        last_revision,
        deleted_at,
        deleted_by_device_id,
        sync_revision,
        updated_at,
      });
      return 1;
    }

    if (sql.includes('INSERT INTO sync_conflicts')) {
      const [
        id,
        entity_type,
        entity_id,
        conflict_kind,
        local_payload_json,
        remote_payload_json,
        base_payload_json,
        resolution_status,
        detected_at,
        resolved_at,
        sync_revision,
        sync_base_revision,
        updated_at,
      ] = params;
      this.conflicts.set(String(id), {
        id,
        entity_type,
        entity_id,
        conflict_kind,
        local_payload_json,
        remote_payload_json,
        base_payload_json,
        resolution_status,
        detected_at,
        resolved_at,
        sync_revision,
        sync_base_revision,
        updated_at,
      });
      return 1;
    }

    if (sql.includes('UPDATE sync_conflicts')) {
      const [local_payload_json, resolved_at, updated_at, id] = params;
      const existing = this.conflicts.get(String(id));
      if (existing) {
        this.conflicts.set(String(id), {
          ...existing,
          local_payload_json,
          resolution_status: 'resolved_merged',
          resolved_at,
          updated_at,
        });
        return 1;
      }
      return 0;
    }

    const insertMatch = sql.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES/);
    if (insertMatch) {
      const table = insertMatch[1];
      const cols = insertMatch[2].split(',').map((c) => c.trim());
      const row: Record<string, unknown> = {};
      cols.forEach((col, idx) => {
        row[col] = params[idx];
      });
      if (!this.tables.has(table)) {
        this.tables.set(table, new Map());
      }
      const pk = String(row.id ?? `${row.question_id ?? row.attempt_id}:${row.node_id ?? row.question_id}`);
      this.tables.get(table)!.set(pk, row);
      return 1;
    }

    return 0;
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized.includes('FROM sync_tombstones WHERE deleted_at >= ?')) {
      const since = String(params[0]);
      return Array.from(this.tombstones.values()).filter(
        (r) => String(r.deleted_at) >= since,
      ) as T[];
    }
    if (normalized.includes('FROM sync_tombstones')) {
      return Array.from(this.tombstones.values()) as T[];
    }
    if (normalized.includes('FROM sync_conflicts WHERE id = ?')) {
      const row = this.conflicts.get(String(params[0]));
      return row ? ([row] as T[]) : [];
    }
    if (normalized.includes('FROM sync_conflicts')) {
      return Array.from(this.conflicts.values()).filter(
        (r) => r.resolved_at === null && r.resolution_status === 'pending',
      ) as T[];
    }
    const selectMatch = normalized.match(/^SELECT \* FROM (\w+)$/);
    if (selectMatch) {
      const table = selectMatch[1];
      const map = this.tables.get(table);
      return map ? (Array.from(map.values()) as T[]) : [];
    }
    return [];
  }
}

describe('SqliteSyncRepository (BC-07)', () => {
  it('persists and lists tombstones with optional since filter', async () => {
    const db = new FakeSyncSqliteConnection();
    const repo = new SqliteSyncRepository(db);

    const t1: Tombstone = {
      entityType: 'questions',
      entityId: 'q-1',
      lastRevision: '1',
      deletedAt: '2026-01-01T10:00:00.000Z',
      deletedByDeviceId: 'dev-a',
    };
    const t2: Tombstone = {
      entityType: 'disciplines',
      entityId: 'd-1',
      lastRevision: '1',
      deletedAt: '2026-01-02T10:00:00.000Z',
      deletedByDeviceId: 'dev-b',
    };

    await repo.recordTombstone(t1, 'tx-1');
    await repo.recordTombstone(t2, 'tx-1');

    const all = await repo.listTombstones();
    expect(all).toHaveLength(2);

    const filtered = await repo.listTombstones('2026-01-02T00:00:00.000Z');
    expect(filtered).toMatchObject([t2]);
  });

  it('persists, finds, lists pending, and resolves sync conflicts', async () => {
    const db = new FakeSyncSqliteConnection();
    const repo = new SqliteSyncRepository(db);

    const conflict: SyncConflict = {
      id: 'conf-1',
      entityType: 'questions',
      entityId: 'q-42',
      conflictKind: 'concurrent_edit',
      localRevision: 'rev-local-2',
      remoteRevision: 'rev-remote-3',
      localPayloadJson: '{"prompt":"Local"}',
      remotePayloadJson: '{"prompt":"Remote"}',
      detectedAt: '2026-01-03T12:00:00.000Z',
      resolvedAt: null,
    };

    await repo.recordConflict(conflict, 'tx-2');

    const pending = await repo.listPendingConflicts();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      id: 'conf-1',
      entityType: 'questions',
      entityId: 'q-42',
      localRevision: 'rev-local-2',
      remoteRevision: 'rev-remote-3',
    });

    await repo.resolveConflict('conf-1', '{"prompt":"Merged"}', 'tx-3');

    const afterResolvePending = await repo.listPendingConflicts();
    expect(afterResolvePending).toHaveLength(0);

    const found = await repo.findConflictById('conf-1');
    expect(found).not.toBeNull();
    expect(found!.localPayloadJson).toBe('{"prompt":"Merged"}');
    expect(found!.resolvedAt).toBeTruthy();
  });

  it('applies remote items to primary syncable tables and blocks derived tables (Guardrail 3)', async () => {
    const db = new FakeSyncSqliteConnection();
    const repo = new SqliteSyncRepository(db);

    await repo.applyRemoteItem(
      {
        entityType: 'disciplines',
        entityId: 'disc-1',
        payloadJson: JSON.stringify({
          id: 'disc-1',
          name: 'Direito Constitucional',
          sync_revision: '01700000002000-0000-devB',
          sync_base_revision: '01700000001000-0000-devA',
          sync_content_hash: 'hash-disc-1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-02T00:00:00.000Z',
        }),
      },
      'tx-apply',
    );

    const loaded = await repo.loadLocalItems();
    expect(loaded.has('disciplines:disc-1')).toBe(true);
    expect(loaded.get('disciplines:disc-1')?.syncContentHash).toBe('hash-disc-1');

    await expect(
      repo.applyRemoteItem({
        entityType: 'derived_weak_points',
        entityId: 'wp-1',
        payloadJson: '{"id":"wp-1"}',
      }),
    ).rejects.toThrow(/Y-10/);

    await expect(
      repo.applyRemoteItem({
        entityType: 'derived_rag_chunks',
        entityId: 'chunk-1',
        payloadJson: '{"id":"chunk-1"}',
      }),
    ).rejects.toThrow(/Y-10/);
  });

  it('persists and reads Tombstone.lastRevision and SyncConflict.conflictKind (edit_vs_delete)', async () => {
    const conn = new FakeSyncSqliteConnection();
    const repo = new SqliteSyncRepository(conn);

    await repo.recordTombstone(
      {
        entityType: 'questions',
        entityId: 'q-1',
        lastRevision: '01700000002000-0000-devA',
        deletedAt: '2026-12-09T10:00:00.000Z',
        deletedByDeviceId: 'devA',
      },
      'tx-1',
    );
    const tombstones = await repo.listTombstones();
    expect(tombstones[0].lastRevision).toBe('01700000002000-0000-devA');

    await repo.recordConflict(
      {
        id: 'c-evd',
        entityType: 'questions',
        entityId: 'q-2',
        conflictKind: 'edit_vs_delete',
        localRevision: 'r-local',
        remoteRevision: 'r-remote',
        localPayloadJson: '{"id":"q-2"}',
        remotePayloadJson: '{"deleted":true}',
        basePayloadJson: null,
        detectedAt: '2026-12-09T10:05:00.000Z',
        resolvedAt: null,
      },
      'tx-1',
    );
    const pending = await repo.listPendingConflicts();
    expect(pending[0].conflictKind).toBe('edit_vs_delete');
  });

  it('accepts synced_settings, rejects sync_conflicts/derived_recovery_trackers, and deletes study_materials returning filePath/contentSha256', async () => {
    const conn = new FakeSyncSqliteConnection();
    const repo = new SqliteSyncRepository(conn);

    await expect(
      repo.applyRemoteItem({
        entityType: 'sync_conflicts',
        entityId: 'c-1',
        payloadJson: '{"id":"c-1"}',
      }),
    ).rejects.toThrow(/Y-10/);

    await expect(
      repo.applyRemoteItem({
        entityType: 'derived_recovery_trackers',
        entityId: 't-1',
        payloadJson: '{"id":"t-1"}',
      }),
    ).rejects.toThrow(/Y-10/);

    await repo.applyRemoteItem({
      entityType: 'synced_settings',
      entityId: 'synced_settings',
      payloadJson: JSON.stringify({
        id: 'synced_settings',
        active_ai_provider_id: 'gemini',
        global_ai_model_id: 'gemini-2.5-flash',
        default_correction_timing: 'on_finish',
        weak_point_config_json: '{}',
        trash_retention_days: 30,
        auto_sync_enabled: 1,
        rag_auto_index_enabled: 1,
        notifications_enabled: 1,
        daily_target_minutes: 60,
        daily_question_goal: 20,
        sync_revision: 'hlc-1',
        sync_base_revision: null,
        sync_content_hash: 'hash-1',
        updated_at: '2026-12-09T10:00:00.000Z',
      }),
    });

    const matTable = new Map<string, Record<string, unknown>>();
    matTable.set('mat-1', { id: 'mat-1', file_path: '/tmp/mat-1.md', content_sha256: 'sha-mat-1' });
    conn.tables.set('study_materials', matTable);

    const origQuery = conn.query.bind(conn);
    conn.query = async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
      if (sql.includes('FROM study_materials WHERE id = ?')) {
        const row = matTable.get(String(params[0]));
        return row ? ([row] as T[]) : [];
      }
      return origQuery<T>(sql, params);
    };

    const deleted = await repo.deleteLocalItem('study_materials', 'mat-1', 'tx-1');
    expect(deleted).toEqual({ filePath: '/tmp/mat-1.md', contentSha256: 'sha-mat-1' });
    expect(conn.executedCalls.some((c) => c.sql.includes('DELETE FROM study_materials WHERE id = ?'))).toBe(true);
  });
});
