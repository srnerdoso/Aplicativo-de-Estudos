import {
  AppliedSyncItem,
  ISyncLocalStatePort,
  ISyncRepository,
} from '../../../domain/sync/ISyncRepositories';
import {
  SyncConflict,
  SyncEngineService,
  SyncItemDescriptor,
  Tombstone,
} from '../../../domain/sync/SyncDomainModels';
import { ISqliteConnection } from '../ISqliteConnection';

interface TombstoneRow {
  entity_type: string;
  entity_id: string;
  deleted_at: string;
  deleted_by_device_id: string;
}

interface ConflictRow {
  id: string;
  entity_type: string;
  entity_id: string;
  local_payload_json: string;
  remote_payload_json: string;
  base_payload_json: string | null;
  resolution_status: string;
  detected_at: string;
  resolved_at: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
}

interface PrimaryTableSchema {
  readonly primaryKey: readonly string[];
  readonly columns: readonly string[];
}

/**
 * Exact column definitions for the 14 primary syncable tables (Guardrail 3).
 * Derived tables (derived_weak_points, derived_rag_chunks, derived_rag_chunks_fts)
 * are strictly excluded.
 */
const PRIMARY_SYNCABLE_TABLES: Readonly<Record<string, PrimaryTableSchema>> = {
  disciplines: {
    primaryKey: ['id'],
    columns: [
      'id',
      'name',
      'code',
      'order_index',
      'description',
      'prerequisites_json',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  subjects: {
    primaryKey: ['id'],
    columns: [
      'id',
      'discipline_id',
      'name',
      'code',
      'order_index',
      'description',
      'prerequisites_json',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  subtopics: {
    primaryKey: ['id'],
    columns: [
      'id',
      'subject_id',
      'parent_subtopic_id',
      'name',
      'code',
      'order_index',
      'description',
      'prerequisites_json',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  questions: {
    primaryKey: ['id'],
    columns: [
      'id',
      'version',
      'question_type',
      'prompt',
      'statement_format',
      'difficulty',
      'difficulty_source',
      'publication_status',
      'origin_kind',
      'content_json',
      'explanation',
      'tags_json',
      'bibliography_reference',
      'bibliography_page',
      'exact_fingerprint',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  question_classifications: {
    primaryKey: ['question_id', 'node_kind', 'node_id'],
    columns: [
      'question_id',
      'node_kind',
      'node_id',
      'created_at',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'updated_at',
    ],
  },
  simulations: {
    primaryKey: ['id'],
    columns: [
      'id',
      'title',
      'description',
      'mode',
      'selection_criteria_json',
      'fixed_question_ids_json',
      'time_limit_seconds',
      'correction_timing',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  attempts: {
    primaryKey: ['id'],
    columns: [
      'id',
      'simulation_id',
      'status',
      'current_question_index',
      'started_at',
      'paused_at',
      'finished_at',
      'elapsed_seconds',
      'score_percentage',
      'correct_count',
      'total_questions',
      'result_json',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  attempt_responses: {
    primaryKey: ['attempt_id', 'question_id'],
    columns: [
      'attempt_id',
      'question_id',
      'position_index',
      'question_snapshot_json',
      'submitted_answer_json',
      'evaluation_json',
      'is_correct',
      'score_awarded',
      'time_spent_seconds',
      'flagged_for_review',
      'answered_at',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'updated_at',
    ],
  },
  answer_revisions: {
    primaryKey: ['id'],
    columns: [
      'id',
      'attempt_id',
      'question_id',
      'previous_answer_json',
      'new_answer_json',
      'previous_is_correct',
      'new_is_correct',
      'previous_score',
      'new_score',
      'reason',
      'amended_at',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'updated_at',
    ],
  },
  study_materials: {
    primaryKey: ['id'],
    columns: [
      'id',
      'title',
      'format',
      'file_path',
      'content_sha256',
      'file_size_bytes',
      'version_number',
      'associations_json',
      'indexing_status',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  skills: {
    primaryKey: ['id'],
    columns: [
      'id',
      'slug',
      'name',
      'description',
      'manifest_json',
      'enabled',
      'is_builtin',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  ai_conversations: {
    primaryKey: ['id'],
    columns: [
      'id',
      'title',
      'context_bundle_json',
      'messages_json',
      'staged_operations_json',
      'lifecycle_status',
      'deleted_at',
      'trash_batch_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'created_at',
      'updated_at',
    ],
  },
  sync_tombstones: {
    primaryKey: ['entity_type', 'entity_id'],
    columns: [
      'entity_type',
      'entity_id',
      'deleted_at',
      'deleted_by_device_id',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'updated_at',
    ],
  },
  sync_conflicts: {
    primaryKey: ['id'],
    columns: [
      'id',
      'entity_type',
      'entity_id',
      'local_payload_json',
      'remote_payload_json',
      'base_payload_json',
      'resolution_status',
      'detected_at',
      'resolved_at',
      'sync_revision',
      'sync_base_revision',
      'sync_content_hash',
      'updated_at',
    ],
  },
};

const DATA_ENTITY_TABLES = [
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
] as const;

function buildEntityId(table: string, row: Record<string, unknown>): string {
  const schema = PRIMARY_SYNCABLE_TABLES[table];
  if (!schema) return String(row.id ?? '');
  return schema.primaryKey.map((col) => String(row[col] ?? '')).join(':');
}

export class SqliteSyncRepository implements ISyncRepository, ISyncLocalStatePort {
  constructor(private readonly db: ISqliteConnection) {}

  async recordTombstone(tombstone: Tombstone, txId?: string | null): Promise<void> {
    SyncEngineService.assertSyncableEntityType(tombstone.entityType);
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO sync_tombstones (
        entity_type,
        entity_id,
        deleted_at,
        deleted_by_device_id,
        sync_revision,
        sync_base_revision,
        sync_content_hash,
        updated_at
      ) VALUES (?, ?, ?, ?, '1', '0', '', ?)
      ON CONFLICT(entity_type, entity_id) DO UPDATE SET
        deleted_at = excluded.deleted_at,
        deleted_by_device_id = excluded.deleted_by_device_id,
        updated_at = excluded.updated_at`,
      [
        tombstone.entityType,
        tombstone.entityId,
        tombstone.deletedAt,
        tombstone.deletedByDeviceId,
        now,
      ],
      txId,
    );
  }

  async listTombstones(since?: string, txId?: string | null): Promise<Tombstone[]> {
    const rows = since
      ? await this.db.query<TombstoneRow>(
          `SELECT entity_type, entity_id, deleted_at, deleted_by_device_id
           FROM sync_tombstones
           WHERE deleted_at >= ?
           ORDER BY deleted_at ASC`,
          [since],
          txId,
        )
      : await this.db.query<TombstoneRow>(
          `SELECT entity_type, entity_id, deleted_at, deleted_by_device_id
           FROM sync_tombstones
           ORDER BY deleted_at ASC`,
          [],
          txId,
        );

    return rows.map((r) => ({
      entityType: r.entity_type,
      entityId: r.entity_id,
      deletedAt: r.deleted_at,
      deletedByDeviceId: r.deleted_by_device_id,
    }));
  }

  async recordConflict(conflict: SyncConflict, txId?: string | null): Promise<void> {
    SyncEngineService.assertSyncableEntityType(conflict.entityType);
    const now = new Date().toISOString();
    const resolutionStatus = conflict.resolvedAt ? 'resolved_merged' : 'pending';
    await this.db.execute(
      `INSERT INTO sync_conflicts (
        id,
        entity_type,
        entity_id,
        local_payload_json,
        remote_payload_json,
        base_payload_json,
        resolution_status,
        detected_at,
        resolved_at,
        sync_revision,
        sync_base_revision,
        sync_content_hash,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, '', ?)
      ON CONFLICT(id) DO UPDATE SET
        local_payload_json = excluded.local_payload_json,
        remote_payload_json = excluded.remote_payload_json,
        resolution_status = excluded.resolution_status,
        resolved_at = excluded.resolved_at,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        updated_at = excluded.updated_at`,
      [
        conflict.id,
        conflict.entityType,
        conflict.entityId,
        conflict.localPayloadJson,
        conflict.remotePayloadJson,
        resolutionStatus,
        conflict.detectedAt,
        conflict.resolvedAt ?? null,
        conflict.remoteRevision,
        conflict.localRevision,
        now,
      ],
      txId,
    );
  }

  async listPendingConflicts(txId?: string | null): Promise<SyncConflict[]> {
    const rows = await this.db.query<ConflictRow>(
      `SELECT id, entity_type, entity_id, local_payload_json, remote_payload_json,
              base_payload_json, resolution_status, detected_at, resolved_at,
              sync_revision, sync_base_revision
       FROM sync_conflicts
       WHERE resolved_at IS NULL AND resolution_status = 'pending'
       ORDER BY detected_at ASC`,
      [],
      txId,
    );

    return rows.map((r) => this.mapConflictRow(r));
  }

  async findConflictById(
    conflictId: string,
    txId?: string | null,
  ): Promise<SyncConflict | null> {
    const rows = await this.db.query<ConflictRow>(
      `SELECT id, entity_type, entity_id, local_payload_json, remote_payload_json,
              base_payload_json, resolution_status, detected_at, resolved_at,
              sync_revision, sync_base_revision
       FROM sync_conflicts
       WHERE id = ?
       LIMIT 1`,
      [conflictId],
      txId,
    );

    return rows.length > 0 ? this.mapConflictRow(rows[0]) : null;
  }

  async resolveConflict(
    conflictId: string,
    resolvedPayloadJson: string,
    txId?: string | null,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db.execute(
      `UPDATE sync_conflicts
       SET local_payload_json = ?,
           resolution_status = 'resolved_merged',
           resolved_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [resolvedPayloadJson, now, now, conflictId],
      txId,
    );
  }

  async applyRemoteItem(item: AppliedSyncItem, txId?: string | null): Promise<void> {
    SyncEngineService.assertSyncableEntityType(item.entityType);
    const schema = PRIMARY_SYNCABLE_TABLES[item.entityType];
    if (!schema) {
      throw new Error(`Unsupported syncable table '${item.entityType}'.`);
    }

    const parsed = JSON.parse(item.payloadJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(
        `Invalid sync payload for '${item.entityType}:${item.entityId}': expected JSON object.`,
      );
    }

    const rowData: Record<string, unknown> = { ...parsed };
    if (schema.primaryKey.length === 1 && schema.primaryKey[0] === 'id' && rowData.id === undefined) {
      rowData.id = item.entityId;
    }

    const allowedCols = schema.columns.filter((col) => rowData[col] !== undefined);
    if (allowedCols.length === 0) {
      throw new Error(
        `Sync payload for '${item.entityType}:${item.entityId}' contains no valid columns.`,
      );
    }

    const placeholders = allowedCols.map(() => '?').join(', ');
    const conflictTarget = schema.primaryKey.join(', ');
    const updateCols = allowedCols.filter((col) => !schema.primaryKey.includes(col));
    const updateClause =
      updateCols.length > 0
        ? `DO UPDATE SET ${updateCols.map((col) => `${col} = excluded.${col}`).join(', ')}`
        : 'DO NOTHING';

    const sql = `INSERT INTO ${item.entityType} (${allowedCols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictTarget}) ${updateClause}`;
    const params = allowedCols.map((col) => rowData[col]);

    await this.db.execute(sql, params, txId);
  }

  async loadLocalItems(txId?: string | null): Promise<Map<string, SyncItemDescriptor>> {
    const items = new Map<string, SyncItemDescriptor>();

    for (const table of DATA_ENTITY_TABLES) {
      const rows = await this.db.query<Record<string, unknown>>(
        `SELECT * FROM ${table}`,
        [],
        txId,
      );

      for (const row of rows) {
        const entityId = buildEntityId(table, row);
        if (!entityId) continue;

        const key = `${table}:${entityId}`;
        items.set(key, {
          entityType: table,
          entityId,
          syncRevision: String(row.sync_revision ?? '1'),
          syncBaseRevision:
            row.sync_base_revision !== undefined && row.sync_base_revision !== null
              ? String(row.sync_base_revision)
              : null,
          syncContentHash: String(row.sync_content_hash ?? ''),
          payloadJson: JSON.stringify(row),
        });
      }
    }

    return items;
  }

  private mapConflictRow(row: ConflictRow): SyncConflict {
    return {
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      localRevision: row.sync_base_revision ?? '0',
      remoteRevision: row.sync_revision,
      localPayloadJson: row.local_payload_json,
      remotePayloadJson: row.remote_payload_json,
      detectedAt: row.detected_at,
      resolvedAt: row.resolved_at,
    };
  }
}
