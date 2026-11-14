use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiModelInfo {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub input_token_limit: u32,
    pub output_token_limit: u32,
    pub supported_generation_methods: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelCatalogSnapshot {
    pub provider: String,
    pub fetched_at_epoch_secs: u64,
    pub key_fingerprint: String,
    pub models: Vec<AiModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiModelCatalogResponse {
    pub provider: String,
    pub models: Vec<AiModelInfo>,
    pub fetched_at_epoch_secs: Option<u64>,
    pub stale: bool,
    pub warning: Option<String>,
}

/// Computes SHA-256 of `raw_key.trim().as_bytes()` and returns lowercase hex of the first 8 bytes (16 hex chars).
pub fn compute_key_fingerprint(raw_key: &str) -> String {
    let trimmed = raw_key.trim();
    let mut hasher = Sha256::new();
    hasher.update(trimmed.as_bytes());
    let hash = hasher.finalize();
    hash[..8]
        .iter()
        .map(|byte| format!("{:02x}", byte))
        .collect::<Vec<_>>()
        .join("")
}

/// Keeps ONLY models where `supported_generation_methods` contains `"generateContent"`.
/// Normalizes `id`: strips `"models/"` prefix (preferring `id`, falling back to `name.strip_prefix("models/")`).
/// Skips any model whose normalized `id` is empty.
/// Deduplicates by `id` (preserving first occurrence) and ensures stable ordering.
pub fn filter_generation_models(models: Vec<AiModelInfo>) -> Vec<AiModelInfo> {
    let mut seen = HashSet::new();
    let mut filtered = Vec::new();

    for mut model in models {
        if !model
            .supported_generation_methods
            .iter()
            .any(|m| m == "generateContent")
        {
            continue;
        }

        let normalized_id = if !model.id.trim().is_empty() {
            model
                .id
                .strip_prefix("models/")
                .unwrap_or(&model.id)
                .trim()
                .to_string()
        } else {
            model
                .name
                .strip_prefix("models/")
                .unwrap_or(&model.name)
                .trim()
                .to_string()
        };

        if normalized_id.is_empty() {
            continue;
        }

        if !seen.insert(normalized_id.clone()) {
            continue;
        }

        model.id = normalized_id;
        if model.display_name.trim().is_empty() {
            model.display_name = model.id.clone();
        }

        filtered.push(model);
    }

    filtered
}

/// Returns true iff:
/// snapshot.key_fingerprint == current_fingerprint && !snapshot.models.is_empty() && now_epoch_secs.saturating_sub(snapshot.fetched_at_epoch_secs) < ttl_secs
pub fn is_fresh(
    snapshot: &ModelCatalogSnapshot,
    current_fingerprint: &str,
    now_epoch_secs: u64,
    ttl_secs: u64,
) -> bool {
    snapshot.key_fingerprint == current_fingerprint
        && !snapshot.models.is_empty()
        && now_epoch_secs.saturating_sub(snapshot.fetched_at_epoch_secs) < ttl_secs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_key_fingerprint() {
        let key = "AIzaSyTest1234567890abcdefghijklmnopqr";
        let fp1 = compute_key_fingerprint(key);
        let fp2 = compute_key_fingerprint(&format!("  {} \n", key));

        assert_eq!(fp1.len(), 16);
        assert_eq!(fp1, fp2);

        let fp_diff = compute_key_fingerprint("AIzaSyDifferentKey9876543210abcdefgh");
        assert_ne!(fp1, fp_diff);
    }

    #[test]
    fn test_filter_generation_models_keeps_only_generate_content() {
        let models = vec![
            AiModelInfo {
                id: "gemini-2.5-flash".to_string(),
                name: "models/gemini-2.5-flash".to_string(),
                display_name: "Gemini 2.5 Flash".to_string(),
                description: "Fast model".to_string(),
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: vec!["generateContent".to_string(), "countTokens".to_string()],
            },
            AiModelInfo {
                id: "text-embedding-004".to_string(),
                name: "models/text-embedding-004".to_string(),
                display_name: "Text Embedding 004".to_string(),
                description: "Embedding only".to_string(),
                input_token_limit: 2048,
                output_token_limit: 0,
                supported_generation_methods: vec!["embedContent".to_string()],
            },
            AiModelInfo {
                id: "models/gemini-1.5-pro".to_string(),
                name: "models/gemini-1.5-pro".to_string(),
                display_name: "".to_string(),
                description: "Pro model".to_string(),
                input_token_limit: 2097152,
                output_token_limit: 8192,
                supported_generation_methods: vec!["generateContent".to_string()],
            },
            // Duplicate of gemini-2.5-flash
            AiModelInfo {
                id: "models/gemini-2.5-flash".to_string(),
                name: "models/gemini-2.5-flash".to_string(),
                display_name: "Duplicate Flash".to_string(),
                description: "Duplicate".to_string(),
                input_token_limit: 1048576,
                output_token_limit: 8192,
                supported_generation_methods: vec!["generateContent".to_string()],
            },
            // Empty id and empty stripped name
            AiModelInfo {
                id: "".to_string(),
                name: "models/".to_string(),
                display_name: "Empty".to_string(),
                description: "Should be dropped".to_string(),
                input_token_limit: 100,
                output_token_limit: 100,
                supported_generation_methods: vec!["generateContent".to_string()],
            },
        ];

        let filtered = filter_generation_models(models);
        assert_eq!(filtered.len(), 2);
        assert_eq!(filtered[0].id, "gemini-2.5-flash");
        assert_eq!(filtered[0].display_name, "Gemini 2.5 Flash");
        assert_eq!(filtered[1].id, "gemini-1.5-pro");
        // Empty display_name fell back to id
        assert_eq!(filtered[1].display_name, "gemini-1.5-pro");
    }

    #[test]
    fn test_is_fresh_conditions() {
        let snapshot = ModelCatalogSnapshot {
            provider: "gemini".to_string(),
            fetched_at_epoch_secs: 1000,
            key_fingerprint: "0123456789abcdef".to_string(),
            models: vec![AiModelInfo {
                id: "gemini-2.5-flash".to_string(),
                name: "models/gemini-2.5-flash".to_string(),
                display_name: "Flash".to_string(),
                description: "".to_string(),
                input_token_limit: 1000,
                output_token_limit: 1000,
                supported_generation_methods: vec!["generateContent".to_string()],
            }],
        };

        // Fresh within TTL
        assert!(is_fresh(&snapshot, "0123456789abcdef", 1500, 1000));

        // Stale if key fingerprint mismatches
        assert!(!is_fresh(&snapshot, "fedcba9876543210", 1500, 1000));

        // Stale if expired (1000 + 1000 <= 2000)
        assert!(!is_fresh(&snapshot, "0123456789abcdef", 2000, 1000));
        assert!(!is_fresh(&snapshot, "0123456789abcdef", 2500, 1000));

        // Stale if models is empty
        let empty_snapshot = ModelCatalogSnapshot {
            models: vec![],
            ..snapshot.clone()
        };
        assert!(!is_fresh(&empty_snapshot, "0123456789abcdef", 1100, 1000));

        // Clock skew: now < fetched_at saturates to 0, which is < ttl_secs
        assert!(is_fresh(&snapshot, "0123456789abcdef", 900, 1000));
    }
}
