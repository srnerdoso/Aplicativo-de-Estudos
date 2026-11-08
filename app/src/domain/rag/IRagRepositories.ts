import { DocumentChunk, StudyMaterial } from './StudyMaterialModels';

export interface IStudyMaterialRepository {
  save(material: StudyMaterial, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<StudyMaterial | null>;
  findByContentSha256(contentSha256: string, txId?: string | null): Promise<StudyMaterial | null>;
  listAll(includeTrashed?: boolean, txId?: string | null): Promise<StudyMaterial[]>;
  delete(id: string, txId?: string | null): Promise<void>;
}

export interface IDerivedRagIndexRepository {
  replaceChunksForMaterial(
    materialId: string,
    chunks: ReadonlyArray<DocumentChunk>,
  ): Promise<void>;
  deleteChunksForMaterial(materialId: string): Promise<void>;
  searchLexicalFts(
    query: string,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]>;
  searchSemanticVector(
    query: string | ReadonlyArray<number>,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]>;
  findChunkById(chunkId: string): Promise<DocumentChunk | null>;
  listChunksForMaterial(materialId: string): Promise<DocumentChunk[]>;
  clearAll(): Promise<void>;
}

export interface IEmbeddingProviderPort {
  readonly modelId: string;
  readonly dimension: number;
  embed(text: string): Promise<number[]>;
  embedBatch(texts: string[]): Promise<number[][]>;
}
