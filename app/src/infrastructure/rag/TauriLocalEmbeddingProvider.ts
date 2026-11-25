import { IEmbeddingProviderPort } from '../../domain/rag/IRagRepositories';

export const DEFAULT_LOCAL_EMBEDDING_MODEL_ID = 'local-hash-384-v1';
export const DEFAULT_LOCAL_EMBEDDING_DIMENSION = 384;

interface TauriEmbedBatchResponse {
  modelId: string;
  dimension: number;
  embeddings: number[][];
}

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function defaultIsTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

function fnv1a32(str: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Deterministic 384-dim L2-normalized local embedding fallback (signed feature hashing
 * over Unicode tokens and character trigrams). Used in browser/unit-test environments
 * when the native Rust Tauri runtime is not active.
 */
export function computeLocalHashEmbedding(
  text: string,
  dimension = DEFAULT_LOCAL_EMBEDDING_DIMENSION,
): number[] {
  const vec = new Float64Array(dimension);
  const tokens = text
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);

  if (!tokens || tokens.length === 0) {
    return Array.from(vec);
  }

  const accumulate = (feature: string, weight: number) => {
    const h1 = fnv1a32(feature, 0);
    const h2 = fnv1a32(feature, 0x9e3779b9);
    const idx = h1 % dimension;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const token of tokens) {
    accumulate(token, 2.0);
    if (token.length >= 3) {
      for (let i = 0; i <= token.length - 3; i++) {
        accumulate(token.slice(i, i + 3), 0.75);
      }
    }
  }

  let sumSq = 0;
  for (let i = 0; i < dimension; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    for (let i = 0; i < dimension; i++) {
      vec[i] /= norm;
    }
  }

  return Array.from(vec);
}

/**
 * Local offline IEmbeddingProviderPort implementation (DM-04 / Issue #56).
 * Delegates to Rust Tauri command `rag_embed_texts` when running in desktop Tauri,
 * and falls back to deterministic local feature-hashing in browser/test mode.
 */
export class TauriLocalEmbeddingProvider implements IEmbeddingProviderPort {
  public readonly modelId: string;
  public readonly dimension: number;
  private readonly isTauri: () => boolean;
  private readonly invokeFn?: InvokeFn;

  constructor(options?: {
    modelId?: string;
    dimension?: number;
    isTauri?: () => boolean;
    invokeFn?: InvokeFn;
  }) {
    this.modelId = options?.modelId ?? DEFAULT_LOCAL_EMBEDDING_MODEL_ID;
    this.dimension = options?.dimension ?? DEFAULT_LOCAL_EMBEDDING_DIMENSION;
    this.isTauri = options?.isTauri ?? defaultIsTauriRuntime;
    this.invokeFn = options?.invokeFn;
  }

  public async embed(text: string): Promise<number[]> {
    const [vec] = await this.embedBatch([text]);
    return vec ?? new Array(this.dimension).fill(0);
  }

  public async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    if (this.isTauri()) {
      const invoke = this.invokeFn ?? (await this.loadTauriInvoke());
      const res = await invoke<TauriEmbedBatchResponse>('rag_embed_texts', { texts });
      return res.embeddings;
    }

    return texts.map((t) => computeLocalHashEmbedding(t, this.dimension));
  }

  private async loadTauriInvoke(): Promise<InvokeFn> {
    const mod = await import('@tauri-apps/api/core');
    return mod.invoke as InvokeFn;
  }
}
