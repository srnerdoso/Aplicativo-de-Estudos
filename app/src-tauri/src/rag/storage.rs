use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredMaterialFile {
    pub file_path: String,
    pub content_sha256: String,
    pub file_size_bytes: usize,
    pub deduplicated: bool,
}

fn sanitize_extension(format: &str) -> Result<String, String> {
    let cleaned = format.trim().trim_start_matches('.').to_ascii_lowercase();
    match cleaned.as_str() {
        "pdf" | "docx" | "md" | "txt" | "epub" | "webpage" | "html" | "htm" => {
            if cleaned == "html" || cleaned == "htm" {
                Ok("webpage".to_string())
            } else {
                Ok(cleaned)
            }
        }
        _ => Err(format!("Formato inválido para persistência de material: '{}'", format)),
    }
}

fn compute_sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

/// Persists the original material bytes under `<materials_dir>/<sha256>.<format>`.
/// Deduplicates on disk by content SHA-256 (DM-01 / RN-08).
pub fn save_material_file(
    materials_dir: &Path,
    format: &str,
    bytes: &[u8],
) -> Result<StoredMaterialFile, String> {
    if bytes.is_empty() {
        return Err("Não é possível persistir arquivo de material vazio.".to_string());
    }

    let ext = sanitize_extension(format)?;
    let sha256 = compute_sha256_hex(bytes);

    fs::create_dir_all(materials_dir)
        .map_err(|e| format!("Falha ao criar diretório de materiais: {}", e))?;

    let target_path: PathBuf = materials_dir.join(format!("{}.{}", sha256, ext));
    let deduplicated = target_path.exists();

    if !deduplicated {
        let tmp_path = materials_dir.join(format!("{}.{}.tmp", sha256, uuid::Uuid::new_v4()));
        fs::write(&tmp_path, bytes)
            .map_err(|e| format!("Falha ao gravar arquivo temporário de material: {}", e))?;
        fs::rename(&tmp_path, &target_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Falha ao mover arquivo de material para destino final: {}", e)
        })?;
    }

    Ok(StoredMaterialFile {
        file_path: target_path.to_string_lossy().into_owned(),
        content_sha256: sha256,
        file_size_bytes: bytes.len(),
        deduplicated,
    })
}

/// Reads a previously persisted material file from disk.
pub fn read_material_file(file_path: &Path) -> Result<Vec<u8>, String> {
    if !file_path.exists() {
        return Err(format!(
            "Arquivo de material não encontrado em disco: {}",
            file_path.display()
        ));
    }
    fs::read(file_path).map_err(|e| format!("Falha ao ler arquivo de material: {}", e))
}

/// Deletes a persisted material file from disk if it exists.
pub fn delete_material_file(file_path: &Path) -> Result<bool, String> {
    if !file_path.exists() {
        return Ok(false);
    }
    fs::remove_file(file_path).map_err(|e| format!("Falha ao remover arquivo de material: {}", e))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_reads_deduplicates_and_deletes_material_file() {
        let root = std::env::temp_dir().join(format!("studyapp_rag_storage_{}", uuid::Uuid::new_v4()));
        let bytes = b"# Resumo de Direito Administrativo\nPrincipios da Administracao Publica.";

        let first = save_material_file(&root, "md", bytes).expect("first save should succeed");
        assert!(!first.deduplicated);
        assert_eq!(first.file_size_bytes, bytes.len());
        assert!(first.file_path.ends_with(".md"));

        let second = save_material_file(&root, "md", bytes).expect("second save should deduplicate");
        assert!(second.deduplicated);
        assert_eq!(second.file_path, first.file_path);
        assert_eq!(second.content_sha256, first.content_sha256);

        let read_back = read_material_file(Path::new(&first.file_path)).expect("read should succeed");
        assert_eq!(read_back, bytes);

        let deleted = delete_material_file(Path::new(&first.file_path)).expect("delete should succeed");
        assert!(deleted);
        assert!(!Path::new(&first.file_path).exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_empty_bytes_or_unsupported_format() {
        let root = std::env::temp_dir().join(format!("studyapp_rag_storage_err_{}", uuid::Uuid::new_v4()));
        assert!(save_material_file(&root, "md", &[]).is_err());
        assert!(save_material_file(&root, "exe", b"data").is_err());
    }
}
