import { Discipline } from '../../domain/knowledge/Discipline';
import { IDisciplineRepository } from '../../domain/knowledge/IDisciplineRepository';
import { LifecycleState } from '../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { ISqliteConnection } from './ISqliteConnection';

interface DisciplineRow {
  id: string;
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

export class SqliteDisciplineRepository implements IDisciplineRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(discipline: Discipline, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO disciplines (
        id, name, code, order_index, description, prerequisites_json, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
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

    const lifecycleStatus = discipline.isActive ? 'active' : 'trashed';
    const params = [
      discipline.id,
      discipline.name,
      discipline.code,
      discipline.orderIndex,
      discipline.description,
      JSON.stringify(discipline.prerequisiteIds),
      lifecycleStatus,
      discipline.lifecycle.deletedAt,
      discipline.lifecycle.trashBatchId,
      discipline.syncMetadata.syncRevision,
      discipline.syncMetadata.syncBaseRevision,
      discipline.syncMetadata.syncContentHash,
      discipline.createdAt,
      discipline.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string): Promise<Discipline | null> {
    const rows = await this.connection.query<DisciplineRow>(
      'SELECT * FROM disciplines WHERE id = ? LIMIT 1',
      [id]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findByName(name: string): Promise<Discipline | null> {
    const rows = await this.connection.query<DisciplineRow>(
      'SELECT * FROM disciplines WHERE LOWER(name) = LOWER(?) AND lifecycle_status = "active" LIMIT 1',
      [name.trim()]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(includeTrashed = false): Promise<Discipline[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM disciplines ORDER BY rowid ASC'
      : 'SELECT * FROM disciplines WHERE lifecycle_status = "active" ORDER BY rowid ASC';

    const rows = await this.connection.query<DisciplineRow>(sql);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM disciplines WHERE id = ?', [id], txId);
  }

  public async existsById(id: string): Promise<boolean> {
    const rows = await this.connection.query<{ cnt: number }>(
      'SELECT COUNT(1) as cnt FROM disciplines WHERE id = ?',
      [id]
    );
    return (rows[0]?.cnt ?? 0) > 0;
  }

  private mapRowToEntity(row: DisciplineRow): Discipline {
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

    return Discipline.reconstitute({
      id: row.id,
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
