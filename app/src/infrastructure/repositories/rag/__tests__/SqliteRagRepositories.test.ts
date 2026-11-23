import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ISqliteConnection } from '../../ISqliteConnection';
import {
  SqliteStudyMaterialRepository,
  SqliteDerivedRagIndexRepository,
  sanitizeFts5Query,
} from '../SqliteRagRepositories';
import { DocumentChunk, StudyMaterial } from '../../../../domain/rag/StudyMaterialModels';
import { SyncMetadata } from '../../../../domain/shared/SyncMetadata';
import { KnowledgeNodeRef } from '../../../../domain/shared/KnowledgeNodeRef';

function createMockConnection() {
  const execute = vi.fn<ISqliteConnection['execute']>().mockResolvedValue(1);
  const query = vi.fn<ISqliteConnection['query']>().mockResolvedValue([]);
  return { execute, query };
}

describe('sanitizeFts5Query', () => {
  it('sanitizes punctuation and FTS5 operators into safe quoted tokens', () => {
    const result = sanitizeFts5Query('o que é art. 5º (CF/88)? "teste"* -excluir:foo');
    expect(result).not.toContain('?');
    expect(result).not.toContain('(');
    expect(result).not.toContain(')');
    expect(result).not.toContain('*');
    expect(result).not.toContain(':');
    expect(result).toContain('"art"');
    expect(result).toContain('"5º"');
    expect(result).toContain('"CF"');
    expect(result).toContain('"88"');
  });

  it('returns empty string when input contains only punctuation or whitespace', () => {
    expect(sanitizeFts5Query('   ??? () * : -  ')).toBe('');
    expect(sanitizeFts5Query('')).toBe('');
  });
});

describe('SqliteStudyMaterialRepository', () => {
  let conn: ReturnType<typeof createMockConnection>;
  let repo: SqliteStudyMaterialRepository;

  beforeEach(() => {
    conn = createMockConnection();
    repo = new SqliteStudyMaterialRepository(conn as unknown as ISqliteConnection);
  });

  it('saves a StudyMaterial with all study_materials columns and upsert', async () => {
    const syncMeta = SyncMetadata.createInitial('1000-0-dev1', 'sha-abc', '2026-11-21T10:00:00Z');
    const material = StudyMaterial.create({
      id: 'mat-1',
      title: 'Direito Constitucional',
      format: 'pdf',
      filePath: 'materials/const.pdf',
      contentSha256: 'sha-abc',
      fileSizeBytes: 2048,
      associations: [new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: null, subtopicId: null })],
      syncMetadata: syncMeta,
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T10:00:00Z',
    });
    material.markIndexingReady();

    await repo.save(material, 'tx-1');

    expect(conn.execute).toHaveBeenCalledTimes(1);
    const [sql, params, txId] = conn.execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO study_materials');
    expect(sql).toContain('ON CONFLICT(id) DO UPDATE SET');
    expect(txId).toBe('tx-1');
    expect(params).toEqual([
      'mat-1',
      'Direito Constitucional',
      'pdf',
      'materials/const.pdf',
      'sha-abc',
      2048,
      1,
      JSON.stringify([{ disciplineId: 'disc-1', subjectId: null, subtopicId: null }]),
      'ready',
      'active',
      null,
      null,
      '1000-0-dev1',
      null,
      'sha-abc',
      '2026-11-21T10:00:00Z',
      material.updatedAt,
    ]);
  });

  it('finds material by id and reconstitutes entity', async () => {
    conn.query.mockResolvedValueOnce([
      {
        id: 'mat-1',
        title: 'Resumo Penal',
        format: 'md',
        file_path: 'materials/penal.md',
        content_sha256: 'sha-penal',
        file_size_bytes: 512,
        version_number: 2,
        associations_json: JSON.stringify([{ disciplineId: 'disc-1', subjectId: 'subj-1', subtopicId: null }]),
        indexing_status: 'ready',
        lifecycle_status: 'active',
        deleted_at: null,
        trash_batch_id: null,
        sync_revision: '2',
        sync_base_revision: '1',
        sync_content_hash: 'sha-penal',
        created_at: '2026-11-20T10:00:00Z',
        updated_at: '2026-11-21T10:00:00Z',
      },
    ]);

    const found = await repo.findById('mat-1');
    expect(found).not.toBeNull();
    expect(found!.id).toBe('mat-1');
    expect(found!.title).toBe('Resumo Penal');
    expect(found!.format).toBe('md');
    expect(found!.versionNumber).toBe(2);
    expect(found!.associations).toHaveLength(1);
    expect(found!.associations[0].kind).toBe('subject');
    expect(found!.associations[0].id).toBe('subj-1');
    expect(found!.lifecycle.isActive()).toBe(true);
  });

  it('finds active material by contentSha256', async () => {
    conn.query.mockResolvedValueOnce([]);
    const found = await repo.findByContentSha256('sha-xyz');
    expect(found).toBeNull();
    const [sql, params] = conn.query.mock.calls[0];
    expect(sql).toContain('content_sha256 = ?');
    expect(sql).toContain("lifecycle_status = 'active'");
    expect(params).toEqual(['sha-xyz']);
  });

  it('lists active materials by default and all when includeTrashed is true', async () => {
    await repo.listAll(false);
    expect(conn.query.mock.calls[0][0]).toContain("WHERE lifecycle_status = 'active'");

    await repo.listAll(true);
    expect(conn.query.mock.calls[1][0]).not.toContain("WHERE lifecycle_status = 'active'");
  });

  it('deletes material by id', async () => {
    await repo.delete('mat-1', 'tx-2');
    expect(conn.execute).toHaveBeenCalledWith(
      'DELETE FROM study_materials WHERE id = ?',
      ['mat-1'],
      'tx-2',
    );
  });
});

describe('SqliteDerivedRagIndexRepository', () => {
  let conn: ReturnType<typeof createMockConnection>;
  let repo: SqliteDerivedRagIndexRepository;

  const sampleChunk: DocumentChunk = {
    id: 'mat-1:v1:c0',
    materialId: 'mat-1',
    materialVersion: 1,
    chunkIndex: 0,
    headingPath: 'Art. 5º',
    pageNumber: 1,
    contentText: 'Todos são iguais perante a lei, sem distinção de qualquer natureza.',
    embeddingVector: [0.1, 0.2, 0.3],
    embeddingModelId: 'all-MiniLM-L6-v2-int8',
    createdAt: '2026-11-21T10:00:00Z',
  };

  beforeEach(() => {
    conn = createMockConnection();
    repo = new SqliteDerivedRagIndexRepository(conn as unknown as ISqliteConnection);
  });

  it('replaces chunks in both derived_rag_chunks and derived_rag_chunks_fts', async () => {
    await repo.replaceChunksForMaterial('mat-1', [sampleChunk]);

    const sqls = conn.execute.mock.calls.map((c) => c[0]);
    expect(sqls[0]).toContain('DELETE FROM derived_rag_chunks_fts WHERE material_id = ?');
    expect(sqls[1]).toContain('DELETE FROM derived_rag_chunks WHERE material_id = ?');
    expect(sqls[2]).toContain('INSERT INTO derived_rag_chunks');
    expect(sqls[3]).toContain('INSERT INTO derived_rag_chunks_fts');
  });

  it('delegates replaceChunksForMaterial to batchReplaceFn in a single call when provided', async () => {
    const batchReplaceFn = vi.fn().mockResolvedValue(2);
    const batchRepo = new SqliteDerivedRagIndexRepository(conn as unknown as ISqliteConnection, batchReplaceFn);
    const emptyVecChunk: DocumentChunk = {
      ...sampleChunk,
      id: 'mat-1:v1:c1',
      chunkIndex: 1,
      embeddingVector: [],
    };

    await batchRepo.replaceChunksForMaterial('mat-1', [sampleChunk, emptyVecChunk]);

    expect(batchReplaceFn).toHaveBeenCalledTimes(1);
    expect(batchReplaceFn).toHaveBeenCalledWith('mat-1', [
      {
        id: sampleChunk.id,
        materialId: sampleChunk.materialId,
        materialVersion: sampleChunk.materialVersion,
        chunkIndex: sampleChunk.chunkIndex,
        headingPath: sampleChunk.headingPath,
        pageNumber: sampleChunk.pageNumber,
        contentText: sampleChunk.contentText,
        embeddingBlob: JSON.stringify(sampleChunk.embeddingVector),
        embeddingModelId: sampleChunk.embeddingModelId,
        createdAt: sampleChunk.createdAt,
      },
      {
        id: emptyVecChunk.id,
        materialId: emptyVecChunk.materialId,
        materialVersion: emptyVecChunk.materialVersion,
        chunkIndex: emptyVecChunk.chunkIndex,
        headingPath: emptyVecChunk.headingPath,
        pageNumber: emptyVecChunk.pageNumber,
        contentText: emptyVecChunk.contentText,
        embeddingBlob: null,
        embeddingModelId: emptyVecChunk.embeddingModelId,
        createdAt: emptyVecChunk.createdAt,
      },
    ]);
    expect(conn.execute).not.toHaveBeenCalled();
  });

  it('deletes chunks for material from both tables', async () => {
    await repo.deleteChunksForMaterial('mat-1');

    expect(conn.execute).toHaveBeenCalledTimes(2);
    expect(conn.execute.mock.calls[0][0]).toContain('DELETE FROM derived_rag_chunks_fts WHERE material_id = ?');
    expect(conn.execute.mock.calls[1][0]).toContain('DELETE FROM derived_rag_chunks WHERE material_id = ?');
  });

  it('sanitizes query and executes safe FTS5 MATCH search', async () => {
    conn.query.mockResolvedValueOnce([
      {
        id: sampleChunk.id,
        material_id: sampleChunk.materialId,
        material_version: sampleChunk.materialVersion,
        chunk_index: sampleChunk.chunkIndex,
        heading_path: sampleChunk.headingPath,
        page_number: sampleChunk.pageNumber,
        content_text: sampleChunk.contentText,
        embedding_blob: JSON.stringify(sampleChunk.embeddingVector),
        embedding_model_id: sampleChunk.embeddingModelId,
        created_at: sampleChunk.createdAt,
      },
    ]);

    const results = await repo.searchLexicalFts('art. 5º? (CF/88)', 5);

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe(sampleChunk.id);
    const [sql, params] = conn.query.mock.calls[0];
    expect(sql).toContain('derived_rag_chunks_fts MATCH ?');
    expect(params![0]).toBe('"art" OR "5º" OR "CF" OR "88"');
    expect(params![1]).toBe(5);
  });

  it('returns empty array without querying when sanitized FTS5 query is empty', async () => {
    const results = await repo.searchLexicalFts('??? ()', 5);
    expect(results).toEqual([]);
    expect(conn.query).not.toHaveBeenCalled();
  });
});
