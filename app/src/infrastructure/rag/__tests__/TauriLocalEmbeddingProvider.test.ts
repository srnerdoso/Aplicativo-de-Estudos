import { describe, it, expect, vi } from 'vitest';
import {
  TauriLocalEmbeddingProvider,
  computeLocalHashEmbedding,
  DEFAULT_LOCAL_EMBEDDING_DIMENSION,
  DEFAULT_LOCAL_EMBEDDING_MODEL_ID,
} from '../TauriLocalEmbeddingProvider';

function cosineSimilarity(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

describe('TauriLocalEmbeddingProvider (Issue #56)', () => {
  it('computes L2-normalized 384-dim embeddings offline with meaningful semantic similarity', async () => {
    const provider = new TauriLocalEmbeddingProvider({ isTauri: () => false });
    expect(provider.modelId).toBe(DEFAULT_LOCAL_EMBEDDING_MODEL_ID);
    expect(provider.dimension).toBe(DEFAULT_LOCAL_EMBEDDING_DIMENSION);

    const [v1, v2, v3] = await provider.embedBatch([
      'Direito Constitucional: artigo 5 da Constituicao Federal',
      'Constituicao Federal e garantias constitucionais do artigo 5',
      'Mitocondrias e respiracao celular na biologia molecular',
    ]);

    expect(v1).toHaveLength(384);
    const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
    expect(Math.abs(norm - 1.0)).toBeLessThan(1e-4);

    const simRelated = cosineSimilarity(v1, v2);
    const simUnrelated = cosineSimilarity(v1, v3);
    expect(simRelated).toBeGreaterThan(simUnrelated + 0.2);
  });

  it('delegates to Tauri command rag_embed_texts when running in Tauri runtime', async () => {
    const invokeFn = vi.fn().mockResolvedValue({
      modelId: 'local-hash-384-v1',
      dimension: 3,
      embeddings: [
        [0.5, 0.5, 0.707],
        [0.1, 0.2, 0.3],
      ],
    });

    const provider = new TauriLocalEmbeddingProvider({
      isTauri: () => true,
      invokeFn,
      dimension: 3,
    });

    const result = await provider.embedBatch(['texto 1', 'texto 2']);
    expect(invokeFn).toHaveBeenCalledWith('rag_embed_texts', { texts: ['texto 1', 'texto 2'] });
    expect(result).toEqual([
      [0.5, 0.5, 0.707],
      [0.1, 0.2, 0.3],
    ]);
  });

  it('returns zero vector for empty text', () => {
    const vec = computeLocalHashEmbedding('   ', 64);
    expect(vec).toHaveLength(64);
    expect(vec.every((x) => x === 0)).toBe(true);
  });
});
