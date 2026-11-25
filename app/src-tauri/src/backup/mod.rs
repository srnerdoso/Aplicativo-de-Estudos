use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::Manager;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MANIFEST_ENTRY: &str = "manifest.json";
const STATE_ENTRY: &str = "state.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifestDto {
    pub id: String,
    pub kind: String,
    pub archive_path: String,
    pub sha256_checksum: String,
    pub schema_version: u32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupCreateRequest {
    pub id: String,
    pub kind: String,
    pub label: Option<String>,
    pub schema_version: u32,
    pub created_at: String,
    pub serialized_state: String,
    pub sha256_checksum: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReadResultDto {
    pub snapshot: BackupManifestDto,
    pub serialized_state: String,
    pub computed_sha256: String,
}

pub fn compute_sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn sanitize_segment(input: &str) -> String {
    input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

pub fn resolve_backups_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("backups")
}

pub fn write_backup_zip_to_dir(
    backups_dir: &Path,
    request: &BackupCreateRequest,
) -> Result<BackupManifestDto, String> {
    if request.id.trim().is_empty() {
        return Err("Backup id cannot be empty".to_string());
    }

    let computed_sha256 = compute_sha256_hex(request.serialized_state.as_bytes());
    if !request.sha256_checksum.is_empty() && request.sha256_checksum != computed_sha256 {
        return Err(format!(
            "SHA-256 mismatch while writing backup archive: expected {}, got {}",
            request.sha256_checksum, computed_sha256
        ));
    }

    fs::create_dir_all(backups_dir)
        .map_err(|e| format!("Failed to create backups directory: {}", e))?;

    let safe_id = sanitize_segment(request.id.trim());
    let safe_label = request
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("-{}", sanitize_segment(s)))
        .unwrap_or_default();

    let file_name = format!("{}{}.zip", safe_id, safe_label);
    let final_path = backups_dir.join(&file_name);
    let temp_path = backups_dir.join(format!("{}.tmp", file_name));

    let manifest = BackupManifestDto {
        id: request.id.clone(),
        kind: request.kind.clone(),
        archive_path: final_path.to_string_lossy().to_string(),
        sha256_checksum: computed_sha256,
        schema_version: request.schema_version,
        created_at: request.created_at.clone(),
    };

    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize backup manifest: {}", e))?;

    {
        let file = File::create(&temp_path)
            .map_err(|e| format!("Failed to create temporary backup archive: {}", e))?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .unix_permissions(0o644);

        zip.start_file(MANIFEST_ENTRY, options)
            .map_err(|e| format!("Failed to write manifest entry: {}", e))?;
        zip.write_all(manifest_json.as_bytes())
            .map_err(|e| format!("Failed to write manifest bytes: {}", e))?;

        zip.start_file(STATE_ENTRY, options)
            .map_err(|e| format!("Failed to write state entry: {}", e))?;
        zip.write_all(request.serialized_state.as_bytes())
            .map_err(|e| format!("Failed to write state bytes: {}", e))?;

        zip.finish()
            .map_err(|e| format!("Failed to finalize zip archive: {}", e))?;
    }

    fs::rename(&temp_path, &final_path)
        .map_err(|e| format!("Failed to atomically commit backup archive: {}", e))?;

    Ok(manifest)
}

pub fn list_backup_zips_in_dir(backups_dir: &Path) -> Result<Vec<BackupManifestDto>, String> {
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(backups_dir)
        .map_err(|e| format!("Failed to read backups directory: {}", e))?;

    let mut manifests = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("zip") {
            continue;
        }
        if let Ok(mut manifest) = read_manifest_from_zip(&path) {
            manifest.archive_path = path.to_string_lossy().to_string();
            manifests.push(manifest);
        }
    }

    manifests.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(manifests)
}

fn read_manifest_from_zip(path: &Path) -> Result<BackupManifestDto, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open zip: {}", e))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Invalid zip archive: {}", e))?;
    let mut manifest_file = archive
        .by_name(MANIFEST_ENTRY)
        .map_err(|e| format!("Missing manifest.json in archive: {}", e))?;
    let mut manifest_str = String::new();
    manifest_file
        .read_to_string(&mut manifest_str)
        .map_err(|e| format!("Failed to read manifest.json: {}", e))?;
    serde_json::from_str::<BackupManifestDto>(&manifest_str)
        .map_err(|e| format!("Failed to parse manifest.json: {}", e))
}

pub fn read_backup_zip_by_id(
    backups_dir: &Path,
    backup_id: &str,
) -> Result<Option<BackupReadResultDto>, String> {
    if !backups_dir.exists() {
        return Ok(None);
    }

    let entries = fs::read_dir(backups_dir)
        .map_err(|e| format!("Failed to read backups directory: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("zip") {
            continue;
        }
        if let Ok(mut manifest) = read_manifest_from_zip(&path) {
            if manifest.id == backup_id {
                manifest.archive_path = path.to_string_lossy().to_string();
                let file = File::open(&path)
                    .map_err(|e| format!("Failed to reopen backup zip: {}", e))?;
                let mut archive = ZipArchive::new(file)
                    .map_err(|e| format!("Invalid backup zip archive: {}", e))?;
                let mut state_file = archive
                    .by_name(STATE_ENTRY)
                    .map_err(|e| format!("Missing state.json in backup archive: {}", e))?;
                let mut serialized_state = String::new();
                state_file
                    .read_to_string(&mut serialized_state)
                    .map_err(|e| format!("Failed to read state.json: {}", e))?;

                let computed_sha256 = compute_sha256_hex(serialized_state.as_bytes());
                return Ok(Some(BackupReadResultDto {
                    snapshot: manifest,
                    serialized_state,
                    computed_sha256,
                }));
            }
        }
    }

    Ok(None)
}

pub fn delete_backup_zip_by_id(backups_dir: &Path, backup_id: &str) -> Result<bool, String> {
    if !backups_dir.exists() {
        return Ok(false);
    }

    let entries = fs::read_dir(backups_dir)
        .map_err(|e| format!("Failed to read backups directory: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("zip") {
            continue;
        }
        if let Ok(manifest) = read_manifest_from_zip(&path) {
            if manifest.id == backup_id {
                fs::remove_file(&path)
                    .map_err(|e| format!("Failed to delete backup archive: {}", e))?;
                return Ok(true);
            }
        }
    }

    Ok(false)
}

fn app_backups_dir(app: &tauri::AppHandle) -> PathBuf {
    let data_dir = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("studyapp"));
    resolve_backups_dir(&data_dir)
}

#[tauri::command]
pub fn backup_create_archive(
    app: tauri::AppHandle,
    request: BackupCreateRequest,
) -> Result<BackupManifestDto, String> {
    let dir = app_backups_dir(&app);
    write_backup_zip_to_dir(&dir, &request)
}

#[tauri::command]
pub fn backup_list_archives(app: tauri::AppHandle) -> Result<Vec<BackupManifestDto>, String> {
    let dir = app_backups_dir(&app);
    list_backup_zips_in_dir(&dir)
}

#[tauri::command]
pub fn backup_read_archive(
    app: tauri::AppHandle,
    backup_id: String,
) -> Result<Option<BackupReadResultDto>, String> {
    let dir = app_backups_dir(&app);
    read_backup_zip_by_id(&dir, &backup_id)
}

#[tauri::command]
pub fn backup_delete_archive(app: tauri::AppHandle, backup_id: String) -> Result<bool, String> {
    let dir = app_backups_dir(&app);
    delete_backup_zip_by_id(&dir, &backup_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn writes_lists_reads_and_deletes_physical_zip_backup_surviving_restart() {
        let root = std::env::temp_dir().join(format!("studyapp_backup_test_{}", Uuid::new_v4()));
        let backups_dir = resolve_backups_dir(&root);
        let state = r#"{"disciplines":[{"id":"d1","name":"Matemática"}]}"#.to_string();
        let sha = compute_sha256_hex(state.as_bytes());

        let req = BackupCreateRequest {
            id: "bkp-manual-1".to_string(),
            kind: "manual".to_string(),
            label: Some("antes-prova".to_string()),
            schema_version: 1,
            created_at: "2026-11-25T12:00:00Z".to_string(),
            serialized_state: state.clone(),
            sha256_checksum: sha.clone(),
        };

        let manifest = write_backup_zip_to_dir(&backups_dir, &req).expect("write zip failed");
        assert_eq!(manifest.id, "bkp-manual-1");
        assert_eq!(manifest.sha256_checksum, sha);
        assert!(Path::new(&manifest.archive_path).exists());

        // Simulate restart: list archives from disk
        let listed = list_backup_zips_in_dir(&backups_dir).expect("list failed");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "bkp-manual-1");

        // Read back state and verify SHA-256
        let read = read_backup_zip_by_id(&backups_dir, "bkp-manual-1")
            .expect("read failed")
            .expect("backup not found");
        assert_eq!(read.serialized_state, state);
        assert_eq!(read.computed_sha256, sha);

        // Delete archive
        let deleted = delete_backup_zip_by_id(&backups_dir, "bkp-manual-1").expect("delete failed");
        assert!(deleted);
        assert!(list_backup_zips_in_dir(&backups_dir).unwrap().is_empty());

        let _ = fs::remove_dir_all(&root);
    }
}
