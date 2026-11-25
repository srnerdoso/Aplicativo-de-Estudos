import { ISubjectRepository } from '../../domain/knowledge/ISubjectRepository';
import { Subject } from '../../domain/knowledge/Subject';
import { LifecycleState } from '../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { ISqliteConnection } from './ISqliteConnection';

interface SubjectRow {
  id: string;
  discipline_id: string;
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

export class SqliteSubjectRepository implements ISubjectRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(subject: Subject, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO subjects (
        id, discipline_id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        discipline_id = excluded.discipline_id,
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

    const lifecycleStatus = subject.isActive ? 'active' : 'trashed';
    const params = [
      subject.id,
      subject.disciplineId,
      subject.name,
      subject.code,
      subject.orderIndex,
      subject.description,
      JSON.stringify(subject.prerequisiteIds),
      lifecycleStatus,
      subject.lifecycle.deletedAt,
      subject.lifecycle.trashBatchId,
      subject.syncMetadata.syncRevision,
      subject.syncMetadata.syncBaseRevision,
      subject.syncMetadata.syncContentHash,
      subject.createdAt,
      subject.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string): Promise<Subject | null> {
    const rows = await this.connection.query<SubjectRow>(
      'SELECT * FROM subjects WHERE id = ? LIMIT 1',
      [id]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findByDisciplineId(disciplineId: string, includeTrashed = false): Promise<Subject[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM subjects WHERE discipline_id = ? ORDER BY rowid ASC'
      : 'SELECT * FROM subjects WHERE discipline_id = ? AND lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<SubjectRow>(sql, [disciplineId]);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async findByName(disciplineId: string, name: string): Promise<Subject | null> {
    const rows = await this.connection.query<SubjectRow>(
      'SELECT * FROM subjects WHERE discipline_id = ? AND LOWER(name) = LOWER(?) AND lifecycle_status = "active" LIMIT 1',
      [disciplineId, name.trim()]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(includeTrashed = false): Promise<Subject[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM subjects ORDER BY rowid ASC'
      : 'SELECT * FROM subjects WHERE lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<SubjectRow>(sql);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM subjects WHERE id = ?', [id], txId);
  }

  public async existsById(id: string): Promise<boolean> {
    const rows = await this.connection.query<{ cnt: number }>(
      'SELECT COUNT(1) as cnt FROM subjects WHERE id = ?',
      [id]
    );
    return (rows[0]?.cnt ?? 0) > 0;
  }

  private mapRowToEntity(row: SubjectRow): Subject {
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

    return Subject.reconstitute({
      id: row.id,
      disciplineId: row.discipline_id,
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
