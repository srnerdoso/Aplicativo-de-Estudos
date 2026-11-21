pub mod extractor;

pub use extractor::{extract_document_text, ExtractedDocument};

#[tauri::command]
pub fn rag_extract_document_text(
    file_name: String,
    file_bytes: Vec<u8>,
) -> Result<ExtractedDocument, String> {
    extract_document_text(&file_name, &file_bytes)
}
