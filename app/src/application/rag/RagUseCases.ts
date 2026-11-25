import {
  IDerivedRagIndexRepository,
  IEmbeddingProviderPort,
  IStudyMaterialRepository,
} from '../../domain/rag/IRagRepositories';
import {
  DocumentChunk,
  HybridRrfFusionPolicy,
  IndexingStatus,
  RAGReference,
  SemanticChunkingPolicy,
  StudyMaterial,
  StudyMaterialFormat,
} from '../../domain/rag/StudyMaterialModels';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../domain/shared/DomainException';

export interface RegisterMaterialInput {
  id: string;
  title: string;
  format: StudyMaterialFormat;
  filePath: string;
  contentSha256: string;
  fileSizeBytes: number;
  associations: ReadonlyArray<KnowledgeNodeRef>;
  extractedText: string;
}

export interface ReplaceFileVersionInput {
  materialId: string;
  newFilePath: string;
  newContentSha256: string;
  newFileSizeBytes: number;
  newExtractedText: string;
}

export interface ActiveMaterialSummaryDto {
  readonly materialId: string;
  readonly title: string;
  readonly format: StudyMaterialFormat;
  readonly disciplineIds: ReadonlyArray<string>;
  readonly indexingStatus: IndexingStatus;
  readonly chunkCount: number;
}

export interface ReadMaterialContentInput {
  readonly materialId?: string;
  readonly titleQuery?: string;
  readonly sectionPath?: string;
  readonly chunkOffset?: number;
  readonly limit?: number;
  readonly maxChars?: number;
}

export interface ReadMaterialContentResult {
  readonly status: 'ok' | 'not_found' | 'trashed' | 'not_indexed';
  readonly message?: string;
  readonly materialId?: string;
  readonly title?: string;
  readonly format?: StudyMaterialFormat;
  readonly indexingStatus?: IndexingStatus;
  readonly totalChunks: number;
  readonly offset: number;
  readonly returnedChunks: number;
  readonly hasMore: boolean;
  readonly nextOffset: number | null;
  readonly chunks: ReadonlyArray<{
    readonly chunkIndex: number;
    readonly headingPath: string;
    readonly pageNumber: number | null;
    readonly contentText: string;
  }>;
}

export type MaterialTextLoader = (material: StudyMaterial) => Promise<string | null>;

export class RagApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly materialRepo: IStudyMaterialRepository,
    private readonly indexRepo: IDerivedRagIndexRepository,
    private readonly clock: HybridLogicalClock,
    private readonly embeddingProvider?: IEmbeddingProviderPort,
    private readonly materialTextLoader?: MaterialTextLoader,
  ) {}

  public async registerAndIndexMaterial(input: RegisterMaterialInput): Promise<StudyMaterial> {
    const existing = await this.materialRepo.findByContentSha256(input.contentSha256);
    if (existing && existing.lifecycle.isActive()) {
      if (input.associations.length > 0) {
        const beforeCount = existing.associations.length;
        for (const ref of input.associations) {
          existing.addAssociation(ref);
        }
        if (existing.associations.length > beforeCount) {
          await this.uow.execute(async (txId) => {
            await this.materialRepo.save(existing, txId);
          });
        }
      }
      return existing;
    }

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

    const modelId = this.embeddingProvider?.modelId ?? 'all-MiniLM-L6-v2-int8';
    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: material.id,
      materialVersion: material.versionNumber,
      rawText: input.extractedText,
      maxCharsPerChunk: 600,
      embeddingModelId: modelId,
      createdAt: new Date().toISOString(),
    });

    if (this.embeddingProvider && chunks.length > 0) {
      const texts = chunks.map((c) => c.contentText);
      const vectors = await this.embeddingProvider.embedBatch(texts);
      const chunksWithVectors = chunks.map((c, i) => ({
        ...c,
        embeddingVector: vectors[i] || [],
      }));
      await this.indexRepo.replaceChunksForMaterial(material.id, chunksWithVectors);
    } else {
      await this.indexRepo.replaceChunksForMaterial(material.id, chunks);
    }

    return material;
  }

  public async associateMaterial(
    materialId: string,
    associations: ReadonlyArray<KnowledgeNodeRef>,
  ): Promise<StudyMaterial> {
    return this.uow.execute(async (txId) => {
      const mat = await this.materialRepo.findById(materialId, txId);
      if (!mat) {
        throw new InvariantViolationException('M-01', `Material ${materialId} not found`);
      }
      for (const ref of associations) {
        mat.addAssociation(ref);
      }
      await this.materialRepo.save(mat, txId);
      return mat;
    });
  }

  public async reindexMaterial(materialId: string, extractedText: string): Promise<void> {
    const mat = await this.materialRepo.findById(materialId);
    if (!mat || !mat.lifecycle.isActive()) {
      throw new InvariantViolationException('M-01', `Material ${materialId} not active or not found`);
    }

    const modelId = this.embeddingProvider?.modelId ?? 'all-MiniLM-L6-v2-int8';
    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: mat.id,
      materialVersion: mat.versionNumber,
      rawText: extractedText,
      maxCharsPerChunk: 600,
      embeddingModelId: modelId,
      createdAt: new Date().toISOString(),
    });

    if (this.embeddingProvider && chunks.length > 0) {
      const vectors = await this.embeddingProvider.embedBatch(chunks.map((c) => c.contentText));
      const chunksWithVectors = chunks.map((c, i) => ({
        ...c,
        embeddingVector: vectors[i] || [],
      }));
      await this.indexRepo.replaceChunksForMaterial(mat.id, chunksWithVectors);
    } else {
      await this.indexRepo.replaceChunksForMaterial(mat.id, chunks);
    }

    await this.uow.execute(async (txId) => {
      mat.markIndexed();
      await this.materialRepo.save(mat, txId);
    });
  }

  public async replaceFileVersion(input: ReplaceFileVersionInput): Promise<StudyMaterial> {
    const updatedMaterial = await this.uow.execute(async (txId) => {
      const mat = await this.materialRepo.findById(input.materialId, txId);
      if (!mat) {
        throw new InvariantViolationException('M-01', `Material ${input.materialId} not found`);
      }
      if (!mat.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'M-06',
          `Cannot replace file version on trashed material ${input.materialId}`,
        );
      }
      const nowIso = new Date().toISOString();
      const nextSync = mat.syncMetadata.advance(
        this.clock.now().toString(),
        input.newContentSha256,
        nowIso,
      );

      mat.replaceFileVersion(
        input.newFilePath,
        input.newContentSha256,
        input.newFileSizeBytes,
        nextSync,
      );
      await this.materialRepo.save(mat, txId);
      return mat;
    });

    // Delete old version chunks and replace with new version chunks
    const modelId = this.embeddingProvider?.modelId ?? 'all-MiniLM-L6-v2-int8';
    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: updatedMaterial.id,
      materialVersion: updatedMaterial.versionNumber,
      rawText: input.newExtractedText,
      maxCharsPerChunk: 600,
      embeddingModelId: modelId,
      createdAt: new Date().toISOString(),
    });

    if (this.embeddingProvider && chunks.length > 0) {
      const vectors = await this.embeddingProvider.embedBatch(chunks.map((c) => c.contentText));
      const chunksWithVectors = chunks.map((c, i) => ({
        ...c,
        embeddingVector: vectors[i] || [],
      }));
      await this.indexRepo.replaceChunksForMaterial(updatedMaterial.id, chunksWithVectors);
    } else {
      await this.indexRepo.replaceChunksForMaterial(updatedMaterial.id, chunks);
    }

    await this.uow.execute(async (txId) => {
      updatedMaterial.markIndexed();
      await this.materialRepo.save(updatedMaterial, txId);
    });

    return updatedMaterial;
  }

  public async trashMaterial(materialId: string, trashBatchId: string): Promise<void> {
    await this.uow.execute(async (txId) => {
      const mat = await this.materialRepo.findById(materialId, txId);
      if (!mat) return;
      const now = new Date().toISOString();
      mat.moveToTrash(now, trashBatchId);
      await this.materialRepo.save(mat, txId);
    });

    // RN-10 / M-06: purge derived index chunks immediately
    await this.indexRepo.deleteChunksForMaterial(materialId);
  }

  public async restoreMaterial(
    materialId: string,
    extractedText?: string,
  ): Promise<StudyMaterial> {
    const restored = await this.uow.execute(async (txId) => {
      const mat = await this.materialRepo.findById(materialId, txId);
      if (!mat) {
        throw new InvariantViolationException('M-01', `Material ${materialId} not found`);
      }
      mat.restore();
      await this.materialRepo.save(mat, txId);
      return mat;
    });

    const textToIndex =
      extractedText !== undefined
        ? extractedText
        : this.materialTextLoader
          ? await this.materialTextLoader(restored)
          : null;

    if (textToIndex && textToIndex.trim().length > 0) {
      await this.reindexMaterial(restored.id, textToIndex);
      const updated = await this.materialRepo.findById(restored.id);
      return updated ?? restored;
    }

    return restored;
  }

  public async listMaterialChunks(materialId: string): Promise<DocumentChunk[]> {
    const chunks = await this.indexRepo.listChunksForMaterial(materialId);
    return [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  public async listActiveMaterials(filter?: {
    query?: string;
    format?: string;
    limit?: number;
  }): Promise<ActiveMaterialSummaryDto[]> {
    const all = await this.materialRepo.listAll(false);
    const normalizedQuery = filter?.query?.trim().toLowerCase() ?? '';
    const normalizedFormat = filter?.format?.trim().toLowerCase() ?? '';
    const limit = Math.min(100, Math.max(1, Math.floor(filter?.limit ?? 50)));

    const active = all.filter((m) => {
      if (!m.lifecycle.isActive()) return false;
      if (normalizedQuery && !m.title.toLowerCase().includes(normalizedQuery)) return false;
      if (normalizedFormat && m.format.toLowerCase() !== normalizedFormat) return false;
      return true;
    });

    const sliced = active.slice(0, limit);
    const results: ActiveMaterialSummaryDto[] = [];

    for (const mat of sliced) {
      const chunks = await this.indexRepo.listChunksForMaterial(mat.id);
      const currentVersionCount = chunks.filter((c) => c.materialVersion === mat.versionNumber).length;
      const disciplineIds = Array.from(new Set(mat.associations.map((a) => a.disciplineId)));

      results.push({
        materialId: mat.id,
        title: mat.title,
        format: mat.format,
        disciplineIds,
        indexingStatus: mat.indexingStatus,
        chunkCount: currentVersionCount,
      });
    }

    return results;
  }

  public async readMaterialContent(
    input: ReadMaterialContentInput,
  ): Promise<ReadMaterialContentResult> {
    let material: StudyMaterial | null = null;
    const requestedId = input.materialId?.trim();
    const requestedTitle = input.titleQuery?.trim().toLowerCase();

    if (requestedId) {
      material = await this.materialRepo.findById(requestedId);
    } else if (requestedTitle) {
      const all = await this.materialRepo.listAll(true);
      const matches = all.filter((m) => m.title.toLowerCase().includes(requestedTitle));
      material = matches.find((m) => m.lifecycle.isActive()) ?? matches[0] ?? null;
    }

    if (!material) {
      return {
        status: 'not_found',
        message: requestedId
          ? `Material '${requestedId}' não encontrado.`
          : 'Nenhum material correspondente foi encontrado.',
        totalChunks: 0,
        offset: 0,
        returnedChunks: 0,
        hasMore: false,
        nextOffset: null,
        chunks: [],
      };
    }

    if (!material.lifecycle.isActive()) {
      return {
        status: 'trashed',
        message: `O material '${material.title}' está na lixeira e não pode ser lido.`,
        materialId: material.id,
        title: material.title,
        format: material.format,
        totalChunks: 0,
        offset: 0,
        returnedChunks: 0,
        hasMore: false,
        nextOffset: null,
        chunks: [],
      };
    }

    const allChunks = await this.indexRepo.listChunksForMaterial(material.id);
    const currentChunks = allChunks
      .filter((c) => c.materialVersion === material.versionNumber)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);

    if (
      material.indexingStatus === 'pending' ||
      material.indexingStatus === 'failed' ||
      currentChunks.length === 0
    ) {
      return {
        status: 'not_indexed',
        message: `O material '${material.title}' ainda não está indexado (status: ${material.indexingStatus}).`,
        materialId: material.id,
        title: material.title,
        format: material.format,
        indexingStatus: material.indexingStatus,
        totalChunks: 0,
        offset: 0,
        returnedChunks: 0,
        hasMore: false,
        nextOffset: null,
        chunks: [],
      };
    }

    const normalizedSection = input.sectionPath?.trim().toLowerCase() ?? '';
    const filteredChunks = normalizedSection
      ? currentChunks.filter((c) => c.headingPath.toLowerCase().includes(normalizedSection))
      : currentChunks;

    const offset = Math.max(0, Math.floor(input.chunkOffset ?? 0));
    const limit = Math.min(20, Math.max(1, Math.floor(input.limit ?? 8)));
    const maxChars = Math.min(24_000, Math.max(1, Math.floor(input.maxChars ?? 12_000)));

    const windowChunks = filteredChunks.slice(offset, offset + limit);
    const selected: Array<{
      readonly chunkIndex: number;
      readonly headingPath: string;
      readonly pageNumber: number | null;
      readonly contentText: string;
    }> = [];

    let usedChars = 0;
    for (const chunk of windowChunks) {
      const nextLen = chunk.contentText.length;
      if (usedChars + nextLen > maxChars) {
        if (selected.length === 0) {
          selected.push({
            chunkIndex: chunk.chunkIndex,
            headingPath: chunk.headingPath,
            pageNumber: chunk.pageNumber,
            contentText: chunk.contentText.slice(0, maxChars),
          });
        }
        break;
      }
      selected.push({
        chunkIndex: chunk.chunkIndex,
        headingPath: chunk.headingPath,
        pageNumber: chunk.pageNumber,
        contentText: chunk.contentText,
      });
      usedChars += nextLen;
    }

    const hasMore = offset + selected.length < filteredChunks.length;
    const nextOffset = hasMore ? offset + selected.length : null;

    return {
      status: 'ok',
      materialId: material.id,
      title: material.title,
      format: material.format,
      indexingStatus: material.indexingStatus,
      totalChunks: filteredChunks.length,
      offset,
      returnedChunks: selected.length,
      hasMore,
      nextOffset,
      chunks: selected,
    };
  }

  public async searchExactText(
    query: string,
    limit = 5,
    materialIds?: ReadonlyArray<string>,
  ): Promise<RAGReference[]> {
    const chunks = await this.indexRepo.searchLexicalFts(query, limit, materialIds);
    const refs: RAGReference[] = [];

    for (const chunk of chunks) {
      const material = await this.materialRepo.findById(chunk.materialId);
      if (!material || !material.lifecycle.isActive()) continue;
      if (material.versionNumber !== chunk.materialVersion) continue;

      refs.push({
        chunkId: chunk.id,
        materialId: material.id,
        materialTitle: material.title,
        versionNumber: chunk.materialVersion,
        headingPath: chunk.headingPath,
        pageNumber: chunk.pageNumber,
        excerpt: chunk.contentText,
        rrfScore: 1.0,
      });
    }

    return refs;
  }

  public async searchHybridRag(
    query: string,
    topK = 5,
    materialIds?: ReadonlyArray<string>,
  ): Promise<RAGReference[]> {
    const lexical = await this.indexRepo.searchLexicalFts(query, topK * 2, materialIds);

    let semantic: typeof lexical = [];
    if (this.embeddingProvider) {
      const queryVec = await this.embeddingProvider.embed(query);
      semantic = await this.indexRepo.searchSemanticVector(queryVec, topK * 2, materialIds);
    } else {
      semantic = await this.indexRepo.searchSemanticVector(query, topK * 2, materialIds);
    }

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
      if (material.versionNumber !== chunk.materialVersion) continue;

      references.push({
        chunkId: chunk.id,
        materialId: material.id,
        materialTitle: material.title,
        versionNumber: chunk.materialVersion,
        headingPath: chunk.headingPath,
        pageNumber: chunk.pageNumber,
        excerpt: chunk.contentText,
        rrfScore: item.rrfScore,
      });
    }

    return references;
  }
}
