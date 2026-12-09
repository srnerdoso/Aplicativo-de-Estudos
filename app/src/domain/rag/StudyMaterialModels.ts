import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type StudyMaterialFormat = 'pdf' | 'md' | 'txt' | 'epub' | 'docx' | 'webpage';
export type IndexingStatus =
  | 'pending'
  | 'indexing'
  | 'ready'
  | 'failed'
  | 'outdated'
  | 'indexed'
  | 'removed';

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
  readonly versionNumber?: number;
  readonly headingPath: string;
  readonly pageNumber: number | null;
  readonly excerpt: string;
  readonly rrfScore: number;
}

export interface MaterialQuestionAssociation {
  readonly targetKind: 'question';
  readonly targetId: string;
}

export class StudyMaterial extends AggregateRoot<string> {
  private _questionIds: string[];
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
    private _createdAt: string,
    private _updatedAt: string,
    questionIds: ReadonlyArray<string> = [],
  ) {
    super(id);
    this._questionIds = Array.from(new Set(questionIds.map((q) => q.trim()).filter(Boolean)));
  }

  public static create(input: {
    id: string;
    title: string;
    format: StudyMaterialFormat;
    filePath: string;
    contentSha256: string;
    fileSizeBytes: number;
    associations?: ReadonlyArray<KnowledgeNodeRef>;
    syncMetadata: SyncMetadata;
    createdAt?: string;
    updatedAt?: string;
  }): StudyMaterial {
    const trimmedTitle = input.title ? input.title.trim() : '';
    if (!trimmedTitle) {
      throw new InvariantViolationException('M-01', 'StudyMaterial title cannot be empty');
    }

    const allowedFormats: StudyMaterialFormat[] = ['pdf', 'md', 'txt', 'epub', 'docx', 'webpage'];
    if (!allowedFormats.includes(input.format)) {
      throw new InvariantViolationException(
        'M-01',
        `Unsupported format ${input.format}. Must be one of: ${allowedFormats.join(', ')}`,
      );
    }

    const trimmedSha = input.contentSha256 ? input.contentSha256.trim() : '';
    if (!trimmedSha) {
      throw new InvariantViolationException('M-02', 'contentSha256 is required and cannot be empty');
    }

    if (typeof input.fileSizeBytes !== 'number' || input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'fileSizeBytes must be a positive integer');
    }

    const now = input.createdAt || new Date().toISOString();

    return new StudyMaterial(
      input.id,
      trimmedTitle,
      input.format,
      input.filePath,
      trimmedSha,
      input.fileSizeBytes,
      1,
      input.associations ? [...input.associations] : [],
      'pending',
      LifecycleState.active(),
      input.syncMetadata,
      now,
      input.updatedAt || now,
    );
  }

  public static reconstitute(props: {
    id: string;
    title: string;
    format: StudyMaterialFormat;
    filePath: string;
    contentSha256: string;
    fileSizeBytes: number;
    versionNumber: number;
    associations: KnowledgeNodeRef[];
    indexingStatus: IndexingStatus;
    lifecycle: LifecycleState;
    syncMetadata: SyncMetadata;
    createdAt: string;
    updatedAt: string;
  }): StudyMaterial {
    return new StudyMaterial(
      props.id,
      props.title,
      props.format,
      props.filePath,
      props.contentSha256,
      props.fileSizeBytes,
      props.versionNumber,
      [...props.associations],
      props.indexingStatus,
      props.lifecycle,
      props.syncMetadata,
      props.createdAt,
      props.updatedAt,
    );
  }

  public clone(): StudyMaterial {
    return new StudyMaterial(
      this.id,
      this._title,
      this.format,
      this._filePath,
      this._contentSha256,
      this._fileSizeBytes,
      this._versionNumber,
      [...this._associations],
      this._indexingStatus,
      this._lifecycle,
      this._syncMetadata,
      this._createdAt,
      this._updatedAt,
    );
  }

  public markIndexingReady(): void {
    this._indexingStatus = 'ready';
    this._updatedAt = new Date().toISOString();
  }

  public markIndexingInProgress(): void {
    this._indexingStatus = 'indexing';
    this._updatedAt = new Date().toISOString();
  }

  public markIndexed(): void {
    this._indexingStatus = 'ready';
    this._updatedAt = new Date().toISOString();
  }

  public markIndexingFailed(): void {
    this._indexingStatus = 'failed';
    this._updatedAt = new Date().toISOString();
  }

  public replaceFileVersion(
    newFilePath: string,
    newSha256: string,
    newSizeBytes: number,
    nextSync: SyncMetadata,
  ): void {
    if (!this._lifecycle.isActive()) {
      throw new InvariantViolationException(
        'M-06',
        'Cannot replace file version on trashed or inactive material',
      );
    }
    const trimmedSha = newSha256 ? newSha256.trim() : '';
    if (!trimmedSha) {
      throw new InvariantViolationException('M-02', 'contentSha256 is required for file replacement');
    }
    if (typeof newSizeBytes !== 'number' || newSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'fileSizeBytes must be a positive integer');
    }
    this._filePath = newFilePath;
    this._contentSha256 = trimmedSha;
    this._fileSizeBytes = newSizeBytes;
    this._versionNumber += 1;
    this._indexingStatus = 'outdated';
    this._syncMetadata = nextSync;
    this._updatedAt = new Date().toISOString();
  }

  public addAssociation(ref: KnowledgeNodeRef): void {
    const key = ref.toKey();
    if (!this._associations.some((a) => a.toKey() === key)) {
      this._associations.push(ref);
      this._updatedAt = new Date().toISOString();
    }
  }

  public removeAssociation(ref: KnowledgeNodeRef): void {
    const key = ref.toKey();
    this._associations = this._associations.filter((a) => a.toKey() !== key);
    this._updatedAt = new Date().toISOString();
  }

  public addQuestionAssociation(questionId: string): void {
    const trimmed = questionId.trim();
    if (trimmed && !this._questionIds.includes(trimmed)) {
      this._questionIds.push(trimmed);
      this._updatedAt = new Date().toISOString();
    }
  }

  public removeQuestionAssociation(questionId: string): void {
    const trimmed = questionId.trim();
    this._questionIds = this._questionIds.filter((q) => q !== trimmed);
    this._updatedAt = new Date().toISOString();
  }

  public moveToTrash(deletedAt: string, trashBatchId: string): void {
    this._lifecycle = LifecycleState.trashed(deletedAt, trashBatchId);
    this._indexingStatus = 'removed';
    this._updatedAt = deletedAt;
  }

  public restore(): void {
    this._lifecycle = LifecycleState.active();
    this._indexingStatus = 'pending';
    this._updatedAt = new Date().toISOString();
  }

  public updateTitle(newTitle: string): void {
    const trimmed = newTitle.trim();
    if (!trimmed) {
      throw new InvariantViolationException('M-01', 'StudyMaterial title cannot be empty');
    }
    this._title = trimmed;
    this._updatedAt = new Date().toISOString();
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
  get associatedQuestionIds(): ReadonlyArray<string> {
    return this._questionIds;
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
  get createdAt(): string {
    return this._createdAt;
  }
  get updatedAt(): string {
    return this._updatedAt;
  }
}

export class SemanticChunkingPolicy {
  public static readonly DEFAULT_OVERLAP_RATIO = 0.15;

  public static chunkDocument(input: {
    materialId: string;
    materialVersion: number;
    rawText: string;
    maxCharsPerChunk?: number;
    overlapRatio?: number;
    embeddingModelId?: string;
    createdAt?: string;
  }): DocumentChunk[] {
    const maxChars = input.maxCharsPerChunk ?? 600;
    const rawOverlap = input.overlapRatio ?? SemanticChunkingPolicy.DEFAULT_OVERLAP_RATIO;
    const overlapRatio = Math.min(0.45, Math.max(0, rawOverlap));
    const computedOverlapChars = Math.floor(maxChars * overlapRatio);
    // Avoid meaningless 1-char overlap on tiny synthetic maxChars (< 50)
    const overlapChars = maxChars >= 50 ? computedOverlapChars : 0;
    const effectiveSegmentMax =
      overlapChars > 0 ? Math.max(1, maxChars - overlapChars - 1) : maxChars;
    const modelId = input.embeddingModelId ?? 'all-MiniLM-L6-v2-int8';
    const createdAt = input.createdAt ?? new Date().toISOString();

    // Normalize form-feed page breaks into explicit page markers
    let normalizedText = input.rawText;
    if (normalizedText.includes('\f')) {
      const pages = normalizedText.split('\f');
      normalizedText = pages
        .map((pageText, idx) => `--- [Page ${idx + 1}] ---\n\n${pageText.trim()}`)
        .join('\n\n');
    }

    const blocks = normalizedText
      .split(/\r?\n\r?\n+/)
      .map((b) => b.trim())
      .filter(Boolean);

    const chunks: DocumentChunk[] = [];
    let currentHeading = 'Documento Geral';
    let currentPageNumber: number | null = 1;
    let buffer = '';

    const extractOverlapTail = (text: string): string => {
      if (overlapChars <= 0 || text.length <= overlapChars) {
        return overlapChars > 0 ? text : '';
      }
      const rawTail = text.slice(text.length - overlapChars);
      const firstSpace = rawTail.indexOf(' ');
      if (firstSpace > 0 && firstSpace < rawTail.length - 1) {
        return rawTail.slice(firstSpace + 1).trim();
      }
      return rawTail.trim();
    };

    const flushBuffer = (carryOverlap: boolean) => {
      const trimmed = buffer.trim();
      if (!trimmed) {
        buffer = '';
        return;
      }
      const idx = chunks.length;
      chunks.push({
        id: `${input.materialId}:v${input.materialVersion}:c${idx}`,
        materialId: input.materialId,
        materialVersion: input.materialVersion,
        chunkIndex: idx,
        headingPath: currentHeading,
        pageNumber: currentPageNumber,
        contentText: trimmed,
        embeddingVector: [],
        embeddingModelId: modelId,
        createdAt,
      });
      buffer = carryOverlap ? extractOverlapTail(trimmed) : '';
    };

    for (const block of blocks) {
      // Check for page markers, e.g. --- [Page X] ---
      const pageMatch = block.match(/^---\s*\[(?:Page|Página)\s+(\d+)\]\s*---/i);
      if (pageMatch) {
        flushBuffer(false);
        currentPageNumber = parseInt(pageMatch[1], 10);
        continue;
      }

      if (block.startsWith('#')) {
        flushBuffer(false);
        currentHeading = block.replace(/^#+\s*/, '').trim();
        continue;
      }

      const subBlocks = SemanticChunkingPolicy.splitOversizedBlock(block, effectiveSegmentMax);
      for (const subBlock of subBlocks) {
        if (buffer.length + subBlock.length + 1 > maxChars && buffer.length > 0) {
          flushBuffer(true);
        }
        if (buffer.length + subBlock.length + 1 > maxChars) {
          // Ensure final chunk never exceeds maxChars even when overlap was carried
          buffer = '';
        }
        buffer = buffer ? `${buffer}\n${subBlock}` : subBlock;
      }
    }
    flushBuffer(false);

    return chunks;
  }

  private static splitOversizedBlock(block: string, maxChars: number): string[] {
    if (block.length <= maxChars) {
      return [block];
    }

    const segments: string[] = [];
    let start = 0;
    const minBreakOffset = Math.floor(maxChars * 0.5);

    while (start < block.length) {
      const remaining = block.length - start;
      if (remaining <= maxChars) {
        const tail = block.slice(start).trim();
        if (tail) {
          segments.push(tail);
        }
        break;
      }

      const windowEnd = start + maxChars;
      const slice = block.slice(start, windowEnd);

      // 1. Prefer sentence boundary ('. ', '! ', '? ', '\n') in the second half of the slice
      let splitOffset = -1;
      for (let i = slice.length - 1; i >= minBreakOffset; i--) {
        const ch = slice[i];
        if (ch === '\n') {
          splitOffset = i + 1;
          break;
        }
        if ((ch === '.' || ch === '!' || ch === '?') && i + 1 < slice.length && /\s/.test(slice[i + 1])) {
          splitOffset = i + 1;
          break;
        }
      }

      // 2. Otherwise prefer last whitespace in the second half of the slice
      if (splitOffset === -1) {
        for (let i = slice.length - 1; i >= minBreakOffset; i--) {
          if (/\s/.test(slice[i])) {
            splitOffset = i;
            break;
          }
        }
      }

      // 3. Otherwise hard-split at maxChars so progress is strictly guaranteed
      const end = splitOffset > 0 ? start + splitOffset : windowEnd;
      const segment = block.slice(start, end).trim();
      if (segment) {
        segments.push(segment);
      }

      start = end;
      while (start < block.length && /\s/.test(block[start])) {
        start++;
      }
    }

    return segments;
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
