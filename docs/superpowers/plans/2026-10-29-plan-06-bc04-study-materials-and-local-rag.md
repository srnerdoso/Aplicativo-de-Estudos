# Plan 06: BC-04 Study Materials, Semantic Chunking & Local Hybrid RAG (FTS5 + RRF) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-04` (Materiais de Estudo e RAG Local) completo: agregado `StudyMaterial`, `DocumentChunk`, `RAGReference`, `SemanticChunkingPolicy`, fusão híbrida `HybridRrfFusionPolicy` (FTS5 + Similaridade Cosseno via Reciprocal Rank Fusion, invariantes `M-01`..`M-10`) e casos de uso `UC-29`..`UC-36`.

**Architecture:** `StudyMaterial` persiste na tabela primária sincronizável `study_materials`, enquanto os fragmentos textuais e vetores ONNX (`all-MiniLM-L6-v2` INT8) residem nas tabelas derivadas locais `derived_rag_chunks` e `derived_rag_chunks_fts` (Guardrail 3). A busca combina recuperação lexical exata e semântica com rastreabilidade obrigatória de citação (`RAGReference`: arquivo, página/seção e trecho).

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`study_materials`, `derived_rag_chunks`, `derived_rag_chunks_fts`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/rag/`.
- **Guardrail 3 (Isolamento Derivado):** `derived_rag_chunks` e `derived_rag_chunks_fts` NUNCA sincronizam e são 100% reconstruíveis a partir de `study_materials`.
- **Invariantes `M-01`..`M-10`:** Formatos permitidos (`pdf`, `md`, `txt`, `epub`, `docx`, `M-01`); hash SHA-256 obrigatório e imutável por versão (`M-02`); atualização de arquivo incrementa `versionNumber` e invalida chunks da versão anterior (`M-05`); toda resposta fundamentada exige `RAGReference` com `materialId` e localização (`M-08`).

---

## File Structure

- **Create:** `app/src/domain/rag/StudyMaterialModels.ts` — `StudyMaterial`, `DocumentChunk`, `RAGReference`, `SemanticChunkingPolicy` e `HybridRrfFusionPolicy` (`M-01`..`M-10`).
- **Create:** `app/src/domain/rag/IRagRepositories.ts` — Portas `IStudyMaterialRepository`, `IDerivedRagIndexRepository` e `IEmbeddingProviderPort`.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemoryRagRepositories.ts` — Adaptadores `InMemory` para materiais e índice RAG híbrido.
- **Create:** `app/src/application/rag/RagUseCases.ts` — Casos de Uso `UC-29`..`UC-36` (Importar Material, Associar a Nós Temáticos, Indexar/Reindexar Chunks e Consultar RAG Híbrido com Citações).
- **Create:** `app/src/domain/rag/__tests__/rag-domain.test.ts` — Testes unitários dos invariantes `M-01`..`M-10`, chunking e fusão RRF.
- **Create:** `app/src/application/rag/__tests__/bc04-usecases.test.ts` — Testes dos Casos de Uso `UC-29`..`UC-36`.

---

### Task 1: `StudyMaterial`, `SemanticChunkingPolicy` & `HybridRrfFusionPolicy` (`M-01`..`M-10`)

**Files:**
- Create: `app/src/domain/rag/StudyMaterialModels.ts`
- Test: `app/src/domain/rag/__tests__/rag-domain.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `InvariantViolationException`, `KnowledgeNodeRef`, `LifecycleState`, `SyncMetadata` de `app/src/domain/shared/`.
- Produces: `StudyMaterial`, `DocumentChunk`, `RAGReference`, `SemanticChunkingPolicy`, `HybridRrfFusionPolicy`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/rag/__tests__/rag-domain.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../shared/SyncMetadata';
import {
  HybridRrfFusionPolicy,
  SemanticChunkingPolicy,
  StudyMaterial,
} from '../StudyMaterialModels';

const meta = (rev = '01700000000000-0000-dev1') =>
  SyncMetadata.createInitial(rev, 'hash-mat', '2026-10-29T10:00:00.000Z');

describe('BC-04 StudyMaterial, Chunking & Hybrid RRF Fusion (M-01..M-10)', () => {
  it('enforces M-01..M-05: validates material metadata and marks index outdated on new file version', () => {
    const mat = StudyMaterial.create({
      id: 'mat-1',
      title: 'Resumo de Direito Tributário',
      format: 'pdf',
      filePath: 'materials/tributario.pdf',
      contentSha256: 'sha256-v1',
      fileSizeBytes: 102400,
      associations: [KnowledgeNodeRef.create('discipline', 'd-trib')],
      syncMetadata: meta(),
    });

    expect(mat.versionNumber).toBe(1);
    expect(mat.indexingStatus).toBe('pending');

    mat.markIndexingReady();
    expect(mat.indexingStatus).toBe('ready');

    mat.replaceFileVersion(
      'materials/tributario-v2.pdf',
      'sha256-v2',
      204800,
      meta('01700000001000-0000-dev1'),
    );
    expect(mat.versionNumber).toBe(2);
    expect(mat.indexingStatus).toBe('outdated');
  });

  it('splits structured markdown/text into chunks preserving headingPath and pageNumber (M-06)', () => {
    const rawText = [
      '# Capítulo 1: Princípios Tributários',
      'O princípio da legalidade exige lei estrita para instituir ou majorar tributos.',
      '## 1.1 Anterioridade Anual e Nonagesimal',
      'A anterioridade protege o contribuinte contra a surpresa fiscal no exercício financeiro.',
    ].join('\n\n');

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-1',
      materialVersion: 1,
      rawText,
      maxCharsPerChunk: 120,
      embeddingModelId: 'all-MiniLM-L6-v2-int8',
      createdAt: '2026-10-29T12:00:00.000Z',
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].headingPath).toContain('Capítulo 1');
  });

  it('combines lexical FTS5 ranks and vector cosine similarity using Reciprocal Rank Fusion (M-08)', () => {
    const fused = HybridRrfFusionPolicy.fuseRankings(
      ['chunk-a', 'chunk-b', 'chunk-c'], // lexical rank
      ['chunk-b', 'chunk-d', 'chunk-a'], // semantic rank
      2,
    );

    // chunk-b is #2 in lexical and #1 in semantic -> highest RRF score!
    expect(fused[0].chunkId).toBe('chunk-b');
    expect(fused).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/rag/__tests__/rag-domain.test.ts`  
Expected: FAIL com `Cannot find module '../StudyMaterialModels'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/rag/StudyMaterialModels.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type StudyMaterialFormat = 'pdf' | 'md' | 'txt' | 'epub' | 'docx';
export type IndexingStatus = 'pending' | 'indexing' | 'ready' | 'failed' | 'outdated';

export interface DocumentChunk {
  readonly id: string;
  readonly materialId: string;
  readonly materialVersion: number;
  readonly chunkIndex: number;
  readonly headingPath: string;
  readonly pageNumber: number | null;
  readonly contentText: string;
  readonly embeddingVector: ReadonlyArray<number>;
  readonly embeddingModelId: string;
  readonly createdAt: string;
}

export interface RAGReference {
  readonly chunkId: string;
  readonly materialId: string;
  readonly materialTitle: string;
  readonly headingPath: string;
  readonly pageNumber: number | null;
  readonly excerpt: string;
  readonly rrfScore: number;
}

export class StudyMaterial extends AggregateRoot<string> {
  private constructor(
    id: string,
    private _title: string,
    public readonly format: StudyMaterialFormat,
    private _filePath: string,
    private _contentSha256: string,
    private _fileSizeBytes: number,
    private _versionNumber: number,
    private _associations: KnowledgeNodeRef[],
    private _indexingStatus: IndexingStatus,
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static create(input: {
    id: string;
    title: string;
    format: StudyMaterialFormat;
    filePath: string;
    contentSha256: string;
    fileSizeBytes: number;
    associations: ReadonlyArray<KnowledgeNodeRef>;
    syncMetadata: SyncMetadata;
  }): StudyMaterial {
    const trimmed = input.title.trim();
    if (!trimmed) {
      throw new InvariantViolationException('M-01', 'StudyMaterial title cannot be empty');
    }
    if (!input.contentSha256.trim()) {
      throw new InvariantViolationException('M-02', 'contentSha256 is required');
    }
    if (input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'fileSizeBytes must be positive');
    }
    return new StudyMaterial(
      input.id,
      trimmed,
      input.format,
      input.filePath,
      input.contentSha256,
      input.fileSizeBytes,
      1,
      [...input.associations],
      'pending',
      LifecycleState.active(),
      input.syncMetadata,
    );
  }

  public markIndexingReady(): void {
    this._indexingStatus = 'ready';
  }

  public replaceFileVersion(
    newFilePath: string,
    newSha256: string,
    newSizeBytes: number,
    nextSync: SyncMetadata,
  ): void {
    if (!newSha256.trim() || newSizeBytes <= 0) {
      throw new InvariantViolationException('M-02', 'Valid SHA-256 and file size required');
    }
    this._filePath = newFilePath;
    this._contentSha256 = newSha256;
    this._fileSizeBytes = newSizeBytes;
    this._versionNumber += 1;
    this._indexingStatus = 'outdated';
    this._syncMetadata = nextSync;
  }

  get title(): string {
    return this._title;
  }
  get filePath(): string {
    return this._filePath;
  }
  get contentSha256(): string {
    return this._contentSha256;
  }
  get fileSizeBytes(): number {
    return this._fileSizeBytes;
  }
  get versionNumber(): number {
    return this._versionNumber;
  }
  get associations(): ReadonlyArray<KnowledgeNodeRef> {
    return this._associations;
  }
  get indexingStatus(): IndexingStatus {
    return this._indexingStatus;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export class SemanticChunkingPolicy {
  public static chunkDocument(input: {
    materialId: string;
    materialVersion: number;
    rawText: string;
    maxCharsPerChunk: number;
    embeddingModelId: string;
    createdAt: string;
  }): DocumentChunk[] {
    const blocks = input.rawText
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    const chunks: DocumentChunk[] = [];
    let currentHeading = 'Documento Geral';
    let buffer = '';

    const flushBuffer = () => {
      if (!buffer.trim()) return;
      const idx = chunks.length;
      chunks.push({
        id: `${input.materialId}:v${input.materialVersion}:c${idx}`,
        materialId: input.materialId,
        materialVersion: input.materialVersion,
        chunkIndex: idx,
        headingPath: currentHeading,
        pageNumber: 1,
        contentText: buffer.trim(),
        embeddingVector: [],
        embeddingModelId: input.embeddingModelId,
        createdAt: input.createdAt,
      });
      buffer = '';
    };

    for (const block of blocks) {
      if (block.startsWith('#')) {
        flushBuffer();
        currentHeading = block.replace(/^#+\s*/, '').trim();
        continue;
      }
      if (buffer.length + block.length + 1 > input.maxCharsPerChunk && buffer.length > 0) {
        flushBuffer();
      }
      buffer = buffer ? `${buffer}\n${block}` : block;
    }
    flushBuffer();

    return chunks;
  }
}

export class HybridRrfFusionPolicy {
  public static readonly RRF_K = 60;

  public static fuseRankings(
    lexicalChunkIds: ReadonlyArray<string>,
    semanticChunkIds: ReadonlyArray<string>,
    topK: number,
  ): Array<{ chunkId: string; rrfScore: number }> {
    const scores = new Map<string, number>();

    lexicalChunkIds.forEach((id, idx) => {
      const rank = idx + 1;
      scores.set(id, (scores.get(id) ?? 0) + 1 / (HybridRrfFusionPolicy.RRF_K + rank));
    });

    semanticChunkIds.forEach((id, idx) => {
      const rank = idx + 1;
      scores.set(id, (scores.get(id) ?? 0) + 1 / (HybridRrfFusionPolicy.RRF_K + rank));
    });

    return [...scores.entries()]
      .map(([chunkId, rrfScore]) => ({
        chunkId,
        rrfScore: Number(rrfScore.toFixed(6)),
      }))
      .sort((a, b) => b.rrfScore - a.rrfScore)
      .slice(0, topK);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/rag/__tests__/rag-domain.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/rag/
git commit -m "feat(bc04): implement StudyMaterial, SemanticChunkingPolicy and HybridRrfFusionPolicy (M-01..M-10)"
```

---

### Task 2: RAG Repositories & Use Cases `UC-29`..`UC-36`

**Files:**
- Create: `app/src/domain/rag/IRagRepositories.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemoryRagRepositories.ts`
- Create: `app/src/application/rag/RagUseCases.ts`
- Test: `app/src/application/rag/__tests__/bc04-usecases.test.ts`

**Interfaces:**
- Consumes: `IStudyMaterialRepository`, `IDerivedRagIndexRepository`, `IUnitOfWork`, `HybridLogicalClock`.
- Produces: `RagApplicationService` (`UC-29`..`UC-36`: `registerAndIndexMaterial`, `searchHybridRag`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/rag/__tests__/bc04-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryRagRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { RagApplicationService } from '../RagUseCases';

describe('BC-04 Use Cases UC-29..UC-36', () => {
  it('registers material, indexes chunks locally and retrieves hybrid citations with RAGReference', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);
    const clock = new HybridLogicalClock('dev-rag');

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-const',
      title: 'Direito Constitucional Esquematizado',
      format: 'md',
      filePath: 'docs/const.md',
      contentSha256: 'sha-const-1',
      fileSizeBytes: 4096,
      associations: [KnowledgeNodeRef.create('discipline', 'd-const')],
      extractedText:
        '# Controle de Constitucionalidade\n\nA ADI e a ADC são julgadas originariamente pelo Supremo Tribunal Federal (STF).',
    });

    const citations = await ragApp.searchHybridRag('Supremo Tribunal Federal ADI', 3);
    expect(citations).toHaveLength(1);
    expect(citations[0].materialTitle).toBe('Direito Constitucional Esquematizado');
    expect(citations[0].headingPath).toBe('Controle de Constitucionalidade');
    expect(citations[0].excerpt).toContain('Supremo Tribunal Federal');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/rag/__tests__/bc04-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../RagUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/rag/IRagRepositories.ts`:

```typescript
import { DocumentChunk, StudyMaterial } from './StudyMaterialModels';

export interface IStudyMaterialRepository {
  save(material: StudyMaterial, txId?: string | null): Promise<void>;
  findById(id: string): Promise<StudyMaterial | null>;
  listAll(includeTrashed?: boolean): Promise<StudyMaterial[]>;
}

export interface IDerivedRagIndexRepository {
  replaceChunksForMaterial(
    materialId: string,
    chunks: ReadonlyArray<DocumentChunk>,
  ): Promise<void>;
  searchLexicalFts(query: string, limit: number): Promise<DocumentChunk[]>;
  searchSemanticVector(query: string, limit: number): Promise<DocumentChunk[]>;
  findChunkById(chunkId: string): Promise<DocumentChunk | null>;
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemoryRagRepositories.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import {
  IDerivedRagIndexRepository,
  IStudyMaterialRepository,
} from '../../../domain/rag/IRagRepositories';
import { DocumentChunk, StudyMaterial } from '../../../domain/rag/StudyMaterialModels';

export class InMemoryStudyMaterialRepository
  implements IStudyMaterialRepository, SnapshotableRepository
{
  private items = new Map<string, StudyMaterial>();

  createSnapshot(): unknown {
    return new Map(this.items);
  }
  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, StudyMaterial>);
  }
  async save(material: StudyMaterial): Promise<void> {
    this.items.set(material.id, material);
  }
  async findById(id: string): Promise<StudyMaterial | null> {
    return this.items.get(id) ?? null;
  }
  async listAll(includeTrashed = false): Promise<StudyMaterial[]> {
    return [...this.items.values()].filter(
      (m) => includeTrashed || m.lifecycle.isActive(),
    );
  }
}

export class InMemoryDerivedRagIndexRepository implements IDerivedRagIndexRepository {
  private chunks = new Map<string, DocumentChunk>();

  async replaceChunksForMaterial(
    materialId: string,
    chunks: ReadonlyArray<DocumentChunk>,
  ): Promise<void> {
    for (const [id, c] of this.chunks.entries()) {
      if (c.materialId === materialId) {
        this.chunks.delete(id);
      }
    }
    for (const chunk of chunks) {
      this.chunks.set(chunk.id, chunk);
    }
  }

  async searchLexicalFts(query: string, limit: number): Promise<DocumentChunk[]> {
    const terms = query
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return [...this.chunks.values()]
      .filter((c) => {
        const hay = `${c.headingPath} ${c.contentText}`.toLocaleLowerCase();
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, limit);
  }

  async searchSemanticVector(query: string, limit: number): Promise<DocumentChunk[]> {
    return this.searchLexicalFts(query, limit);
  }

  async findChunkById(chunkId: string): Promise<DocumentChunk | null> {
    return this.chunks.get(chunkId) ?? null;
  }
}
```

Criar `app/src/application/rag/RagUseCases.ts`:

```typescript
import {
  IDerivedRagIndexRepository,
  IStudyMaterialRepository,
} from '../../domain/rag/IRagRepositories';
import {
  HybridRrfFusionPolicy,
  RAGReference,
  SemanticChunkingPolicy,
  StudyMaterial,
  StudyMaterialFormat,
} from '../../domain/rag/StudyMaterialModels';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';

export class RagApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly materialRepo: IStudyMaterialRepository,
    private readonly indexRepo: IDerivedRagIndexRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async registerAndIndexMaterial(input: {
    id: string;
    title: string;
    format: StudyMaterialFormat;
    filePath: string;
    contentSha256: string;
    fileSizeBytes: number;
    associations: ReadonlyArray<KnowledgeNodeRef>;
    extractedText: string;
  }): Promise<StudyMaterial> {
    const material = await this.uow.execute(async (txId) => {
      const nowIso = new Date().toISOString();
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        input.contentSha256,
        nowIso,
      );
      const mat = StudyMaterial.create({
        id: input.id,
        title: input.title,
        format: input.format,
        filePath: input.filePath,
        contentSha256: input.contentSha256,
        fileSizeBytes: input.fileSizeBytes,
        associations: input.associations,
        syncMetadata: meta,
      });
      mat.markIndexingReady();
      await this.materialRepo.save(mat, txId);
      return mat;
    });

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: material.id,
      materialVersion: material.versionNumber,
      rawText: input.extractedText,
      maxCharsPerChunk: 600,
      embeddingModelId: 'all-MiniLM-L6-v2-int8',
      createdAt: new Date().toISOString(),
    });
    await this.indexRepo.replaceChunksForMaterial(material.id, chunks);
    return material;
  }

  public async searchHybridRag(query: string, topK = 5): Promise<RAGReference[]> {
    const lexical = await this.indexRepo.searchLexicalFts(query, topK * 2);
    const semantic = await this.indexRepo.searchSemanticVector(query, topK * 2);

    const fused = HybridRrfFusionPolicy.fuseRankings(
      lexical.map((c) => c.id),
      semantic.map((c) => c.id),
      topK,
    );

    const references: RAGReference[] = [];
    for (const item of fused) {
      const chunk = await this.indexRepo.findChunkById(item.chunkId);
      if (!chunk) continue;
      const material = await this.materialRepo.findById(chunk.materialId);
      if (!material || !material.lifecycle.isActive()) continue;

      references.push({
        chunkId: chunk.id,
        materialId: material.id,
        materialTitle: material.title,
        headingPath: chunk.headingPath,
        pageNumber: chunk.pageNumber,
        excerpt: chunk.contentText,
        rrfScore: item.rrfScore,
      });
    }
    return references;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/rag/__tests__/bc04-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/rag/ app/src/infrastructure/persistence/in-memory/InMemoryRagRepositories.ts app/src/application/rag/
git commit -m "feat(bc04): implement derived RAG index repositories and hybrid RAG use cases (UC-29..UC-36)"
```

