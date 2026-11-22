import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { DocumentChunk, StudyMaterial } from '../../../domain/rag/StudyMaterialModels';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryRagRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { RagApplicationService } from '../RagUseCases';

function createRagHarness() {
  const bus = new InProcessEventBus();
  const materialRepo = new InMemoryStudyMaterialRepository();
  const indexRepo = new InMemoryDerivedRagIndexRepository();
  const uow = new InMemoryUnitOfWork(bus, [materialRepo]);
  const clock = new HybridLogicalClock('dev-rag-read-33');
  const ragApp = new RagApplicationService(uow, materialRepo, indexRepo, clock);
  return { ragApp, materialRepo, indexRepo, clock };
}

function makeChunk(overrides: Partial<DocumentChunk> & { id: string; materialId: string; chunkIndex: number; contentText: string }): DocumentChunk {
  return {
    materialVersion: 1,
    headingPath: 'Capítulo 1',
    pageNumber: 1,
    embeddingVector: [],
    embeddingModelId: 'all-MiniLM-L6-v2-int8',
    createdAt: '2026-11-22T12:00:00.000Z',
    ...overrides,
  };
}

describe('RagApplicationService — Material Discovery & Paginated Reading (Issue #33)', () => {
  it('listActiveMaterials returns only active materials, excludes trashed, filters by query and format, and includes chunkCount', async () => {
    const { ragApp } = createRagHarness();

    await ragApp.registerAndIndexMaterial({
      id: 'mat-const-pdf',
      title: 'Direito Constitucional — Controle de Constitucionalidade',
      format: 'pdf',
      filePath: '/docs/constitucional.pdf',
      contentSha256: 'sha-const-pdf',
      fileSizeBytes: 12000,
      associations: [new KnowledgeNodeRef({ disciplineId: 'disc-const', subjectId: null, subtopicId: null })],
      extractedText: '# Controle Difuso\n\nQualquer juiz pode declarar inconstitucionalidade incidentalmente.',
    });

    await ragApp.registerAndIndexMaterial({
      id: 'mat-adm-md',
      title: 'Resumo de Direito Administrativo',
      format: 'md',
      filePath: '/docs/adm.md',
      contentSha256: 'sha-adm-md',
      fileSizeBytes: 4000,
      associations: [new KnowledgeNodeRef({ disciplineId: 'disc-adm', subjectId: null, subtopicId: null })],
      extractedText: '# Atos Administrativos\n\nAtributos: presunção de legitimidade, imperatividade, autoexecutoriedade.',
    });

    await ragApp.registerAndIndexMaterial({
      id: 'mat-trash-pdf',
      title: 'Apostila Antiga Constitucional',
      format: 'pdf',
      filePath: '/docs/antiga.pdf',
      contentSha256: 'sha-trash-pdf',
      fileSizeBytes: 8000,
      associations: [new KnowledgeNodeRef({ disciplineId: 'disc-const', subjectId: null, subtopicId: null })],
      extractedText: '# Antiga\nConteúdo descartado.',
    });
    await ragApp.trashMaterial('mat-trash-pdf', 'batch-1');

    const allActive = await ragApp.listActiveMaterials();
    expect(allActive).toHaveLength(2);
    expect(allActive.map((m) => m.materialId).sort()).toEqual(['mat-adm-md', 'mat-const-pdf']);
    expect(allActive.find((m) => m.materialId === 'mat-const-pdf')).toMatchObject({
      title: 'Direito Constitucional — Controle de Constitucionalidade',
      format: 'pdf',
      disciplineIds: ['disc-const'],
      chunkCount: expect.any(Number),
    });
    expect(allActive.find((m) => m.materialId === 'mat-const-pdf')!.chunkCount).toBeGreaterThan(0);

    const byQuery = await ragApp.listActiveMaterials({ query: 'constitucional' });
    expect(byQuery).toHaveLength(1);
    expect(byQuery[0].materialId).toBe('mat-const-pdf');

    const byFormat = await ragApp.listActiveMaterials({ format: 'md' });
    expect(byFormat).toHaveLength(1);
    expect(byFormat[0].materialId).toBe('mat-adm-md');
  });

  it('readMaterialContent by materialId returns ordered chunks with pagination across PDF, MD and EPUB', async () => {
    const { ragApp, indexRepo } = createRagHarness();

    for (const [id, format] of [
      ['mat-pdf', 'pdf'],
      ['mat-md', 'md'],
      ['mat-epub', 'epub'],
    ] as const) {
      await ragApp.registerAndIndexMaterial({
        id,
        title: `Material ${format.toUpperCase()}`,
        format,
        filePath: `/docs/${id}.${format}`,
        contentSha256: `sha-${id}`,
        fileSizeBytes: 5000,
        associations: [],
        extractedText: 'Texto inicial',
      });

      // Insert out-of-order chunks to verify deterministic ordering by chunkIndex
      await indexRepo.replaceChunksForMaterial(id, [
        makeChunk({ id: `${id}-c2`, materialId: id, chunkIndex: 2, headingPath: 'Cap 3', pageNumber: 3, contentText: 'Trecho 2' }),
        makeChunk({ id: `${id}-c0`, materialId: id, chunkIndex: 0, headingPath: 'Cap 1', pageNumber: 1, contentText: 'Trecho 0' }),
        makeChunk({ id: `${id}-c1`, materialId: id, chunkIndex: 1, headingPath: 'Cap 2', pageNumber: 2, contentText: 'Trecho 1' }),
      ]);
    }

    const page1 = await ragApp.readMaterialContent({
      materialId: 'mat-pdf',
      chunkOffset: 0,
      limit: 2,
    });
    expect(page1.status).toBe('ok');
    expect(page1.format).toBe('pdf');
    expect(page1.totalChunks).toBe(3);
    expect(page1.offset).toBe(0);
    expect(page1.returnedChunks).toBe(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.chunks.map((c) => c.chunkIndex)).toEqual([0, 1]);

    const page2 = await ragApp.readMaterialContent({
      materialId: 'mat-pdf',
      chunkOffset: page1.nextOffset!,
      limit: 2,
    });
    expect(page2.status).toBe('ok');
    expect(page2.returnedChunks).toBe(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextOffset).toBeNull();
    expect(page2.chunks.map((c) => c.chunkIndex)).toEqual([2]);

    const mdRes = await ragApp.readMaterialContent({ materialId: 'mat-md', limit: 3 });
    expect(mdRes.status).toBe('ok');
    expect(mdRes.format).toBe('md');
    expect(mdRes.returnedChunks).toBe(3);

    const epubRes = await ragApp.readMaterialContent({ materialId: 'mat-epub', limit: 3 });
    expect(epubRes.status).toBe('ok');
    expect(epubRes.format).toBe('epub');
    expect(epubRes.returnedChunks).toBe(3);
  });

  it('supports titleQuery discovery and sectionPath filtering', async () => {
    const { ragApp, indexRepo } = createRagHarness();

    await ragApp.registerAndIndexMaterial({
      id: 'mat-penal',
      title: 'Código Penal Comentado — Parte Geral',
      format: 'pdf',
      filePath: '/docs/penal.pdf',
      contentSha256: 'sha-penal',
      fileSizeBytes: 9000,
      associations: [],
      extractedText: 'Placeholder',
    });

    await indexRepo.replaceChunksForMaterial('mat-penal', [
      makeChunk({ id: 'p0', materialId: 'mat-penal', chunkIndex: 0, headingPath: 'Capítulo 1 > Aplicação da Lei', contentText: 'Anterioridade da lei penal.' }),
      makeChunk({ id: 'p1', materialId: 'mat-penal', chunkIndex: 1, headingPath: 'Capítulo 2 > Do Crime', contentText: 'Conceito analítico de crime.' }),
      makeChunk({ id: 'p2', materialId: 'mat-penal', chunkIndex: 2, headingPath: 'Capítulo 2 > Do Crime > Tipicidade', contentText: 'Tipicidade formal e material.' }),
    ]);

    const res = await ragApp.readMaterialContent({
      titleQuery: 'penal comentado',
      sectionPath: 'do crime',
    });
    expect(res.status).toBe('ok');
    expect(res.materialId).toBe('mat-penal');
    expect(res.totalChunks).toBe(2);
    expect(res.chunks.map((c) => c.chunkIndex)).toEqual([1, 2]);
  });

  it('enforces maxChars context-window budget and truncates safely while signaling hasMore', async () => {
    const { ragApp, indexRepo } = createRagHarness();

    await ragApp.registerAndIndexMaterial({
      id: 'mat-big',
      title: 'Manual Extenso',
      format: 'pdf',
      filePath: '/docs/big.pdf',
      contentSha256: 'sha-big',
      fileSizeBytes: 50000,
      associations: [],
      extractedText: 'Placeholder',
    });

    await indexRepo.replaceChunksForMaterial('mat-big', [
      makeChunk({ id: 'b0', materialId: 'mat-big', chunkIndex: 0, contentText: 'A'.repeat(100) }),
      makeChunk({ id: 'b1', materialId: 'mat-big', chunkIndex: 1, contentText: 'B'.repeat(100) }),
      makeChunk({ id: 'b2', materialId: 'mat-big', chunkIndex: 2, contentText: 'C'.repeat(100) }),
    ]);

    const bounded = await ragApp.readMaterialContent({
      materialId: 'mat-big',
      chunkOffset: 0,
      limit: 10,
      maxChars: 150,
    });
    expect(bounded.status).toBe('ok');
    expect(bounded.returnedChunks).toBe(1);
    expect(bounded.chunks[0].contentText).toHaveLength(100);
    expect(bounded.hasMore).toBe(true);
    expect(bounded.nextOffset).toBe(1);

    // If the very first chunk exceeds maxChars, return at least 1 truncated chunk
    const truncated = await ragApp.readMaterialContent({
      materialId: 'mat-big',
      chunkOffset: 0,
      limit: 10,
      maxChars: 40,
    });
    expect(truncated.status).toBe('ok');
    expect(truncated.returnedChunks).toBe(1);
    expect(truncated.chunks[0].contentText.length).toBeLessThanOrEqual(40);
    expect(truncated.hasMore).toBe(true);
    expect(truncated.nextOffset).toBe(1);
  });

  it('returns explicit not_found, trashed and not_indexed statuses without leaking chunks', async () => {
    const { ragApp, materialRepo } = createRagHarness();

    const notFound = await ragApp.readMaterialContent({ materialId: 'mat-unknown' });
    expect(notFound.status).toBe('not_found');
    expect(notFound.chunks).toEqual([]);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-to-trash',
      title: 'Material Descartado',
      format: 'pdf',
      filePath: '/docs/trash.pdf',
      contentSha256: 'sha-to-trash',
      fileSizeBytes: 2000,
      associations: [],
      extractedText: 'Conteúdo sigiloso que foi para a lixeira.',
    });
    await ragApp.trashMaterial('mat-to-trash', 'batch-trash');

    const trashed = await ragApp.readMaterialContent({ materialId: 'mat-to-trash' });
    expect(trashed.status).toBe('trashed');
    expect(trashed.chunks).toEqual([]);

    // Material saved in pending state with 0 chunks
    const pendingMat = StudyMaterial.create({
      id: 'mat-pending',
      title: 'PDF Ainda Não Indexado',
      format: 'pdf',
      filePath: '/docs/pending.pdf',
      contentSha256: 'sha-pending',
      fileSizeBytes: 3000,
      associations: [],
      syncMetadata: SyncMetadata.createInitial('01700000000000-0000-dev', 'sha-pending', '2026-11-22T12:00:00.000Z'),
    });
    await materialRepo.save(pendingMat);

    const notIndexed = await ragApp.readMaterialContent({ materialId: 'mat-pending' });
    expect(notIndexed.status).toBe('not_indexed');
    expect(notIndexed.materialId).toBe('mat-pending');
    expect(notIndexed.title).toBe('PDF Ainda Não Indexado');
    expect(notIndexed.chunks).toEqual([]);
  });
});
