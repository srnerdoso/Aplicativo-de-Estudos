import { ISubtopicRepository } from '../../domain/knowledge/ISubtopicRepository';
import { Subtopic } from '../../domain/knowledge/Subtopic';
import { LifecycleState } from '../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { ISqliteConnection } from './ISqliteConnection';

interface SubtopicRow {
  id: string;
  subject_id: string;
  parent_subtopic_id: string | null;
  name: string;
  code?: string;
  order_index?: number;
  description: string;
  prerequisites_json: string;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

export class SqliteSubtopicRepository implements ISubtopicRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(subtopic: Subtopic, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO subtopics (
        id, subject_id, parent_subtopic_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        subject_id = excluded.subject_id,
        parent_subtopic_id = excluded.parent_subtopic_id,
        name = excluded.name,
        code = excluded.code,
        order_index = excluded.order_index,
        description = excluded.description,
        prerequisites_json = excluded.prerequisites_json,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const lifecycleStatus = subtopic.isActive ? 'active' : 'trashed';
    const params = [
      subtopic.id,
      subtopic.subjectId,
      subtopic.parentSubtopicId,
      subtopic.name,
      subtopic.code,
      subtopic.orderIndex,
      subtopic.description,
      JSON.stringify(subtopic.prerequisiteIds),
      lifecycleStatus,
      subtopic.lifecycle.deletedAt,
      subtopic.lifecycle.trashBatchId,
      subtopic.syncMetadata.syncRevision,
      subtopic.syncMetadata.syncBaseRevision,
      subtopic.syncMetadata.syncContentHash,
      subtopic.createdAt,
      subtopic.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string): Promise<Subtopic | null> {
    const rows = await this.connection.query<SubtopicRow>(
      'SELECT * FROM subtopics WHERE id = ? LIMIT 1',
      [id]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findBySubjectId(subjectId: string, includeTrashed = false): Promise<Subtopic[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM subtopics WHERE subject_id = ? ORDER BY rowid ASC'
      : 'SELECT * FROM subtopics WHERE subject_id = ? AND lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<SubtopicRow>(sql, [subjectId]);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async findByParentSubtopicId(
    parentSubtopicId: string,
    includeTrashed = false
  ): Promise<Subtopic[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM subtopics WHERE parent_subtopic_id = ? ORDER BY rowid ASC'
      : 'SELECT * FROM subtopics WHERE parent_subtopic_id = ? AND lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<SubtopicRow>(sql, [parentSubtopicId]);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async findByName(
    subjectId: string,
    parentSubtopicId: string | null,
    name: string
  ): Promise<Subtopic | null> {
    const sql = parentSubtopicId === null
      ? 'SELECT * FROM subtopics WHERE subject_id = ? AND parent_subtopic_id IS NULL AND LOWER(name) = LOWER(?) AND lifecycle_status = "active" LIMIT 1'
      : 'SELECT * FROM subtopics WHERE subject_id = ? AND parent_subtopic_id = ? AND LOWER(name) = LOWER(?) AND lifecycle_status = "active" LIMIT 1';

    const params = parentSubtopicId === null
      ? [subjectId, name.trim()]
      : [subjectId, parentSubtopicId, name.trim()];

    const rows = await this.connection.query<SubtopicRow>(sql, params);
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(includeTrashed = false): Promise<Subtopic[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM subtopics ORDER BY rowid ASC'
      : 'SELECT * FROM subtopics WHERE lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<SubtopicRow>(sql);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM subtopics WHERE id = ?', [id], txId);
  }

  public async existsById(id: string): Promise<boolean> {
    const rows = await this.connection.query<{ cnt: number }>(
      'SELECT COUNT(1) as cnt FROM subtopics WHERE id = ?',
      [id]
    );
    return (rows[0]?.cnt ?? 0) > 0;
  }

  private mapRowToEntity(row: SubtopicRow): Subtopic {
    const prereqs: string[] = JSON.parse(row.prerequisites_json || '[]');
    const lifecycle =
      row.lifecycle_status === 'trashed'
        ? LifecycleState.trashed(
            row.deleted_at ?? new Date().toISOString(),
            row.trash_batch_id ?? 'unknown-batch'
          )
        : LifecycleState.active();

    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    return Subtopic.reconstitute({
      id: row.id,
      subjectId: row.subject_id,
      parentSubtopicId: row.parent_subtopic_id,
      name: row.name,
      code: row.code ?? '',
      orderIndex: row.order_index ?? 0,
      description: row.description,
      prerequisiteIds: prereqs,
      lifecycle,
      syncMetadata,
      createdAt: row.created_at,
    });
  }
}
