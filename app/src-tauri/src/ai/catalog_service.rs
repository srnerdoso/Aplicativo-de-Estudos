use super::gemini_client::{CatalogFetchError, ModelCatalogFetcher};
use super::model_catalog::{
    compute_key_fingerprint, is_fresh, AiModelCatalogResponse, ModelCatalogSnapshot,
};
use crate::security::SecretVault;
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub const GEMINI_VAULT_KEY: &str = "keychain://studyapp/gemini-api-key";
pub const DEFAULT_CATALOG_TTL_SECS: u64 = 86_400; // 24h

pub fn current_epoch_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub struct ModelCatalogService {
    vault: Arc<dyn SecretVault>,
    fetcher: Arc<dyn ModelCatalogFetcher>,
    cache_path: PathBuf,
    ttl_secs: u64,
    refresh_lock: tokio::sync::Mutex<()>,
}

impl ModelCatalogService {
    pub fn new(
        vault: Arc<dyn SecretVault>,
        fetcher: Arc<dyn ModelCatalogFetcher>,
        cache_path: PathBuf,
        ttl_secs: u64,
    ) -> Self {
        Self {
            vault,
            fetcher,
            cache_path,
            ttl_secs,
            refresh_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn cache_path(&self) -> &Path {
        &self.cache_path
    }

    pub async fn get_catalog(&self, force_refresh: bool) -> Result<AiModelCatalogResponse, String> {
        self.get_catalog_at(force_refresh, current_epoch_secs())
            .await
    }

    pub async fn get_catalog_at(
        &self,
        force_refresh: bool,
        now_epoch_secs: u64,
    ) -> Result<AiModelCatalogResponse, String> {
        // 1. Read key from vault
        let raw_key = self
            .vault
            .get_secret(GEMINI_VAULT_KEY)
            .map_err(|e| format!("Erro ao acessar cofre seguro: {}", e))?;

        let api_key = match raw_key {
            Some(ref k) if !k.trim().is_empty() => k.trim().to_string(),
            _ => {
                return Err(
                    "Nenhuma chave de API Gemini configurada no cofre local.".to_string(),
                );
            }
        };

        // 2. Compute fingerprint
        let current_fingerprint = compute_key_fingerprint(&api_key);

        // 3. Try reading snapshot from cache
        let cached_snapshot = read_cached_snapshot(&self.cache_path);

        // 4. Return fresh cache if available and not force_refresh
        if !force_refresh {
            if let Some(ref snap) = cached_snapshot {
                if is_fresh(snap, &current_fingerprint, now_epoch_secs, self.ttl_secs) {
                    return Ok(AiModelCatalogResponse {
                        provider: snap.provider.clone(),
                        models: snap.models.clone(),
                        fetched_at_epoch_secs: Some(snap.fetched_at_epoch_secs),
                        stale: false,
                        warning: None,
                    });
                }
            }
        }

        // 5. Double-checked locking
        let _guard = self.refresh_lock.lock().await;

        if !force_refresh {
            let fresh_check = read_cached_snapshot(&self.cache_path);
            if let Some(ref snap) = fresh_check {
                if is_fresh(snap, &current_fingerprint, now_epoch_secs, self.ttl_secs) {
                    return Ok(AiModelCatalogResponse {
                        provider: snap.provider.clone(),
                        models: snap.models.clone(),
                        fetched_at_epoch_secs: Some(snap.fetched_at_epoch_secs),
                        stale: false,
                        warning: None,
                    });
                }
            }
        }

        // 6. Fetch from Gemini API
        match self.fetcher.fetch_models(&api_key).await {
            Ok(models) => {
                let snapshot = ModelCatalogSnapshot {
                    provider: "gemini".to_string(),
                    fetched_at_epoch_secs: now_epoch_secs,
                    key_fingerprint: current_fingerprint,
                    models: models.clone(),
                };

                let json_data = serde_json::to_string_pretty(&snapshot)
                    .map_err(|e| format!("Falha ao serializar catálogo: {}", e))?;

                write_cache_atomically(&self.cache_path, &json_data)?;

                Ok(AiModelCatalogResponse {
                    provider: "gemini".to_string(),
                    models,
                    fetched_at_epoch_secs: Some(now_epoch_secs),
                    stale: false,
                    warning: None,
                })
            }
            Err(CatalogFetchError::InvalidApiKey(msg)) | Err(CatalogFetchError::Forbidden(msg)) => {
                // Do NOT write cache and do NOT return stale cache
                Err(msg)
            }
            Err(err) => {
                // RateLimited, Network, MalformedResponse
                // If matching cached snapshot exists, fall back to stale
                let fallback_snapshot = read_cached_snapshot(&self.cache_path);
                if let Some(snap) = fallback_snapshot {
                    if snap.key_fingerprint == current_fingerprint && !snap.models.is_empty() {
                        return Ok(AiModelCatalogResponse {
                            provider: snap.provider,
                            models: snap.models,
                            fetched_at_epoch_secs: Some(snap.fetched_at_epoch_secs),
                            stale: true,
                            warning: Some(format!(
                                "Usando lista em cache (possivelmente desatualizada): {}",
                                err
                            )),
                        });
                    }
                }

                Err(err.to_string())
            }
        }
    }

    pub fn clear_cache(&self) -> Result<(), String> {
        if self.cache_path.exists() {
            let _ = std::fs::remove_file(&self.cache_path);
        }
        let tmp_path = PathBuf::from(format!("{}.tmp", self.cache_path.to_string_lossy()));
        if tmp_path.exists() {
            let _ = std::fs::remove_file(&tmp_path);
        }
        Ok(())
    }
}

fn read_cached_snapshot(path: &Path) -> Option<ModelCatalogSnapshot> {
    if !path.exists() {
        return None;
    }
    let data = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&data).ok()
}

fn write_cache_atomically(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let tmp_path = PathBuf::from(format!("{}.tmp", path.to_string_lossy()));
    std::fs::write(&tmp_path, content).map_err(|e| e.to_string())?;

    // Attempt direct atomic rename first (on Windows/Unix, this is atomic and replaces existing destination)
    match std::fs::rename(&tmp_path, path) {
        Ok(_) => Ok(()),
        Err(_) => {
            // Fallback for filesystem edge cases (e.g. cross-volume boundary)
            let copy_res = std::fs::copy(&tmp_path, path);
            let _ = std::fs::remove_file(&tmp_path);
            copy_res.map(|_| ()).map_err(|e| e.to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::model_catalog::AiModelInfo;
    use crate::security::InMemorySecretVault;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;

    struct FakeModelCatalogFetcher {
        call_count: AtomicUsize,
        next_result: Mutex<Option<Result<Vec<AiModelInfo>, CatalogFetchError>>>,
        default_models: Vec<AiModelInfo>,
    }

    impl FakeModelCatalogFetcher {
        fn new(default_models: Vec<AiModelInfo>) -> Self {
            Self {
                call_count: AtomicUsize::new(0),
                next_result: Mutex::new(None),
                default_models,
            }
        }

        fn set_next_result(&self, result: Result<Vec<AiModelInfo>, CatalogFetchError>) {
            *self.next_result.lock().unwrap() = Some(result);
        }

        fn calls(&self) -> usize {
            self.call_count.load(Ordering::SeqCst)
        }
    }

    impl ModelCatalogFetcher for FakeModelCatalogFetcher {
        fn fetch_models<'a>(&'a self, _api_key: &'a str) -> super::super::gemini_client::FetchFuture<'a> {
            self.call_count.fetch_add(1, Ordering::SeqCst);
            let res = self
                .next_result
                .lock()
                .unwrap()
                .take()
                .unwrap_or_else(|| Ok(self.default_models.clone()));

            Box::pin(async move { res })
        }
    }

    fn sample_model(id: &str) -> AiModelInfo {
        AiModelInfo {
            id: id.to_string(),
            name: format!("models/{}", id),
            display_name: format!("Display {}", id),
            description: "Test description".to_string(),
            input_token_limit: 1000,
            output_token_limit: 1000,
            supported_generation_methods: vec!["generateContent".to_string()],
        }
    }

    struct TestFixture {
        pub vault: Arc<InMemorySecretVault>,
        pub fetcher: Arc<FakeModelCatalogFetcher>,
        pub cache_path: PathBuf,
        pub service: ModelCatalogService,
    }

    impl TestFixture {
        fn new() -> Self {
            let vault = Arc::new(InMemorySecretVault::new());
            let fetcher = Arc::new(FakeModelCatalogFetcher::new(vec![
                sample_model("gemini-2.5-flash"),
                sample_model("gemini-1.5-pro"),
            ]));

            let unique_id = uuid::Uuid::new_v4();
            let cache_path = std::env::temp_dir()
                .join(format!("studyapp_test_cache_{}", unique_id))
                .join("ai-model-catalog.json");

            let service = ModelCatalogService::new(
                vault.clone(),
                fetcher.clone(),
                cache_path.clone(),
                DEFAULT_CATALOG_TTL_SECS,
            );

            Self {
                vault,
                fetcher,
                cache_path,
                service,
            }
        }
    }

    impl Drop for TestFixture {
        fn drop(&mut self) {
            let _ = self.service.clear_cache();
            if let Some(parent) = self.cache_path.parent() {
                let _ = std::fs::remove_dir_all(parent);
            }
        }
    }

    // 1. Error when vault has no key.
    #[test]
    fn test_error_when_vault_has_no_key() {
        let fixture = TestFixture::new();
        let res = tauri::async_runtime::block_on(fixture.service.get_catalog(false));

        assert!(res.is_err());
        assert_eq!(
            res.unwrap_err(),
            "Nenhuma chave de API Gemini configurada no cofre local."
        );
        assert_eq!(fixture.fetcher.calls(), 0);
    }

    // 2. First fetch succeeds -> writes ai-model-catalog.json, stale: false, second call is cache hit.
    #[test]
    fn test_first_fetch_writes_cache_and_second_call_hits_cache() {
        let fixture = TestFixture::new();
        let key = "AIzaSyTestKeyForCatalogService123456";
        fixture.vault.set_secret(GEMINI_VAULT_KEY, key).unwrap();

        let t0 = 100_000;
        let res1 = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0))
            .expect("first call should succeed");

        assert_eq!(res1.models.len(), 2);
        assert!(!res1.stale);
        assert!(res1.warning.is_none());
        assert_eq!(res1.fetched_at_epoch_secs, Some(t0));
        assert_eq!(fixture.fetcher.calls(), 1);
        assert!(fixture.cache_path.exists());

        // Second call within TTL (t0 + 3600 < t0 + 86400)
        let res2 = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0 + 3600))
            .expect("second call should hit cache");

        assert_eq!(res2.models.len(), 2);
        assert!(!res2.stale);
        assert_eq!(res2.fetched_at_epoch_secs, Some(t0));
        // Fetcher was NOT called again
        assert_eq!(fixture.fetcher.calls(), 1);
    }

    // 3. force_refresh: true bypasses fresh cache and hits fetcher again.
    #[test]
    fn test_force_refresh_bypasses_fresh_cache() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyTestKey").unwrap();

        let t0 = 100_000;
        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0)).unwrap();
        assert_eq!(fixture.fetcher.calls(), 1);

        let res_forced = tauri::async_runtime::block_on(fixture.service.get_catalog_at(true, t0 + 10))
            .expect("force refresh should succeed");

        assert_eq!(fixture.fetcher.calls(), 2);
        assert_eq!(res_forced.fetched_at_epoch_secs, Some(t0 + 10));
        assert!(!res_forced.stale);
    }

    // 4. Expired TTL triggers re-fetch cleanly.
    #[test]
    fn test_expired_ttl_triggers_refetch() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyTestKey").unwrap();

        let t0 = 100_000;
        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0)).unwrap();
        assert_eq!(fixture.fetcher.calls(), 1);

        // Advance beyond TTL (86_400)
        let t1 = t0 + DEFAULT_CATALOG_TTL_SECS + 1;
        let res_expired = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t1))
            .expect("expired cache should trigger refetch");

        assert_eq!(fixture.fetcher.calls(), 2);
        assert_eq!(res_expired.fetched_at_epoch_secs, Some(t1));
        assert!(!res_expired.stale);
    }

    // 5. Rotating API key invalidates old cache (key_fingerprint mismatch) and re-fetches.
    #[test]
    fn test_rotating_key_invalidates_cache_and_refetches() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyOldKey12345678").unwrap();

        let t0 = 100_000;
        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0)).unwrap();
        assert_eq!(fixture.fetcher.calls(), 1);

        // Rotate key
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyNewRotatedKey87654321").unwrap();

        // Even within TTL, fingerprint mismatch must trigger re-fetch
        let res_new_key = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0 + 100))
            .expect("rotating key should trigger refetch");

        assert_eq!(fixture.fetcher.calls(), 2);
        assert!(!res_new_key.stale);
    }

    // 6. Network/RateLimited error with matching cached snapshot falls back to stale: true with warning.
    #[test]
    fn test_network_or_ratelimit_error_falls_back_to_stale_cache() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyStableKey").unwrap();

        let t0 = 100_000;
        // Warm the cache
        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0)).unwrap();
        assert_eq!(fixture.fetcher.calls(), 1);

        // Force a network error on next fetch
        fixture.fetcher.set_next_result(Err(CatalogFetchError::Network(
            "Conexão recusada ao endpoint Gemini".to_string(),
        )));

        // Request with force_refresh = true
        let res_fallback = tauri::async_runtime::block_on(fixture.service.get_catalog_at(true, t0 + 200))
            .expect("should fall back to stale cache");

        assert_eq!(fixture.fetcher.calls(), 2);
        assert!(res_fallback.stale);
        assert_eq!(res_fallback.fetched_at_epoch_secs, Some(t0));
        assert!(res_fallback.warning.is_some());
        assert!(res_fallback
            .warning
            .unwrap()
            .contains("Conexão recusada ao endpoint Gemini"));
    }

    // 7. InvalidApiKey / Forbidden returns Err(...) and does NOT write cache or serve stale cache.
    #[test]
    fn test_invalid_api_key_or_forbidden_does_not_serve_stale_cache() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyKey").unwrap();

        let t0 = 100_000;
        // Warm the cache
        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog_at(false, t0)).unwrap();
        assert_eq!(fixture.fetcher.calls(), 1);

        // Fetcher returns InvalidApiKey
        fixture.fetcher.set_next_result(Err(CatalogFetchError::InvalidApiKey(
            "Chave de API Gemini inválida (HTTP 400).".to_string(),
        )));

        let res_invalid = tauri::async_runtime::block_on(fixture.service.get_catalog_at(true, t0 + 300));
        assert!(res_invalid.is_err());
        assert_eq!(
            res_invalid.unwrap_err(),
            "Chave de API Gemini inválida (HTTP 400)."
        );

        // Fetcher returns Forbidden
        fixture.fetcher.set_next_result(Err(CatalogFetchError::Forbidden(
            "Chave de API sem permissão para listar modelos (HTTP 401/403).".to_string(),
        )));

        let res_forbidden = tauri::async_runtime::block_on(fixture.service.get_catalog_at(true, t0 + 400));
        assert!(res_forbidden.is_err());
        assert_eq!(
            res_forbidden.unwrap_err(),
            "Chave de API sem permissão para listar modelos (HTTP 401/403)."
        );
    }

    // 8. Inspect the raw text content of ai-model-catalog.json AND error strings to prove the raw API key NEVER appears in either!
    #[test]
    fn test_secret_is_never_written_to_json_cache_or_error_messages() {
        let fixture = TestFixture::new();
        let secret_key = "AIzaSyUltraSecretKey9876543210qwertyuiop";
        fixture.vault.set_secret(GEMINI_VAULT_KEY, secret_key).unwrap();

        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog(false)).unwrap();

        // Check file content
        assert!(fixture.cache_path.exists());
        let disk_content = std::fs::read_to_string(&fixture.cache_path).expect("read cache json");

        assert!(
            !disk_content.contains(secret_key),
            "CRITICAL: Secret API key was found written inside ai-model-catalog.json!"
        );
        assert!(
            disk_content.contains("keyFingerprint"),
            "Snapshot must contain keyFingerprint instead of the raw key"
        );

        // Test that simulated error strings scrubbing works
        fixture.fetcher.set_next_result(Err(CatalogFetchError::Network(
            super::super::gemini_client::sanitize_secret(
                &format!("Network failed for key {}", secret_key),
                secret_key,
            ),
        )));

        let err_res = tauri::async_runtime::block_on(fixture.service.get_catalog_at(true, 200_000)).unwrap();
        // Fallback occurred
        let warning = err_res.warning.expect("warning present");
        assert!(!warning.contains(secret_key));
        assert!(warning.contains("[REDACTED_API_KEY]"));
    }

    // 9. clear_cache deletes the JSON file cleanly.
    #[test]
    fn test_clear_cache_deletes_files_cleanly() {
        let fixture = TestFixture::new();
        fixture.vault.set_secret(GEMINI_VAULT_KEY, "AIzaSyTestKey").unwrap();

        let _ = tauri::async_runtime::block_on(fixture.service.get_catalog(false)).unwrap();
        assert!(fixture.cache_path.exists());

        // Also create a dummy .tmp file to test that both are removed
        let tmp_path = PathBuf::from(format!("{}.tmp", fixture.cache_path.to_string_lossy()));
        std::fs::write(&tmp_path, "temporary data").unwrap();
        assert!(tmp_path.exists());

        fixture.service.clear_cache().expect("clear_cache succeeds");
        assert!(!fixture.cache_path.exists());
        assert!(!tmp_path.exists());

        // Repeated clear does not error
        assert!(fixture.service.clear_cache().is_ok());
    }

    // 10. Atomic write directly overwrites existing file without pre-deletion window.
    #[test]
    fn test_write_cache_atomically_overwrites_existing_file() {
        let unique_id = uuid::Uuid::new_v4();
        let dir = std::env::temp_dir().join(format!("studyapp_test_atomic_{}", unique_id));
        let target = dir.join("ai-model-catalog.json");

        // Initial write
        write_cache_atomically(&target, "{\"version\": 1}").expect("initial atomic write");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "{\"version\": 1}");

        // Overwrite existing file atomically
        write_cache_atomically(&target, "{\"version\": 2}").expect("atomic overwrite");
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "{\"version\": 2}");

        let tmp = PathBuf::from(format!("{}.tmp", target.to_string_lossy()));
        assert!(!tmp.exists(), "temporary file must be cleanly cleaned up");

        let _ = std::fs::remove_dir_all(&dir);
    }
}

