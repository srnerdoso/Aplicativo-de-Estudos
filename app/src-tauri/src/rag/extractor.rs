use quick_xml::events::Event;
use quick_xml::Reader;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Cursor, Read};
use std::path::Path;
use zip::ZipArchive;

pub const MAX_UPLOAD_SIZE_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_DOCX_XML_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedDocument {
    pub format: String,
    pub extracted_text: String,
    pub content_sha256: String,
    pub file_size_bytes: usize,
}

fn compute_sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn detect_supported_format(file_name: &str) -> Result<String, String> {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "pdf" | "docx" | "md" | "txt" => Ok(ext),
        _ => Err(
            "Formato de arquivo não suportado. Envie arquivos .pdf, .docx, .md ou .txt."
                .to_string(),
        ),
    }
}

fn extract_docx_text(file_bytes: &[u8]) -> Result<String, String> {
    let cursor = Cursor::new(file_bytes);
    let mut archive = ZipArchive::new(cursor).map_err(|_| {
        "Arquivo DOCX inválido ou corrompido (falha ao ler pacote ZIP).".to_string()
    })?;

    let document_xml = archive.by_name("word/document.xml").map_err(|_| {
        "Arquivo DOCX inválido: word/document.xml não encontrado no pacote ZIP.".to_string()
    })?;

    let mut limited_reader = document_xml.take(MAX_DOCX_XML_BYTES + 1);
    let mut xml_bytes = Vec::new();
    limited_reader
        .read_to_end(&mut xml_bytes)
        .map_err(|e| format!("Falha ao ler conteúdo XML do DOCX: {}", e))?;

    if xml_bytes.len() as u64 > MAX_DOCX_XML_BYTES {
        return Err(
            "Arquivo DOCX excede o limite seguro de descompactação (10 MB de XML).".to_string(),
        );
    }

    let mut reader = Reader::from_reader(xml_bytes.as_slice());
    reader.config_mut().trim_text(false);

    let mut buf = Vec::new();
    let mut output = String::new();
    let mut in_text_node = false;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                if e.local_name().as_ref() == b"t" {
                    in_text_node = true;
                }
            }
            Ok(Event::End(ref e)) => match e.local_name().as_ref() {
                b"t" => in_text_node = false,
                b"p" => {
                    if !output.is_empty() && !output.ends_with('\n') {
                        output.push('\n');
                    }
                }
                _ => {}
            },
            Ok(Event::Empty(ref e)) => match e.local_name().as_ref() {
                b"br" => output.push('\n'),
                b"tab" => output.push('\t'),
                _ => {}
            },
            Ok(Event::Text(ref e)) => {
                if in_text_node {
                    let text = e
                        .unescape()
                        .map_err(|err| format!("Erro ao decodificar texto XML do DOCX: {}", err))?;
                    output.push_str(&text);
                }
            }
            Ok(Event::Eof) => break,
            Err(err) => {
                return Err(format!("Arquivo DOCX com XML corrompido: {}", err));
            }
            _ => {}
        }
        buf.clear();
    }

    Ok(output.trim().to_string())
}

fn extract_pdf_text(file_bytes: &[u8]) -> Result<String, String> {
    let raw = pdf_extract::extract_text_from_mem(file_bytes)
        .map_err(|err| format!("Falha ao extrair texto do arquivo PDF: {}", err))?;

    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        return Err(
            "O PDF não contém texto selecionável (PDFs escaneados/imagem sem OCR ainda não são suportados)."
                .to_string(),
        );
    }

    Ok(trimmed)
}

pub fn extract_document_text(
    file_name: &str,
    file_bytes: &[u8],
) -> Result<ExtractedDocument, String> {
    if file_bytes.is_empty() {
        return Err("O arquivo enviado está vazio.".to_string());
    }

    if file_bytes.len() > MAX_UPLOAD_SIZE_BYTES {
        return Err("O arquivo excede o limite máximo permitido de 25 MB.".to_string());
    }

    let format = detect_supported_format(file_name)?;
    let content_sha256 = compute_sha256_hex(file_bytes);

    let extracted_text = match format.as_str() {
        "md" | "txt" => String::from_utf8_lossy(file_bytes).into_owned(),
        "docx" => extract_docx_text(file_bytes)?,
        "pdf" => extract_pdf_text(file_bytes)?,
        _ => unreachable!(),
    };

    if extracted_text.trim().is_empty() {
        return Err("Nenhum texto legível foi encontrado no documento.".to_string());
    }

    Ok(ExtractedDocument {
        format,
        extracted_text,
        content_sha256,
        file_size_bytes: file_bytes.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn sha256_hex(bytes: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        format!("{:x}", hasher.finalize())
    }

    fn build_test_docx(document_xml: &str) -> Vec<u8> {
        let mut buffer = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buffer);
            let options = SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            zip.start_file("word/document.xml", options)
                .expect("start_file failed");
            zip.write_all(document_xml.as_bytes())
                .expect("write_all failed");
            zip.finish().expect("finish failed");
        }
        buffer.into_inner()
    }

    #[test]
    fn extracts_markdown_and_computes_exact_sha256() {
        let content = "# Direito Constitucional\n\nArtigo 5º da Constituição Federal.";
        let bytes = content.as_bytes();
        let doc = extract_document_text("resumo.md", bytes).expect("md extraction should succeed");

        assert_eq!(doc.format, "md");
        assert_eq!(doc.extracted_text, content);
        assert_eq!(doc.content_sha256, sha256_hex(bytes));
        assert_eq!(doc.file_size_bytes, bytes.len());
    }

    #[test]
    fn extracts_txt_utf8_with_case_insensitive_extension() {
        let content = "Anotações de Anatomia Humana\nSistema Nervoso Central";
        let bytes = content.as_bytes();
        let doc = extract_document_text("NOTAS.TXT", bytes).expect("txt extraction should succeed");

        assert_eq!(doc.format, "txt");
        assert_eq!(doc.extracted_text, content);
        assert_eq!(doc.content_sha256, sha256_hex(bytes));
        assert_eq!(doc.file_size_bytes, bytes.len());
    }

    #[test]
    fn extracts_docx_paragraphs_and_text_nodes() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Capítulo 1: </w:t></w:r><w:r><w:t>Introdução</w:t></w:r></w:p>
    <w:p><w:r><w:t>Segundo parágrafo com acentuação.</w:t></w:r></w:p>
  </w:body>
</w:document>"#;
        let bytes = build_test_docx(xml);
        let doc = extract_document_text("apostila.docx", &bytes)
            .expect("docx extraction should succeed");

        assert_eq!(doc.format, "docx");
        assert!(doc.extracted_text.contains("Capítulo 1: Introdução"));
        assert!(doc
            .extracted_text
            .contains("Segundo parágrafo com acentuação."));
        assert_eq!(doc.content_sha256, sha256_hex(&bytes));
        assert_eq!(doc.file_size_bytes, bytes.len());
    }

    #[test]
    fn rejects_empty_file() {
        let err = extract_document_text("vazio.md", &[]).expect_err("empty file must fail");
        assert!(err.to_lowercase().contains("vazio"));
    }

    #[test]
    fn rejects_unsupported_extension() {
        let err = extract_document_text("malware.exe", b"MZ...")
            .expect_err("unsupported extension must fail");
        assert!(err.to_lowercase().contains("suportad"));

        let err_png = extract_document_text("foto.png", b"\x89PNG")
            .expect_err("png extension must fail");
        assert!(err_png.to_lowercase().contains("suportad"));
    }

    #[test]
    fn rejects_file_exceeding_max_size() {
        let oversized = vec![b'a'; MAX_UPLOAD_SIZE_BYTES + 1];
        let err = extract_document_text("gigante.txt", &oversized)
            .expect_err("oversized file must fail");
        assert!(err.contains("25 MB"));
    }

    #[test]
    fn rejects_corrupted_docx_with_clear_error() {
        let err = extract_document_text("corrompido.docx", b"not a valid zip archive")
            .expect_err("corrupted docx must fail");
        assert!(
            err.to_lowercase().contains("docx") || err.to_lowercase().contains("zip"),
            "unexpected error: {}",
            err
        );
    }
}
