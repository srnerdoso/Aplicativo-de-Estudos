use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use tauri::Manager;
use uuid::Uuid;

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncFolderValidationResult {
    pub valid: bool,
    pub normalized_path: Option<String>,
    pub reason: Option<String>,
}

pub fn validate_local_folder_impl(path: &str) -> SyncFolderValidationResult {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return SyncFolderValidationResult {
            valid: false,
            normalized_path: None,
            reason: Some("Informe a pasta de destino para sincronização.".to_string()),
        };
    }

    let target = Path::new(trimmed);
    if !target.exists() {
        return SyncFolderValidationResult {
            valid: false,
            normalized_path: None,
            reason: Some("A pasta informada não existe.".to_string()),
        };
    }

    if !target.is_dir() {
        return SyncFolderValidationResult {
            valid: false,
            normalized_path: None,
            reason: Some("O caminho informado não é uma pasta válida.".to_string()),
        };
    }

    let probe_path = target.join(format!(".studyapp-write-probe-{}", Uuid::new_v4()));
    match OpenOptions::new().write(true).create_new(true).open(&probe_path) {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe_path);
            SyncFolderValidationResult {
                valid: true,
                normalized_path: Some(trimmed.to_string()),
                reason: None,
            }
        }
        Err(_) => SyncFolderValidationResult {
            valid: false,
            normalized_path: None,
            reason: Some(
                "Sem permissão de escrita na pasta informada. Escolha outra pasta.".to_string(),
            ),
        },
    }
}

#[tauri::command]
pub fn sync_validate_local_folder(path: String) -> SyncFolderValidationResult {
    validate_local_folder_impl(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn rejects_empty_and_whitespace_paths() {
        for input in ["", "   ", "\t\n"] {
            let result = validate_local_folder_impl(input);
            assert!(!result.valid, "expected invalid for {:?}", input);
            assert!(result.normalized_path.is_none());
            let reason = result.reason.expect("expected reason");
            assert!(
                reason.to_lowercase().contains("pasta") || reason.to_lowercase().contains("informe"),
                "unexpected reason: {}",
                reason
            );
        }
    }

    #[test]
    fn rejects_non_existent_directory() {
        let missing = std::env::temp_dir().join(format!("studyapp_sync_missing_{}", Uuid::new_v4()));
        let result = validate_local_folder_impl(missing.to_str().unwrap());
        assert!(!result.valid);
        assert!(result.normalized_path.is_none());
        let reason = result.reason.expect("expected reason");
        assert!(
            reason.to_lowercase().contains("não existe"),
            "unexpected reason: {}",
            reason
        );
    }

    #[test]
    fn rejects_regular_file_instead_of_directory() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_file_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("failed to create temp dir");
        let file_path = dir.join("not-a-dir.txt");
        fs::write(&file_path, b"hello").expect("failed to write temp file");

        let result = validate_local_folder_impl(file_path.to_str().unwrap());
        assert!(!result.valid);
        assert!(result.normalized_path.is_none());
        let reason = result.reason.expect("expected reason");
        assert!(
            reason.to_lowercase().contains("pasta") || reason.to_lowercase().contains("diretório"),
            "unexpected reason: {}",
            reason
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn accepts_writable_directory_and_cleans_up_probe_file() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_valid_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("failed to create temp dir");

        let padded = format!("  {}  ", dir.to_str().unwrap());
        let result = validate_local_folder_impl(&padded);
        assert!(result.valid, "expected valid, got {:?}", result);
        assert_eq!(
            result.normalized_path.as_deref(),
            Some(dir.to_str().unwrap())
        );
        assert!(result.reason.is_none());

        let remaining_probes: Vec<_> = fs::read_dir(&dir)
            .expect("failed to read dir")
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".studyapp-write-probe-")
            })
            .collect();
        assert!(
            remaining_probes.is_empty(),
            "probe files were not cleaned up: {:?}",
            remaining_probes
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn push_and_pull_round_trip_writes_manifest_and_content_addressed_blobs_atomically() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_rw_{}", Uuid::new_v4()));
        let materials_dir = dir.join("_local_materials");
        fs::create_dir_all(&materials_dir).unwrap();
        let mat_file = crate::rag::storage::save_material_file(&materials_dir, "md", b"# Guia Sync").unwrap();

        let push_res = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-A".to_string(),
                expected_etag: None,
                items: vec![LocalFolderSyncItemPayload {
                    entity_type: "study_materials".to_string(),
                    entity_id: "mat-1".to_string(),
                    sync_revision: "01700000001000-0000-dev-A".to_string(),
                    sync_base_revision: None,
                    sync_content_hash: "a".repeat(64),
                    payload_json: format!(
                        r#"{{"id":"mat-1","file_path":"{}","content_sha256":"{}","format":"md"}}"#,
                        mat_file.file_path.replace('\\', "\\\\"),
                        mat_file.content_sha256
                    ),
                    material_file_path: Some(mat_file.file_path.clone()),
                    material_content_sha256: Some(mat_file.content_sha256.clone()),
                    material_format: Some("md".to_string()),
                }],
                tombstones: vec![],
            },
            None,
        )
        .expect("push should succeed");

        assert!(dir.join("sync-manifest.json").exists());
        assert!(dir.join("blobs").join("a".repeat(64)).exists());
        assert!(dir.join("blobs").join(format!("{}.bin", mat_file.content_sha256)).exists());

        let hydrate_dir = std::env::temp_dir().join(format!("studyapp_sync_hydrate_{}", Uuid::new_v4()));
        let pulled = pull_local_folder_impl(dir.to_str().unwrap(), Some(&hydrate_dir))
            .expect("pull should succeed");
        assert!(pulled.exists);
        assert_eq!(pulled.etag.as_deref(), Some(push_res.etag.as_str()));
        assert_eq!(pulled.items.len(), 1);
        assert!(pulled.items[0].material_file_path.as_ref().map(|p| Path::new(p).exists()).unwrap_or(false));

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&hydrate_dir);
    }

    #[test]
    fn push_rejects_stale_expected_etag_with_manifest_etag_conflict() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_etag_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let res1 = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-A".to_string(),
                expected_etag: None,
                items: vec![],
                tombstones: vec![],
            },
            None,
        )
        .expect("initial push should succeed");

        let conflict = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-B".to_string(),
                expected_etag: Some("stale-etag".to_string()),
                items: vec![],
                tombstones: vec![],
            },
            None,
        );
        assert!(conflict.is_err());
        assert!(conflict.unwrap_err().contains("MANIFEST_ETAG_CONFLICT"));
        assert_ne!(res1.etag, "stale-etag");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validate_blob_hash_rejects_path_traversal() {
        assert!(validate_blob_hash("../etc/passwd").is_err());
        assert!(validate_blob_hash("a/b").is_err());
        assert!(validate_blob_hash("a\\b").is_err());
        assert!(validate_blob_hash("").is_err());
        assert!(validate_blob_hash(&"a".repeat(64)).is_ok());
    }

    #[test]
    fn gc_orphan_blobs_removes_unreferenced_blobs_only() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_gc_{}", Uuid::new_v4()));
        let blobs_dir = dir.join("blobs");
        fs::create_dir_all(&blobs_dir).unwrap();

        let active_hash = "b".repeat(64);
        let orphan_hash = "c".repeat(64);
        fs::write(blobs_dir.join(&active_hash), b"{}").unwrap();
        fs::write(blobs_dir.join(&orphan_hash), b"{}").unwrap();

        let manifest = SyncManifestEnvelope {
            schema_version: 1,
            etag: "etag-1".to_string(),
            updated_at: "2026-12-09T10:00:00Z".to_string(),
            updated_by_device_id: "dev-A".to_string(),
            encryption: SyncManifestEncryptionMetadata {
                algorithm: "none".to_string(),
                key_id: None,
                nonce_base64: None,
            },
            items: vec![SyncManifestItemEntry {
                entity_type: "disciplines".to_string(),
                entity_id: "d-1".to_string(),
                sync_revision: "hlc-1".to_string(),
                sync_base_revision: None,
                sync_content_hash: active_hash.clone(),
                updated_at: "2026-12-09T10:00:00Z".to_string(),
                material_content_sha256: None,
                material_format: None,
            }],
            tombstones: vec![],
        };
        fs::write(dir.join("sync-manifest.json"), serde_json::to_string(&manifest).unwrap()).unwrap();

        let gc = gc_orphan_blobs_impl(dir.to_str().unwrap()).expect("gc should succeed");
        assert_eq!(gc.removed_count, 1);
        assert_eq!(gc.retained_count, 1);
        assert!(blobs_dir.join(&active_hash).exists());
        assert!(!blobs_dir.join(&orphan_hash).exists());

        let _ = fs::remove_dir_all(&dir);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncManifestEncryptionMetadata {
    pub algorithm: String,
    pub key_id: Option<String>,
    pub nonce_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncManifestItemEntry {
    pub entity_type: String,
    pub entity_id: String,
    pub sync_revision: String,
    pub sync_base_revision: Option<String>,
    pub sync_content_hash: String,
    pub updated_at: String,
    pub material_content_sha256: Option<String>,
    pub material_format: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncManifestTombstoneEntry {
    pub entity_type: String,
    pub entity_id: String,
    pub last_revision: String,
    pub deleted_at: String,
    pub deleted_by_device_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncManifestEnvelope {
    pub schema_version: u32,
    pub etag: String,
    pub updated_at: String,
    pub updated_by_device_id: String,
    pub encryption: SyncManifestEncryptionMetadata,
    pub items: Vec<SyncManifestItemEntry>,
    pub tombstones: Vec<SyncManifestTombstoneEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderSyncItemPayload {
    pub entity_type: String,
    pub entity_id: String,
    pub sync_revision: String,
    pub sync_base_revision: Option<String>,
    pub sync_content_hash: String,
    pub payload_json: String,
    pub material_file_path: Option<String>,
    pub material_content_sha256: Option<String>,
    pub material_format: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderPullResponse {
    pub exists: bool,
    pub etag: Option<String>,
    pub device_id: Option<String>,
    pub items: Vec<LocalFolderSyncItemPayload>,
    pub tombstones: Vec<SyncManifestTombstoneEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderPushRequest {
    pub folder_path: String,
    pub device_id: String,
    pub expected_etag: Option<String>,
    pub items: Vec<LocalFolderSyncItemPayload>,
    pub tombstones: Vec<SyncManifestTombstoneEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalFolderPushResponse {
    pub etag: String,
    pub blobs_written: usize,
    pub items_count: usize,
    pub tombstones_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BlobGcResult {
    pub removed_count: usize,
    pub retained_count: usize,
}

pub fn validate_blob_hash(hash: &str) -> Result<(), String> {
    if hash.is_empty()
        || hash == "."
        || hash == ".."
        || hash.contains("..")
        || !hash
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
    {
        return Err(format!("Invalid blob hash '{}': path traversal or invalid characters", hash));
    }
    Ok(())
}

fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {}", e))?;
    }
    let tmp = target.with_extension(format!("tmp-{}", Uuid::new_v4()));
    fs::write(&tmp, bytes).map_err(|e| format!("Failed to write temp file: {}", e))?;
    fs::rename(&tmp, target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to rename temp file: {}", e)
    })
}

pub fn pull_local_folder_impl(
    folder_path: &str,
    hydrate_materials_dir: Option<&Path>,
) -> Result<LocalFolderPullResponse, String> {
    let root = Path::new(folder_path.trim());
    let manifest_path = root.join("sync-manifest.json");
    if !manifest_path.exists() {
        return Ok(LocalFolderPullResponse {
            exists: false,
            etag: None,
            device_id: None,
            items: vec![],
            tombstones: vec![],
        });
    }

    let raw_manifest = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed to read sync-manifest.json: {}", e))?;
    let manifest: SyncManifestEnvelope = serde_json::from_str(&raw_manifest)
        .map_err(|e| format!("Failed to parse sync-manifest.json: {}", e))?;

    let blobs_dir = root.join("blobs");
    let mut items = Vec::with_capacity(manifest.items.len());

    for entry in manifest.items {
        validate_blob_hash(&entry.sync_content_hash)?;
        let blob_path = blobs_dir.join(&entry.sync_content_hash);
        let mut payload_json = fs::read_to_string(&blob_path)
            .map_err(|e| format!("Missing blob {}: {}", entry.sync_content_hash, e))?;

        let mut hydrated_path: Option<String> = None;
        if entry.entity_type == "study_materials" {
            if let (Some(mat_sha), Some(hydrate_dir)) =
                (entry.material_content_sha256.as_deref(), hydrate_materials_dir)
            {
                validate_blob_hash(mat_sha)?;
                let bin_blob = blobs_dir.join(format!("{}.bin", mat_sha));
                if bin_blob.exists() {
                    let bytes = fs::read(&bin_blob)
                        .map_err(|e| format!("Failed to read material blob: {}", e))?;
                    let ext = entry.material_format.as_deref().unwrap_or("bin");
                    let saved = crate::rag::storage::save_material_file(hydrate_dir, ext, &bytes)?;
                    hydrated_path = Some(saved.file_path.clone());
                    if let Ok(mut json_val) = serde_json::from_str::<serde_json::Value>(&payload_json) {
                        if let Some(obj) = json_val.as_object_mut() {
                            obj.insert("file_path".to_string(), serde_json::Value::String(saved.file_path));
                            payload_json = serde_json::to_string(&json_val).unwrap_or(payload_json);
                        }
                    }
                }
            }
        }

        items.push(LocalFolderSyncItemPayload {
            entity_type: entry.entity_type,
            entity_id: entry.entity_id,
            sync_revision: entry.sync_revision,
            sync_base_revision: entry.sync_base_revision,
            sync_content_hash: entry.sync_content_hash,
            payload_json,
            material_file_path: hydrated_path,
            material_content_sha256: entry.material_content_sha256,
            material_format: entry.material_format,
        });
    }

    Ok(LocalFolderPullResponse {
        exists: true,
        etag: Some(manifest.etag),
        device_id: Some(manifest.updated_by_device_id),
        items,
        tombstones: manifest.tombstones,
    })
}

pub fn push_local_folder_impl(
    req: &LocalFolderPushRequest,
    _materials_dir: Option<&Path>,
) -> Result<LocalFolderPushResponse, String> {
    let root = Path::new(req.folder_path.trim());
    fs::create_dir_all(root).map_err(|e| format!("Failed to create sync folder: {}", e))?;
    let manifest_path = root.join("sync-manifest.json");

    if manifest_path.exists() {
        let raw_existing = fs::read_to_string(&manifest_path)
            .map_err(|e| format!("Failed to read existing manifest: {}", e))?;
        let existing: SyncManifestEnvelope = serde_json::from_str(&raw_existing)
            .map_err(|e| format!("Failed to parse existing manifest: {}", e))?;
        if req.expected_etag.as_deref() != Some(existing.etag.as_str()) {
            return Err(format!(
                "MANIFEST_ETAG_CONFLICT: expected {:?}, found {}",
                req.expected_etag, existing.etag
            ));
        }
    } else if req.expected_etag.is_some() {
        return Err("MANIFEST_ETAG_CONFLICT: manifest does not exist".to_string());
    }

    let blobs_dir = root.join("blobs");
    fs::create_dir_all(&blobs_dir).map_err(|e| format!("Failed to create blobs dir: {}", e))?;

    let mut blobs_written = 0usize;
    let mut manifest_items = Vec::with_capacity(req.items.len());

    for item in &req.items {
        validate_blob_hash(&item.sync_content_hash)?;
        let blob_path = blobs_dir.join(&item.sync_content_hash);
        if !blob_path.exists() {
            atomic_write_bytes(&blob_path, item.payload_json.as_bytes())?;
            blobs_written += 1;
        }

        if item.entity_type == "study_materials" {
            if let (Some(mat_path), Some(mat_sha)) = (
                item.material_file_path.as_deref(),
                item.material_content_sha256.as_deref(),
            ) {
                validate_blob_hash(mat_sha)?;
                let bin_blob = blobs_dir.join(format!("{}.bin", mat_sha));
                if !bin_blob.exists() && Path::new(mat_path).exists() {
                    let bytes = fs::read(mat_path)
                        .map_err(|e| format!("Failed to read material file: {}", e))?;
                    atomic_write_bytes(&bin_blob, &bytes)?;
                    blobs_written += 1;
                }
            }
        }

        manifest_items.push(SyncManifestItemEntry {
            entity_type: item.entity_type.clone(),
            entity_id: item.entity_id.clone(),
            sync_revision: item.sync_revision.clone(),
            sync_base_revision: item.sync_base_revision.clone(),
            sync_content_hash: item.sync_content_hash.clone(),
            updated_at: String::new(),
            material_content_sha256: item.material_content_sha256.clone(),
            material_format: item.material_format.clone(),
        });
    }

    let mut hasher = Sha256::new();
    hasher.update(Uuid::new_v4().as_bytes());
    let new_etag = format!("{:x}", hasher.finalize());

    let envelope = SyncManifestEnvelope {
        schema_version: 1,
        etag: new_etag.clone(),
        updated_at: String::new(),
        updated_by_device_id: req.device_id.clone(),
        encryption: SyncManifestEncryptionMetadata {
            algorithm: "none".to_string(),
            key_id: None,
            nonce_base64: None,
        },
        items: manifest_items,
        tombstones: req.tombstones.clone(),
    };

    let manifest_bytes = serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Failed to serialize manifest: {}", e))?;
    atomic_write_bytes(&manifest_path, &manifest_bytes)?;

    Ok(LocalFolderPushResponse {
        etag: new_etag,
        blobs_written,
        items_count: req.items.len(),
        tombstones_count: req.tombstones.len(),
    })
}

pub fn gc_orphan_blobs_impl(folder_path: &str) -> Result<BlobGcResult, String> {
    let root = Path::new(folder_path.trim());
    let manifest_path = root.join("sync-manifest.json");
    let blobs_dir = root.join("blobs");

    if !manifest_path.exists() || !blobs_dir.exists() {
        return Ok(BlobGcResult {
            removed_count: 0,
            retained_count: 0,
        });
    }

    let raw_manifest = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed to read sync-manifest.json: {}", e))?;
    let manifest: SyncManifestEnvelope = serde_json::from_str(&raw_manifest)
        .map_err(|e| format!("Failed to parse sync-manifest.json: {}", e))?;

    let mut referenced = HashSet::new();
    for item in &manifest.items {
        referenced.insert(item.sync_content_hash.clone());
        if let Some(sha) = &item.material_content_sha256 {
            referenced.insert(format!("{}.bin", sha));
        }
    }

    let mut removed_count = 0usize;
    let mut retained_count = 0usize;
    for entry in fs::read_dir(&blobs_dir).map_err(|e| format!("Failed to read blobs dir: {}", e))? {
        let entry = entry.map_err(|e| format!("Failed to read blob entry: {}", e))?;
        let path = entry.path();
        if path.is_file() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(".tmp-") || name.starts_with(".studyapp-write-probe-") {
                continue;
            }
            if referenced.contains(&name) {
                retained_count += 1;
            } else {
                fs::remove_file(&path).map_err(|e| format!("Failed to remove orphan blob: {}", e))?;
                removed_count += 1;
            }
        }
    }

    Ok(BlobGcResult {
        removed_count,
        retained_count,
    })
}

#[tauri::command]
pub fn sync_local_folder_pull(
    app: tauri::AppHandle,
    folder_path: String,
) -> Result<LocalFolderPullResponse, String> {
    let materials_dir: Option<PathBuf> = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("materials"));
    pull_local_folder_impl(&folder_path, materials_dir.as_deref())
}

#[tauri::command]
pub fn sync_local_folder_push(
    app: tauri::AppHandle,
    request: LocalFolderPushRequest,
) -> Result<LocalFolderPushResponse, String> {
    let materials_dir: Option<PathBuf> = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("materials"));
    push_local_folder_impl(&request, materials_dir.as_deref())
}

#[tauri::command]
pub fn sync_local_folder_gc_blobs(folder_path: String) -> Result<BlobGcResult, String> {
    gc_orphan_blobs_impl(&folder_path)
}

#[tauri::command]
pub fn sync_delete_material_file(app: tauri::AppHandle, file_path: String) -> Result<bool, String> {
    let materials_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {}", e))?
        .join("materials");
    let canonical_dir = fs::canonicalize(&materials_dir)
        .map_err(|e| format!("Failed to canonicalize materials dir: {}", e))?;
    let target = Path::new(&file_path);
    if !target.exists() {
        return Ok(false);
    }
    let canonical_target = fs::canonicalize(target)
        .map_err(|e| format!("Failed to canonicalize target file: {}", e))?;
    if !canonical_target.starts_with(&canonical_dir) {
        return Err("SECURITY_VIOLATION: file_path is outside materials directory".to_string());
    }
    crate::rag::storage::delete_material_file(&canonical_target)
}
