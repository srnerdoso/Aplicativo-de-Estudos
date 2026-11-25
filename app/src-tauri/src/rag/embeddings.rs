use serde::{Deserialize, Serialize};

pub const DEFAULT_LOCAL_EMBEDDING_MODEL_ID: &str = "local-hash-384-v1";
pub const DEFAULT_LOCAL_EMBEDDING_DIM: usize = 384;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbedBatchResponse {
    pub model_id: String,
    pub dimension: usize,
    pub embeddings: Vec<Vec<f32>>,
}

/// Port/trait for local offline vector embedding providers (DM-04 / Issue #56).
/// Allows swapping the deterministic offline provider for an ONNX Runtime (`ort`)
/// or `candle` backend without changing callers.
pub trait LocalEmbeddingProvider: Send + Sync {
    fn model_id(&self) -> &str;
    fn dimension(&self) -> usize;
    fn embed(&self, text: &str) -> Result<Vec<f32>, String>;
    fn embed_batch(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, String> {
        texts.iter().map(|t| self.embed(t)).collect()
    }
}

/// Deterministic, 100% offline local embedding provider using signed feature hashing
/// over Unicode word tokens and character trigrams, producing L2-normalized vectors.
#[derive(Debug, Clone)]
pub struct LocalHashEmbeddingProvider {
    model_id: String,
    dimension: usize,
}

impl Default for LocalHashEmbeddingProvider {
    fn default() -> Self {
        Self {
            model_id: DEFAULT_LOCAL_EMBEDDING_MODEL_ID.to_string(),
            dimension: DEFAULT_LOCAL_EMBEDDING_DIM,
        }
    }
}

impl LocalHashEmbeddingProvider {
    pub fn new(model_id: impl Into<String>, dimension: usize) -> Self {
        Self {
            model_id: model_id.into(),
            dimension: dimension.max(32),
        }
    }

    fn fnv1a_hash(bytes: &[u8], seed: u64) -> u64 {
        let mut hash = 0xcbf29ce484222325u64 ^ seed;
        for &b in bytes {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash
    }

    fn accumulate_feature(&self, vec: &mut [f32], feature: &str, weight: f32) {
        let h1 = Self::fnv1a_hash(feature.as_bytes(), 0);
        let h2 = Self::fnv1a_hash(feature.as_bytes(), 0x9e3779b97f4a7c15);
        let idx = (h1 as usize) % self.dimension;
        let sign = if (h2 & 1) == 0 { 1.0f32 } else { -1.0f32 };
        vec[idx] += sign * weight;
    }
}

impl LocalEmbeddingProvider for LocalHashEmbeddingProvider {
    fn model_id(&self) -> &str {
        &self.model_id
    }

    fn dimension(&self) -> usize {
        self.dimension
    }

    fn embed(&self, text: &str) -> Result<Vec<f32>, String> {
        let mut vec = vec![0.0f32; self.dimension];
        let lower = text.to_lowercase();

        let tokens: Vec<String> = lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect();

        if tokens.is_empty() {
            return Ok(vec);
        }

        for token in &tokens {
            // Word-level feature (stronger weight)
            self.accumulate_feature(&mut vec, token, 2.0);

            // Subword character trigrams for morphological similarity (e.g. constitucional / constituição)
            let chars: Vec<char> = token.chars().collect();
            if chars.len() >= 3 {
                for window in chars.windows(3) {
                    let trigram: String = window.iter().collect();
                    self.accumulate_feature(&mut vec, &trigram, 0.75);
                }
            }
        }

        // L2 normalize
        let norm: f32 = vec.iter().map(|x| x * x).sum::<f32>().sqrt();
        if norm > 0.0 {
            for x in &mut vec {
                *x /= norm;
            }
        }

        Ok(vec)
    }
}

pub fn embed_texts_local(texts: &[String]) -> Result<EmbedBatchResponse, String> {
    let provider = LocalHashEmbeddingProvider::default();
    let embeddings = provider.embed_batch(texts)?;
    Ok(EmbedBatchResponse {
        model_id: provider.model_id().to_string(),
        dimension: provider.dimension(),
        embeddings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
        let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
        let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
        let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
        if norm_a == 0.0 || norm_b == 0.0 {
            0.0
        } else {
            dot / (norm_a * norm_b)
        }
    }

    #[test]
    fn produces_normalized_384_dim_vectors_with_semantic_similarity() {
        let provider = LocalHashEmbeddingProvider::default();
        assert_eq!(provider.dimension(), 384);

        let v1 = provider
            .embed("Direito Constitucional: artigo 5 da Constituicao Federal")
            .unwrap();
        let v2 = provider
            .embed("Constituicao Federal e garantias constitucionais do artigo 5")
            .unwrap();
        let v3 = provider
            .embed("Mitocondrias e respiracao celular na biologia molecular")
            .unwrap();

        assert_eq!(v1.len(), 384);
        let norm: f32 = v1.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 1e-4, "vector should be L2-normalized");

        let sim_related = cosine_similarity(&v1, &v2);
        let sim_unrelated = cosine_similarity(&v1, &v3);
        assert!(
            sim_related > sim_unrelated + 0.2,
            "related texts ({}) must score significantly higher than unrelated ({})",
            sim_related,
            sim_unrelated
        );
    }

    #[test]
    fn embed_batch_returns_one_vector_per_input() {
        let res = embed_texts_local(&[
            "Direito Penal".to_string(),
            "Direito Civil".to_string(),
            "".to_string(),
        ])
        .unwrap();

        assert_eq!(res.model_id, DEFAULT_LOCAL_EMBEDDING_MODEL_ID);
        assert_eq!(res.dimension, 384);
        assert_eq!(res.embeddings.len(), 3);
        assert!(res.embeddings[2].iter().all(|&x| x == 0.0));
    }
}
