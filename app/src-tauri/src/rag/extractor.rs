use quick_xml::events::Event;
use quick_xml::Reader;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Cursor, Read};
use std::path::Path;
use zip::ZipArchive;

pub const MAX_UPLOAD_SIZE_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_DOCX_XML_BYTES: u64 = 10 * 1024 * 1024;
pub const MAX_EPUB_TOTAL_BYTES: u64 = 20 * 1024 * 1024;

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
        "pdf" | "docx" | "md" | "txt" | "epub" | "webpage" => Ok(ext),
        "html" | "htm" => Ok("webpage".to_string()),
        _ => Err(
            "Formato de arquivo não suportado. Envie arquivos .pdf, .docx, .epub, .html, .md ou .txt."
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
                        .xml_content(Default::default())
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

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn strip_ignored_html_blocks(html: &str) -> String {
    let mut result = html.to_string();
    for tag in ["script", "style", "noscript", "head"] {
        let open_pat = format!("<{}", tag);
        let close_pat = format!("</{}>", tag);
        loop {
            let lower = result.to_ascii_lowercase();
            let Some(start) = lower.find(&open_pat) else {
                break;
            };
            if let Some(rel_end) = lower[start..].find(&close_pat) {
                let end = start + rel_end + close_pat.len();
                result.replace_range(start..end, "\n");
            } else {
                result.truncate(start);
                break;
            }
        }
    }
    result
}

pub fn extract_html_to_text(html: &str) -> String {
    let cleaned = strip_ignored_html_blocks(html);
    let mut out = String::with_capacity(cleaned.len());
    let mut chars = cleaned.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '<' {
            let mut tag = String::new();
            for tc in chars.by_ref() {
                if tc == '>' {
                    break;
                }
                tag.push(tc);
            }
            let tag_trim = tag.trim();
            let tag_lower = tag_trim.to_ascii_lowercase();
            let tag_name = tag_lower
                .trim_start_matches('/')
                .split_whitespace()
                .next()
                .unwrap_or("")
                .trim_end_matches('/');
            let is_closing = tag_lower.starts_with('/');

            if !is_closing {
                match tag_name {
                    "h1" => out.push_str("\n\n# "),
                    "h2" => out.push_str("\n\n## "),
                    "h3" => out.push_str("\n\n### "),
                    "h4" => out.push_str("\n\n#### "),
                    "h5" => out.push_str("\n\n##### "),
                    "h6" => out.push_str("\n\n###### "),
                    "br" => out.push('\n'),
                    "p" | "div" | "li" | "section" | "article" | "blockquote" | "tr" => {
                        out.push_str("\n\n");
                    }
                    _ => {}
                }
            } else {
                match tag_name {
                    "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "div" | "li" | "section"
                    | "article" | "blockquote" | "tr" => {
                        out.push_str("\n\n");
                    }
                    _ => {}
                }
            }
        } else {
            out.push(ch);
        }
    }

    let decoded = decode_html_entities(&out);
    let lines: Vec<String> = decoded
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();

    let mut normalized = String::new();
    let mut prev_empty = true;
    for line in lines {
        if line.is_empty() {
            if !prev_empty {
                normalized.push_str("\n\n");
                prev_empty = true;
            }
        } else {
            if !normalized.is_empty() && !prev_empty {
                normalized.push('\n');
            }
            normalized.push_str(&line);
            prev_empty = false;
        }
    }

    normalized.trim().to_string()
}

fn extract_webpage_text(file_bytes: &[u8]) -> Result<String, String> {
    let html = String::from_utf8_lossy(file_bytes);
    let text = extract_html_to_text(&html);
    if text.trim().is_empty() {
        return Err("Nenhum texto legível foi encontrado na página web.".to_string());
    }
    Ok(text)
}

fn extract_epub_text(file_bytes: &[u8]) -> Result<String, String> {
    let cursor = Cursor::new(file_bytes);
    let mut archive = ZipArchive::new(cursor).map_err(|_| {
        "Arquivo EPUB inválido ou corrompido (falha ao ler pacote ZIP).".to_string()
    })?;

    // Collect HTML/XHTML chapter entries in sorted order
    let mut chapter_names: Vec<String> = Vec::new();
    for i in 0..archive.len() {
        if let Ok(file) = archive.by_index(i) {
            if let Ok(name_cow) = file.name() {
                let name = name_cow.into_owned();
                let lower = name.to_ascii_lowercase();
                if (lower.ends_with(".xhtml") || lower.ends_with(".html") || lower.ends_with(".htm"))
                    && !lower.contains("nav.")
                    && !lower.contains("toc.")
                {
                    chapter_names.push(name);
                }
            }
        }
    }
    chapter_names.sort();

    if chapter_names.is_empty() {
        return Err(
            "Arquivo EPUB inválido: nenhum capítulo XHTML/HTML encontrado no pacote.".to_string(),
        );
    }

    let mut total_read: u64 = 0;
    let mut sections: Vec<String> = Vec::new();

    for name in chapter_names {
        let entry = archive
            .by_name(&name)
            .map_err(|e| format!("Falha ao abrir capítulo '{}' no EPUB: {}", name, e))?;
        let remaining = MAX_EPUB_TOTAL_BYTES.saturating_sub(total_read);
        if remaining == 0 {
            return Err("Arquivo EPUB excede o limite seguro de descompactação (20 MB).".to_string());
        }
        let mut limited = entry.take(remaining + 1);
        let mut buf = Vec::new();
        limited
            .read_to_end(&mut buf)
            .map_err(|e| format!("Falha ao ler capítulo '{}' do EPUB: {}", name, e))?;
        total_read += buf.len() as u64;
        if total_read > MAX_EPUB_TOTAL_BYTES {
            return Err("Arquivo EPUB excede o limite seguro de descompactação (20 MB).".to_string());
        }

        let html = String::from_utf8_lossy(&buf);
        let text = extract_html_to_text(&html);
        if !text.is_empty() {
            sections.push(text);
        }
    }

    let joined = sections.join("\n\n");
    if joined.trim().is_empty() {
        return Err("Nenhum texto legível foi encontrado no arquivo EPUB.".to_string());
    }

    Ok(joined)
}

pub fn format_pdf_pages(raw: &str) -> String {
    if !raw.contains('\x0c') {
        return raw.trim().to_string();
    }

    let mut pages_out = Vec::new();
    for (idx, page_raw) in raw.split('\x0c').enumerate() {
        let trimmed = page_raw.trim();
        if !trimmed.is_empty() {
            pages_out.push(format!("--- [Page {}] ---\n\n{}", idx + 1, trimmed));
        }
    }
    pages_out.join("\n\n")
}

fn extract_pdf_text(file_bytes: &[u8]) -> Result<String, String> {
    let raw = pdf_extract::extract_text_from_mem(file_bytes)
        .map_err(|err| format!("Falha ao extrair texto do arquivo PDF: {}", err))?;

    let formatted = format_pdf_pages(&raw);
    if formatted.is_empty() {
        return Err(
            "O PDF não contém texto selecionável (PDFs escaneados/imagem sem OCR ainda não são suportados)."
                .to_string(),
        );
    }

    Ok(formatted)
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
        "epub" => extract_epub_text(file_bytes)?,
        "webpage" => extract_webpage_text(file_bytes)?,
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

    #[test]
    fn extracts_webpage_html_preserving_headings_and_stripping_scripts() {
        let html = r#"<!DOCTYPE html>
<html>
  <head><title>Ignored Title</title><style>body { color: red; }</style></head>
  <body>
    <script>console.log("secret");</script>
    <h1>Direito Tributario</h1>
    <p>Principio da Anterioridade &amp; Legalidade.</p>
  </body>
</html>"#;
        let doc = extract_document_text("artigo.html", html.as_bytes())
            .expect("html extraction should succeed");
        assert_eq!(doc.format, "webpage");
        assert!(doc.extracted_text.contains("# Direito Tributario"));
        assert!(doc.extracted_text.contains("Principio da Anterioridade & Legalidade."));
        assert!(!doc.extracted_text.contains("console.log"));
        assert!(!doc.extracted_text.contains("color: red"));
    }

    #[test]
    fn extracts_epub_chapters_in_order() {
        let mut buffer = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buffer);
            let options = SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            zip.start_file("OEBPS/ch01.xhtml", options).unwrap();
            zip.write_all(b"<html><body><h1>Capitulo 1</h1><p>Primeiro capitulo do livro.</p></body></html>").unwrap();
            zip.start_file("OEBPS/ch02.xhtml", options).unwrap();
            zip.write_all(b"<html><body><h2>Capitulo 2</h2><p>Segundo capitulo do livro.</p></body></html>").unwrap();
            zip.finish().unwrap();
        }
        let bytes = buffer.into_inner();
        let doc = extract_document_text("livro.epub", &bytes)
            .expect("epub extraction should succeed");
        assert_eq!(doc.format, "epub");
        assert!(doc.extracted_text.contains("# Capitulo 1"));
        assert!(doc.extracted_text.contains("## Capitulo 2"));
        assert!(doc.extracted_text.contains("Primeiro capitulo do livro."));
        assert!(doc.extracted_text.contains("Segundo capitulo do livro."));
    }

    #[test]
    fn format_pdf_pages_inserts_page_markers_for_form_feeds() {
        let raw = "Conteudo pagina 1\x0cConteudo pagina 2\x0cConteudo pagina 3";
        let formatted = format_pdf_pages(raw);
        assert!(formatted.contains("--- [Page 1] ---"));
        assert!(formatted.contains("--- [Page 2] ---"));
        assert!(formatted.contains("--- [Page 3] ---"));
    }
}
