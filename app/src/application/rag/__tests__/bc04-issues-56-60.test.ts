import { describe, it, expect, vi } from 'vitest';
import {
  DocumentChunk,
  SemanticChunkingPolicy,
} from '../../../domain/rag/StudyMaterialModels';
import { RagApplicationService } from '../RagUseCases';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../../../infrastructure/repositories/rag/InMemoryRagRepositories';
import { SqliteDerivedRagIndexRepository } from '../../../infrastructure/repositories/rag/SqliteRagRepositories';
import { ISqliteConnection } from '../../../infrastructure/repositories/ISqliteConnection';
import { TauriLocalEmbeddingProvider } from '../../../infrastructure/rag/TauriLocalEmbeddingProvider';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { IUnitOfWork } from '../../../domain/shared/IUnitOfWork';

function createNoopUow(): IUnitOfWork {
  const uow: IUnitOfWork = {
    begin: async () => 'tx-test',
    commit: async () => {},
    rollback: async () => {},
    getActiveTransactionId: () => null,
    collectEventsFrom: () => {},
    addDomainEvents: () => {},
    execute: async <T>(work: (txId: string, uow: IUnitOfWork) => Promise<T>): Promise<T> =>
      work('tx-test', uow),
  };
  return uow;
}

describe('BC-04 Issues #60 and #56', () => {
  it('applies 15% overlap between consecutive chunks within the same section without crossing headings', () => {
    const para1 = 'Primeiro paragrafo detalhado sobre principios fundamentais do Direito Constitucional brasileiro.';
    const para2 = 'Segundo paragrafo detalhado sobre garantias individuais e direitos coletivos previstos no texto.';
    const para3 = 'Terceiro paragrafo sobre remedios constitucionais como habeas corpus e mandado de seguranca.';
    const rawText = `# Secao A\n\n${para1}\n\n${para2}\n\n# Secao B\n\n${para3}`;

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-overlap',
      materialVersion: 1,
      rawText,
      maxCharsPerChunk: 120,
      overlapRatio: 0.15,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0].headingPath).toBe('Secao A');
    expect(chunks[1].headingPath).toBe('Secao A');

    // Second chunk in Secao A must start with a tail fragment from first chunk (15% overlap)
    const tailWords = chunks[0].contentText.split(/\s+/).slice(-2);
    expect(chunks[1].contentText).toContain(tailWords[tailWords.length - 1]);

    // Section B chunk must NOT contain overlap from Section A (DM-03)
    const secBChunk = chunks.find((c) => c.headingPath === 'Secao B');
    expect(secBChunk).toBeDefined();
    expect(secBChunk!.contentText.startsWith('Terceiro paragrafo')).toBe(true);
  });

  it('tracks real pagination from form-feed characters and page markers', () => {
    const rawText = 'Texto da pagina um.\fTexto da pagina dois.\fTexto da pagina tres.';
    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-pages',
      materialVersion: 1,
      rawText,
      maxCharsPerChunk: 600,
    });

    expect(chunks).toHaveLength(3);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[1].pageNumber).toBe(2);
    expect(chunks[2].pageNumber).toBe(3);
  });

  it('merges input.associations on SHA-256 deduplication in registerAndIndexMaterial', async () => {
    const materialRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const service = new RagApplicationService(
      createNoopUow(),
      materialRepo,
      indexRepo,
      new HybridLogicalClock('dev-1'),
    );

    const assoc1 = new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: 'subj-1', subtopicId: null });
    const assoc2 = new KnowledgeNodeRef({ disciplineId: 'disc-2', subjectId: 'subj-2', subtopicId: null });

    const first = await service.registerAndIndexMaterial({
      id: 'mat-1',
      title: 'Apostila Unica',
      format: 'md',
      filePath: 'materials/sha1.md',
      contentSha256: 'sha-dedup-1',
      fileSizeBytes: 500,
      associations: [assoc1],
      extractedText: 'Conteudo unico compartilhado.',
    });

    const second = await service.registerAndIndexMaterial({
      id: 'mat-2',
      title: 'Apostila Duplicada',
      format: 'md',
      filePath: 'materials/sha1.md',
      contentSha256: 'sha-dedup-1',
      fileSizeBytes: 500,
      associations: [assoc1, assoc2],
      extractedText: 'Conteudo unico compartilhado.',
    });

    expect(second.id).toBe(first.id);
    expect(second.associations).toHaveLength(2);
    expect(second.associations.map((a) => a.disciplineId)).toEqual(['disc-1', 'disc-2']);
  });

  it('reindexes material automatically when restoring from trash with text loader or explicit text', async () => {
    const materialRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const embeddingProvider = new TauriLocalEmbeddingProvider({ isTauri: () => false });
    const textLoader = vi.fn().mockResolvedValue('Texto recarregado do disco para reindexacao.');

    const service = new RagApplicationService(
      createNoopUow(),
      materialRepo,
      indexRepo,
      new HybridLogicalClock('dev-1'),
      embeddingProvider,
      textLoader,
    );

    await service.registerAndIndexMaterial({
      id: 'mat-trash-1',
      title: 'Resumo Restauravel',
      format: 'txt',
      filePath: 'materials/restauravel.txt',
      contentSha256: 'sha-restore-1',
      fileSizeBytes: 256,
      associations: [],
      extractedText: 'Texto original.',
    });

    await service.trashMaterial('mat-trash-1', 'batch-1');
    expect(await indexRepo.listChunksForMaterial('mat-trash-1')).toHaveLength(0);

    const restored = await service.restoreMaterial('mat-trash-1');
    expect(textLoader).toHaveBeenCalledTimes(1);
    expect(restored.lifecycle.isActive()).toBe(true);
    expect(restored.indexingStatus).toBe('ready');

    const rebuiltChunks = await indexRepo.listChunksForMaterial('mat-trash-1');
    expect(rebuiltChunks.length).toBeGreaterThan(0);
    expect(rebuiltChunks[0].embeddingVector.length).toBe(384);
  });

  it('writes chunks in micro-batches (50-100 items) in SqliteDerivedRagIndexRepository', async () => {
    const execute = vi.fn<ISqliteConnection['execute']>().mockResolvedValue(1);
    const query = vi.fn<ISqliteConnection['query']>().mockResolvedValue([]);
    const conn = { execute, query } as unknown as ISqliteConnection;

    const repo = new SqliteDerivedRagIndexRepository(conn, undefined, 75);
    const chunks: DocumentChunk[] = Array.from({ length: 160 }, (_, idx) => ({
      id: `mat-batch:v1:c${idx}`,
      materialId: 'mat-batch',
      materialVersion: 1,
      chunkIndex: idx,
      headingPath: 'Capitulo 1',
      pageNumber: 1,
      contentText: `Conteudo do chunk ${idx}`,
      embeddingVector: [0.1, 0.2, 0.3],
      embeddingModelId: 'local-hash-384-v1',
      createdAt: '2026-11-25T00:00:00Z',
    }));

    await repo.replaceChunksForMaterial('mat-batch', chunks);

    // 2 deletes + 3 micro-batches (75, 75, 10) * 2 tables (derived_rag_chunks + derived_rag_chunks_fts) = 8 calls
    expect(execute).toHaveBeenCalledTimes(8);
    expect(execute.mock.calls[2][0]).toContain('INSERT INTO derived_rag_chunks');
    expect(execute.mock.calls[3][0]).toContain('INSERT INTO derived_rag_chunks_fts');
  });

  it('populates embedding_blob and executes real hybrid search (vector + FTS5 via RRF k=60)', async () => {
    const provider = new TauriLocalEmbeddingProvider({ isTauri: () => false });
    const storedRows: Array<Record<string, unknown>> = [];

    const execute = vi.fn<ISqliteConnection['execute']>().mockImplementation(async (sql, params) => {
      if (sql.includes('DELETE FROM derived_rag_chunks')) {
        storedRows.length = 0;
      } else if (sql.includes('INSERT INTO derived_rag_chunks (')) {
        const flat = params ?? [];
        for (let i = 0; i < flat.length; i += 10) {
          storedRows.push({
            id: flat[i],
            material_id: flat[i + 1],
            material_version: flat[i + 2],
            chunk_index: flat[i + 3],
            heading_path: flat[i + 4],
            page_number: flat[i + 5],
            content_text: flat[i + 6],
            embedding_blob: flat[i + 7],
            embedding_model_id: flat[i + 8],
            created_at: flat[i + 9],
          });
        }
      }
      return 1;
    });

    const query = vi.fn<ISqliteConnection['query']>().mockImplementation(async (sql, params) => {
      if (sql.includes('derived_rag_chunks_fts MATCH')) {
        // Simulate FTS5 returning only exact lexical match
        return storedRows.filter((r) => String(r.content_text).toLowerCase().includes('constituicao')) as never;
      }
      if (sql.includes('WHERE id = ?')) {
        const id = params?.[0];
        return storedRows.filter((r) => r.id === id) as never;
      }
      return storedRows as never;
    });

    const sqliteIndexRepo = new SqliteDerivedRagIndexRepository({ execute, query } as unknown as ISqliteConnection);
    const materialRepo = new InMemoryStudyMaterialRepository();
    const service = new RagApplicationService(
      createNoopUow(),
      materialRepo,
      sqliteIndexRepo,
      new HybridLogicalClock('dev-1'),
      provider,
    );

    await service.registerAndIndexMaterial({
      id: 'mat-hybrid',
      title: 'Direito Constitucional',
      format: 'md',
      filePath: 'materials/const.md',
      contentSha256: 'sha-hybrid-1',
      fileSizeBytes: 1024,
      associations: [],
      extractedText:
        '# Garantias\n\nA Constituicao Federal assegura direitos fundamentais no artigo 5.\n\n# Biologia\n\nMitocondrias realizam respiracao celular e producao de ATP.',
    });

    // Verify embedding_blob was populated in SQLite rows
    expect(storedRows.length).toBe(2);
    expect(typeof storedRows[0].embedding_blob).toBe('string');
    expect(JSON.parse(storedRows[0].embedding_blob as string)).toHaveLength(384);

    // Hybrid search (FTS5 + vector cosine similarity fused via RRF k=60)
    const results = await service.searchHybridRag('Constituicao direitos fundamentais', 2);
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].headingPath).toBe('Garantias');
    // Both lexical rank 1 and semantic rank 1 -> 2 * (1 / (60 + 1)) = 0.032787
    expect(results[0].rrfScore).toBeCloseTo(2 / 61, 5);
  });
});
