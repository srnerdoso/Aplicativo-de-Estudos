import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';
import {
  IDerivedRagIndexRepository,
  IEmbeddingProviderPort,
  IStudyMaterialRepository,
} from '../../../domain/rag/IRagRepositories';
import { DocumentChunk, StudyMaterial } from '../../../domain/rag/StudyMaterialModels';

export class InMemoryStudyMaterialRepository
  implements IStudyMaterialRepository, SnapshotableRepository
{
  private items = new Map<string, StudyMaterial>();

  private clone(mat: StudyMaterial): StudyMaterial {
    return mat.clone();
  }

  createSnapshot(): unknown {
    const copy = new Map<string, StudyMaterial>();
    for (const [id, m] of this.items.entries()) {
      copy.set(id, this.clone(m));
    }
    return copy;
  }

  restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, StudyMaterial>;
    const restored = new Map<string, StudyMaterial>();
    for (const [id, m] of data.entries()) {
      restored.set(id, this.clone(m));
    }
    this.items = restored;
  }

  async save(material: StudyMaterial): Promise<void> {
    this.items.set(material.id, this.clone(material));
  }

  async findById(id: string): Promise<StudyMaterial | null> {
    const found = this.items.get(id);
    return found ? this.clone(found) : null;
  }

  async findByContentSha256(contentSha256: string): Promise<StudyMaterial | null> {
    for (const m of this.items.values()) {
      if (m.contentSha256 === contentSha256 && m.lifecycle.isActive()) {
        return this.clone(m);
      }
    }
    return null;
  }

  async listAll(includeTrashed = false): Promise<StudyMaterial[]> {
    return [...this.items.values()]
      .filter((m) => includeTrashed || m.lifecycle.isActive())
      .map((m) => this.clone(m));
  }

  async delete(id: string): Promise<void> {
    this.items.delete(id);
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
      this.chunks.set(chunk.id, { ...chunk });
    }
  }

  async deleteChunksForMaterial(materialId: string): Promise<void> {
    for (const [id, c] of this.chunks.entries()) {
      if (c.materialId === materialId) {
        this.chunks.delete(id);
      }
    }
  }

  async searchLexicalFts(
    query: string,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]> {
    const terms = query
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return [...this.chunks.values()]
      .filter((c) => {
        if (materialIds && !materialIds.includes(c.materialId)) return false;
        const hay = `${c.headingPath} ${c.contentText}`.toLocaleLowerCase();
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, limit);
  }

  async searchSemanticVector(
    query: string | ReadonlyArray<number>,
    limit: number,
    materialIds?: ReadonlyArray<string>,
  ): Promise<DocumentChunk[]> {
    if (typeof query === 'string') {
      return this.searchLexicalFts(query, limit, materialIds);
    }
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

    return [...this.chunks.values()]
      .filter((c) => !materialIds || materialIds.includes(c.materialId))
      .map((c) => ({
        chunk: c,
        score: c.embeddingVector.length ? cosineSim(query, c.embeddingVector) : 0,
      }))
      .filter((item) => item.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((item) => item.chunk);
  }

  async findChunkById(chunkId: string): Promise<DocumentChunk | null> {
    const found = this.chunks.get(chunkId);
    return found ? { ...found } : null;
  }

  async listChunksForMaterial(materialId: string): Promise<DocumentChunk[]> {
    return [...this.chunks.values()]
      .filter((c) => c.materialId === materialId)
      .map((c) => ({ ...c }));
  }

  async clearAll(): Promise<void> {
    this.chunks.clear();
  }
}

export class MockEmbeddingProvider implements IEmbeddingProviderPort {
  public readonly modelId = 'all-MiniLM-L6-v2-int8';
  public readonly dimension = 384;

  async embed(text: string): Promise<number[]> {
    const vec = new Array(this.dimension).fill(0);
    const tokens = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 2);

    for (const token of tokens) {
      let h = 0;
      for (let i = 0; i < token.length; i++) {
        h = (h * 31 + token.charCodeAt(i)) >>> 0;
      }
      const idx = h % this.dimension;
      vec[idx] += 1;
    }
    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vec.map((v) => v / norm);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map((t) => this.embed(t)));
  }
}
