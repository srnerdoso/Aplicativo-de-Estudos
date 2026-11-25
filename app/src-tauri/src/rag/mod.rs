pub mod embeddings;
pub mod extractor;
pub mod storage;

pub use embeddings::{embed_texts_local, EmbedBatchResponse, LocalEmbeddingProvider, LocalHashEmbeddingProvider};
pub use extractor::{extract_document_text, ExtractedDocument};
pub use storage::{delete_material_file, read_material_file, save_material_file, StoredMaterialFile};

use tauri::Manager;

pub fn decode_percent_encoded_header(raw: &str) -> Result<String, String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err(
                    "Cabeçalho x-file-name inválido: sequência percent-encoding incompleta."
                        .to_string(),
                );
            }
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            match (hi, lo) {
                (Some(h), Some(l)) => {
                    out.push(((h << 4) | l) as u8);
                    i += 3;
                }
                _ => {
                    return Err(
                        "Cabeçalho x-file-name inválido: sequência hexadecimal malformada."
                            .to_string(),
                    );
                }
            }
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }

    let decoded = String::from_utf8(out)
        .map_err(|_| "Cabeçalho x-file-name não contém UTF-8 válido.".to_string())?;

    if decoded.trim().is_empty() {
        return Err("Nome do arquivo ausente no cabeçalho x-file-name.".to_string());
    }

    Ok(decoded)
}

pub async fn extract_document_text_async(
    file_name: String,
    file_bytes: Vec<u8>,
) -> Result<ExtractedDocument, String> {
    tauri::async_runtime::spawn_blocking(move || extract_document_text(&file_name, &file_bytes))
        .await
        .map_err(|e| format!("Falha interna ao processar documento em segundo plano: {}", e))?
}

#[tauri::command]
pub async fn rag_extract_document_text(
    request: tauri::ipc::Request<'_>,
) -> Result<ExtractedDocument, String> {
    let raw_file_name = request
        .headers()
        .get("x-file-name")
        .ok_or_else(|| "Cabeçalho obrigatório x-file-name não informado.".to_string())?
        .to_str()
        .map_err(|_| "Cabeçalho x-file-name contém caracteres ASCII inválidos.".to_string())?;

    let file_name = decode_percent_encoded_header(raw_file_name)?;

    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            if bytes.is_empty() {
                return Err("Payload binário vazio para extração de documento.".to_string());
            }
            let owned_bytes = bytes.clone();
            extract_document_text_async(file_name, owned_bytes).await
        }
        tauri::ipc::InvokeBody::Json(_) => {
            Err("Payload binário esperado para extração de documento.".to_string())
        }
    }
}

#[tauri::command]
pub async fn rag_save_material_file(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<StoredMaterialFile, String> {
    let raw_format = request
        .headers()
        .get("x-file-format")
        .ok_or_else(|| "Cabeçalho obrigatório x-file-format não informado.".to_string())?
        .to_str()
        .map_err(|_| "Cabeçalho x-file-format inválido.".to_string())?
        .to_string();

    let materials_dir = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("studyapp"))
        .join("materials");

    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            let owned_bytes = bytes.clone();
            tauri::async_runtime::spawn_blocking(move || {
                save_material_file(&materials_dir, &raw_format, &owned_bytes)
            })
            .await
            .map_err(|e| format!("Falha interna ao salvar material em disco: {}", e))?
        }
        tauri::ipc::InvokeBody::Json(_) => {
            Err("Payload binário esperado para persistência de material.".to_string())
        }
    }
}

#[tauri::command]
pub async fn rag_read_material_file(file_path: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || read_material_file(std::path::Path::new(&file_path)))
        .await
        .map_err(|e| format!("Falha interna ao ler material do disco: {}", e))?
}

#[tauri::command]
pub async fn rag_embed_texts(texts: Vec<String>) -> Result<EmbedBatchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || embed_texts_local(&texts))
        .await
        .map_err(|e| format!("Falha interna ao gerar embeddings locais: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_percent_encoded_header_handles_unicode_and_spaces() {
        let decoded = decode_percent_encoded_header("Algoritmos%20%26%20L%C3%B3gica.pdf")
            .expect("should decode valid percent-encoded UTF-8 filename");
        assert_eq!(decoded, "Algoritmos & Lógica.pdf");
    }

    #[test]
    fn decode_percent_encoded_header_rejects_empty_or_invalid_utf8() {
        assert!(decode_percent_encoded_header("").is_err());
        assert!(decode_percent_encoded_header("   ").is_err());
        assert!(decode_percent_encoded_header("%FF%FE").is_err());
        assert!(decode_percent_encoded_header("file%2").is_err());
    }

    #[test]
    fn extract_document_from_raw_parts_runs_on_blocking_pool() {
        let doc = tauri::async_runtime::block_on(extract_document_text_async(
            "resumo.txt".to_string(),
            b"Conteudo de teste para RAG".to_vec(),
        ))
        .expect("should extract txt document asynchronously");
        assert!(doc.extracted_text.contains("Conteudo de teste para RAG"));

        let empty_err = tauri::async_runtime::block_on(extract_document_text_async(
            "vazio.txt".to_string(),
            Vec::new(),
        ));
        assert!(empty_err.is_err());
    }
}
