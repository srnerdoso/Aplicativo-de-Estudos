import {
  IDerivedRagIndexRepository,
  IStudyMaterialRepository,
} from '../../../domain/rag/IRagRepositories';
import {
  DocumentChunk,
  IndexingStatus,
  StudyMaterial,
  StudyMaterialFormat,
} from '../../../domain/rag/StudyMaterialModels';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface StudyMaterialRow {
  id: string;
  title: string;
  format: StudyMaterialFormat;
  file_path: string;
  content_sha256: string;
  file_size_bytes: number;
  version_number: number;
  associations_json: string;
  indexing_status: IndexingStatus;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

interface DerivedRagChunkRow {
  id: string;
  material_id: string;
  material_version: number;
  chunk_index: number;
  heading_path: string;
  page_number: number | null;
  content_text: string;
  embedding_blob: string | null;
  embedding_model_id: string;
  created_at: string;
}

/**
 * Sanitizes natural-language user queries for SQLite FTS5 MATCH.
 * Extracts Unicode letter/digit tokens (including ordinal indicators like º/ª)
 * and quotes each token joined by OR to avoid FTS5 syntax errors on punctuation
 * or operators (?, (, ), *, :, -, ").
 */
export function sanitizeFts5Query(rawQuery: string): string {
  const tokens = rawQuery.match(/[\p{L}\p{N}ºª]+/gu) ?? [];
  const uniqueTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTokens.length === 0) {
    return '';
  }
  return uniqueTokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ');
}

export class SqliteStudyMaterialRepository implements IStudyMaterialRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(material: StudyMaterial, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO study_materials (
        id, title, format, file_path, content_sha256, file_size_bytes,
        version_number, associations_json, indexing_status, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        format = excluded.format,
        file_path = excluded.file_path,
        content_sha256 = excluded.content_sha256,
        file_size_bytes = excluded.file_size_bytes,
        version_number = excluded.version_number,
        associations_json = excluded.associations_json,
        indexing_status = excluded.indexing_status,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const associationsPayload = material.associations.map((a) => ({
      disciplineId: a.disciplineId,
      subjectId: a.subjectId,
      subtopicId: a.subtopicId,
    }));

    const params = [
      material.id,
      material.title,
      material.format,
      material.filePath,
      material.contentSha256,
      material.fileSizeBytes,
      material.versionNumber,
      JSON.stringify(associationsPayload),
      material.indexingStatus,
      material.lifecycle.isActive() ? 'active' : 'trashed',
      material.lifecycle.deletedAt,
      material.lifecycle.trashBatchId,
      material.syncMetadata.syncRevision,
      material.syncMetadata.syncBaseRevision,
      material.syncMetadata.syncContentHash,
      material.createdAt,
      material.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string, txId?: string | null): Promise<StudyMaterial | null> {
    const rows = await this.connection.query<StudyMaterialRow>(
      'SELECT * FROM study_materials WHERE id = ? LIMIT 1',
      [id],
      txId,
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findByContentSha256(
    contentSha256: string,
    txId?: string | null,
  ): Promise<StudyMaterial | null> {
    const rows = await this.connection.query<StudyMaterialRow>(
      "SELECT * FROM study_materials WHERE content_sha256 = ? AND lifecycle_status = 'active' LIMIT 1",
      [contentSha256],
      txId,
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(includeTrashed = false, txId?: string | null): Promise<StudyMaterial[]> {
    const sql = includeTrashed
      ? 'SELECT * FROM study_materials ORDER BY created_at DESC'
      : "SELECT * FROM study_materials WHERE lifecycle_status = 'active' ORDER BY created_at DESC";
    const rows = await this.connection.query<StudyMaterialRow>(sql, [], txId);
    return rows.map((row) => this.mapRowToEntity(row));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM study_materials WHERE id = ?', [id], txId);
  }

  private mapRowToEntity(row: StudyMaterialRow): StudyMaterial {
    let parsedAssociations: Array<{
      disciplineId: string;
      subjectId?: string | null;
      subtopicId?: string | null;
    }> = [];
    try {
      parsedAssociations = JSON.parse(row.associations_json || '[]');
    } catch {
      parsedAssociations = [];
    }

    const associations = parsedAssociations
      .filter((a) => a && typeof a.disciplineId === 'string' && a.disciplineId.trim().length > 0)
      .map(
        (a) =>
          new KnowledgeNodeRef({
            disciplineId: a.disciplineId,
            subjectId: a.subjectId ?? null,
            subtopicId: a.subtopicId ?? null,
          }),
      );

    const lifecycle =
      row.lifecycle_status === 'trashed'
        ? LifecycleState.trashed(
            row.deleted_at ?? row.updated_at,
            row.trash_batch_id ?? 'unknown-batch',
          )
        : LifecycleState.active();

    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    return StudyMaterial.reconstitute({
      id: row.id,
      title: row.title,
      format: row.format,
      filePath: row.file_path,
      contentSha256: row.content_sha256,
      fileSizeBytes: row.file_size_bytes,
      versionNumber: row.version_number,
      associations,
      indexingStatus: row.indexing_status,
      lifecycle,
      syncMetadata,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }
}

export interface RagChunkBatchPayload {
  id: string;
  materialId: string;
  materialVersion: number;
  chunkIndex: number;
  headingPath: string;
  pageNumber: number | null;
  contentText: string;
  embeddingBlob: string | null;
  embeddingModelId: string;
  createdAt: string;
}

export type RagChunksBatchReplaceFn = (
  materialId: string,
  chunks: ReadonlyArray<RagChunkBatchPayload>,
) => Promise<number>;

export const DEFAULT_CHUNK_MICRO_BATCH_SIZE = 75;

export class SqliteDerivedRagIndexRepository implements IDerivedRagIndexRepository {
  private readonly microBatchSize: number;

  constructor(
    private readonly connection: ISqliteConnection,
    private readonly batchReplaceFn?: RagChunksBatchReplaceFn,
    microBatchSize = DEFAULT_CHUNK_MICRO_BATCH_SIZE,
  ) {
    this.microBatchSize = Math.min(100, Math.max(50, Math.floor(microBatchSize)));
  }

  public async replaceChunksForMaterial(
    materialId: string,
    chunks: ReadonlyArray<DocumentChunk>,
  ): Promise<void> {
    if (this.batchReplaceFn) {
      const payload: RagChunkBatchPayload[] = chunks.map((chunk) => ({
        id: chunk.id,
        materialId: chunk.materialId,
        materialVersion: chunk.materialVersion,
        chunkIndex: chunk.chunkIndex,
        headingPath: chunk.headingPath,
        pageNumber: chunk.pageNumber,
        contentText: chunk.contentText,
        embeddingBlob:
          chunk.embeddingVector.length > 0 ? JSON.stringify(chunk.embeddingVector) : null,
        embeddingModelId: chunk.embeddingModelId,
        createdAt: chunk.createdAt,
      }));
      await this.batchReplaceFn(materialId, payload);
      return;
    }

    await this.deleteChunksForMaterial(materialId);

    for (let i = 0; i < chunks.length; i += this.microBatchSize) {
      const batch = chunks.slice(i, i + this.microBatchSize);

      const chunkPlaceholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const chunkParams: unknown[] = [];
      for (const chunk of batch) {
        const embeddingSerialized =
          chunk.embeddingVector.length > 0 ? JSON.stringify(chunk.embeddingVector) : null;
        chunkParams.push(
          chunk.id,
          chunk.materialId,
          chunk.materialVersion,
          chunk.chunkIndex,
          chunk.headingPath,
          chunk.pageNumber,
          chunk.contentText,
          embeddingSerialized,
          chunk.embeddingModelId,
          chunk.createdAt,
        );
      }

      await this.connection.execute(
        `
          INSERT INTO derived_rag_chunks (
            id, material_id, material_version, chunk_index, heading_path,
            page_number, content_text, embedding_blob, embedding_model_id, created_at
          ) VALUES ${chunkPlaceholders}
        `,
        chunkParams,
      );

      const ftsPlaceholders = batch.map(() => '(?, ?, ?, ?)').join(', ');
      const ftsParams: unknown[] = [];
      for (const chunk of batch) {
        ftsParams.push(chunk.id, chunk.materialId, chunk.headingPath, chunk.contentText);
      }

      await this.connection.execute(
        `
          INSERT INTO derived_rag_chunks_fts (
            chunk_id, material_id, heading_path, content_text
          ) VALUES ${ftsPlaceholders}
        `,
        ftsParams,
      );
    }
  }

  public async deleteChunksForMaterial(materialId: string): Promise<void> {
    await this.connection.execute(
      'DELETE FROM derived_rag_chunks_fts WHERE material_id = ?',
      [materialId],
    );
    await this.connection.execute(
      'DELETE FROM derived_rag_chunks WHERE material_id = ?',
      [materialId],
    );
  }

  public async searchLexicalFts(
    query: string,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]> {
    const sanitized = sanitizeFts5Query(query);
    if (!sanitized) {
      return [];
    }

    if (materialIds && materialIds.length === 0) {
      return [];
    }

    let sql = `
      SELECT c.*
      FROM derived_rag_chunks_fts f
      INNER JOIN derived_rag_chunks c ON c.id = f.chunk_id
      WHERE derived_rag_chunks_fts MATCH ?
    `;
    const params: unknown[] = [sanitized];

    if (materialIds && materialIds.length > 0) {
      const placeholders = materialIds.map(() => '?').join(', ');
      sql += ` AND c.material_id IN (${placeholders})`;
      params.push(...materialIds);
    }

    sql += ' ORDER BY bm25(derived_rag_chunks_fts) ASC LIMIT ?';
    params.push(limit);

    const rows = await this.connection.query<DerivedRagChunkRow>(sql, params);
    return rows.map((row) => this.mapRowToChunk(row));
  }

  public async searchSemanticVector(
    query: string | ReadonlyArray<number>,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]> {
    if (typeof query === 'string') {
      return this.searchLexicalFts(query, limit, materialIds);
    }

    if (materialIds && materialIds.length === 0) {
      return [];
    }

    let sql = 'SELECT * FROM derived_rag_chunks';
    const params: unknown[] = [];

    if (materialIds && materialIds.length > 0) {
      const placeholders = materialIds.map(() => '?').join(', ');
      sql += ` WHERE material_id IN (${placeholders})`;
      params.push(...materialIds);
    }

    const rows = await this.connection.query<DerivedRagChunkRow>(sql, params);
    const chunks = rows.map((row) => this.mapRowToChunk(row));

    const cosineSim = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
      if (!a.length || !b.length || a.length !== b.length) return 0;
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
      }
      return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
    };

    return chunks
      .map((chunk) => ({
        chunk,
        score: chunk.embeddingVector.length ? cosineSim(query, chunk.embeddingVector) : 0,
      }))
      .filter((item) => item.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((item) => item.chunk);
  }

  public async findChunkById(chunkId: string): Promise<DocumentChunk | null> {
    const rows = await this.connection.query<DerivedRagChunkRow>(
      'SELECT * FROM derived_rag_chunks WHERE id = ? LIMIT 1',
      [chunkId],
    );
    if (rows.length === 0) return null;
    return this.mapRowToChunk(rows[0]);
  }

  public async listChunksForMaterial(materialId: string): Promise<DocumentChunk[]> {
    const rows = await this.connection.query<DerivedRagChunkRow>(
      'SELECT * FROM derived_rag_chunks WHERE material_id = ? ORDER BY chunk_index ASC',
      [materialId],
    );
    return rows.map((row) => this.mapRowToChunk(row));
  }

  public async clearAll(): Promise<void> {
    await this.connection.execute('DELETE FROM derived_rag_chunks_fts');
    await this.connection.execute('DELETE FROM derived_rag_chunks');
  }

  private mapRowToChunk(row: DerivedRagChunkRow): DocumentChunk {
    let embeddingVector: number[] = [];
    if (row.embedding_blob) {
      try {
        const parsed = JSON.parse(row.embedding_blob);
        if (Array.isArray(parsed)) {
          embeddingVector = parsed;
        }
      } catch {
        embeddingVector = [];
      }
    }

    return {
      id: row.id,
      materialId: row.material_id,
      materialVersion: row.material_version,
      chunkIndex: row.chunk_index,
      headingPath: row.heading_path,
      pageNumber: row.page_number,
      contentText: row.content_text,
      embeddingVector,
      embeddingModelId: row.embedding_model_id,
      createdAt: row.created_at,
    };
  }
}
