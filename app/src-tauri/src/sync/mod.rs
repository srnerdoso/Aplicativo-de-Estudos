use std::fs::OpenOptions;
use std::path::Path;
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
}
