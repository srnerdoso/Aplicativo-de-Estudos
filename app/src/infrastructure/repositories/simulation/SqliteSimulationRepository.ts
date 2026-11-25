import {
  ISimulationRepository,
  SimulationFilter,
} from '../../../domain/simulation/ISimulationRepository';
import {
  CorrectionTiming,
  Simulation,
  SimulationMode,
} from '../../../domain/simulation/Simulation';
import {
  SelectionCriteria,
  SelectionCriteriaProps,
} from '../../../domain/simulation/SelectionCriteria';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface SimulationRow {
  id: string;
  title: string;
  description: string;
  mode: SimulationMode;
  selection_criteria_json: string | null;
  fixed_question_ids_json: string;
  time_limit_seconds: number | null;
  correction_timing?: CorrectionTiming;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

export class SqliteSimulationRepository implements ISimulationRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  private mapRowToEntity(row: SimulationRow): Simulation {
    let selectionCriteria: SelectionCriteria | null = null;
    if (row.selection_criteria_json) {
      const parsed = JSON.parse(row.selection_criteria_json) as SelectionCriteriaProps & {
        nodeRefs?: Array<{ disciplineId: string; subjectId: string | null; subtopicId: string | null }>;
      };
      const nodeRefs = (parsed.nodeRefs ?? []).map(
        (n) =>
          new KnowledgeNodeRef({
            disciplineId: n.disciplineId,
            subjectId: n.subjectId,
            subtopicId: n.subtopicId,
          })
      );
      selectionCriteria = new SelectionCriteria({
        ...parsed,
        nodeRefs,
      });
    }

    const fixedQuestionIds = JSON.parse(row.fixed_question_ids_json || '[]') as string[];

    const lifecycle =
      row.lifecycle_status === 'trashed' && row.deleted_at && row.trash_batch_id
        ? LifecycleState.trashed(row.deleted_at, row.trash_batch_id)
        : LifecycleState.active();

    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision,
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    return Simulation.reconstitute({
      id: row.id,
      title: row.title,
      description: row.description || '',
      mode: row.mode,
      selectionCriteria,
      fixedQuestionIds,
      timeLimitSeconds: row.time_limit_seconds,
      correctionTiming: (row.correction_timing ?? 'on_finish') as CorrectionTiming,
      lifecycle,
      syncMetadata,
      createdAt: row.created_at,
    });
  }

  public async save(simulation: Simulation, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO simulations (
        id, title, description, mode, selection_criteria_json,
        fixed_question_ids_json, time_limit_seconds, correction_timing, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        mode = excluded.mode,
        selection_criteria_json = excluded.selection_criteria_json,
        fixed_question_ids_json = excluded.fixed_question_ids_json,
        time_limit_seconds = excluded.time_limit_seconds,
        correction_timing = excluded.correction_timing,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const params = [
      simulation.id,
      simulation.title,
      simulation.description,
      simulation.mode,
      simulation.selectionCriteria
        ? JSON.stringify(simulation.selectionCriteria.toSnapshot())
        : null,
      JSON.stringify(simulation.fixedQuestionIds),
      simulation.timeLimitSeconds,
      simulation.correctionTiming,
      simulation.lifecycle.isActive() ? 'active' : 'trashed',
      simulation.lifecycle.deletedAt,
      simulation.lifecycle.trashBatchId,
      simulation.syncMetadata.syncRevision,
      simulation.syncMetadata.syncBaseRevision,
      simulation.syncMetadata.syncContentHash,
      simulation.createdAt,
      simulation.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string, txId?: string | null): Promise<Simulation | null> {
    const sql = `SELECT * FROM simulations WHERE id = ? LIMIT 1;`;
    const rows = await this.connection.query<SimulationRow>(sql, [id], txId);
    if (!rows || rows.length === 0) {
      return null;
    }
    return this.mapRowToEntity(rows[0]);
  }

  public async findByFilter(
    filter?: SimulationFilter,
    txId?: string | null
  ): Promise<Simulation[]> {
    let sql = `SELECT * FROM simulations WHERE 1=1`;
    const params: unknown[] = [];

    if (!filter?.includeTrashed) {
      sql += ` AND lifecycle_status = 'active'`;
    }

    if (filter?.mode) {
      sql += ` AND mode = ?`;
      params.push(filter.mode);
    }

    if (filter?.trashBatchId) {
      sql += ` AND trash_batch_id = ?`;
      params.push(filter.trashBatchId);
    }

    sql += ` ORDER BY created_at DESC`;

    if (filter?.limit !== undefined) {
      sql += ` LIMIT ?`;
      params.push(filter.limit);
      if (filter?.offset !== undefined) {
        sql += ` OFFSET ?`;
        params.push(filter.offset);
      }
    }

    const rows = await this.connection.query<SimulationRow>(sql, params, txId);
    return (rows || []).map((r) => this.mapRowToEntity(r));
  }

  public async listAll(includeTrashed = false, txId?: string | null): Promise<Simulation[]> {
    return this.findByFilter({ includeTrashed }, txId);
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute(`DELETE FROM simulations WHERE id = ?;`, [id], txId);
  }
}
