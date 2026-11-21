# Issue #13: Pipeline RAG e Endpoint `generateContent` no Backend Rust — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar no backend Rust (`app/src-tauri`) a extração de texto de arquivos enviados pelo usuário (`.pdf`, `.docx`, `.md`, `.txt`) com cálculo real de SHA-256, e o endpoint Tauri `ai_generate_content` que chama a API `generateContent` do Google Gemini com injeção de contexto RAG e leitura segura da chave direto do `SecretVault`.

**Architecture:**
1. Novo módulo `app/src-tauri/src/rag/mod.rs` + `extractor.rs`: extrai texto de bytes recebidos pelo comando `rag_extract_document_text(file_name, file_bytes)`:
   - `.md` / `.txt`: decodificação UTF-8 direta (lossy fallback controlado).
   - `.docx`: abre o arquivo ZIP em memória (crate `zip`) e extrai os nós de texto (`<w:t>`, quebras de parágrafo `<w:p>`) de `word/document.xml` (crate `quick-xml`).
   - `.pdf`: extrai texto via crate `pdf-extract` em memória (`extract_text_from_mem`).
   - Calcula `content_sha256` real com `sha2::Sha256` (já presente no `Cargo.toml`).
2. Novo módulo `app/src-tauri/src/ai/gemini_chat.rs`: implementa `GeminiChatClient` e o comando Tauri `ai_generate_content`:
   - Lê a chave `keychain://studyapp/gemini-api-key` direto de `Arc<dyn SecretVault>` (chave nunca trafega pelo frontend).
   - Envia `POST https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent` via `reqwest` (já instalado) com header `x-goog-api-key` (jamais na query string!).
   - Monta `systemInstruction` combinando a instrução pedagógica/Anti-Spoiler (`AI-03`) e, quando fornecidos, os trechos recuperados do RAG (`rag_context`).
   - Sanitiza qualquer mensagem de erro com `sanitize_secret` / `SensitiveContentRedactor`.

**Tech Stack:** Rust (edition 2024), Tauri 2, `reqwest` (rustls), `sha2`, `serde`, `pdf-extract`, `zip`, `quick-xml`, Cargo Test.

**Spec:** `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`, `docs/StudyApp/architecture/arquitetura-ia-skills.md`, `AGENTS.md` (Guardrails 3 e 5), GitHub Issue `#13`.

## Global Constraints

- **Guardrail 5 (`RN-07` / `SEC-01`):** A chave de API do Gemini NUNCA aparece em URLs, logs, respostas IPC ou mensagens de erro.
- **Anti-Spoiler (`AI-03`):** O backend Rust preserva integralmente a `system_instruction` enviada pela camada de aplicação (onde a `AntiSpoilerPolicy` injeta a restrição anti-spoiler durante simulados ativos).
- **Decisão aprovada (FTS5 Experimental — compatível com mobile):** Usaremos extração real de PDF/DOCX/MD + chunking + busca **SQLite FTS5** + injeção de contexto RAG no Gemini `generateContent`, sem binário ONNX (para manter leveza e compatibilidade futura com dispositivos móveis). O motor FTS5 deve ser protegido por uma **feature flag experimental** (`experimentalFts5Rag` / `ragEngine: 'fts5-experimental'`), deixando explícito no código e na UI (badge "Experimental / Em teste") que o mecanismo de recuperação não é fixo e poderá ser desativado ou substituído no futuro.
- **Segurança de upload:** Validar tamanho máximo de arquivo (ex.: 25 MB) e extensão suportada antes de tentar descompactar ZIP/DOCX ou parsear PDF (proteção contra zip bomb / OOM).
- **Atomic commits:** Commits pequenos e atômicos com `cargo test` verde.

## Review Focus

- PDF escaneado (somente imagem, sem camada de texto): `extract_text` retorna string vazia; retornar erro claro informando que o PDF não contém texto selecionável (OCR ainda não suportado).
- DOCX corrompido ou ZIP malicioso (zip bomb): limitar bytes descompactados de `word/document.xml` (ex.: `take(10 * 1024 * 1024)`).
- Chave de API ausente no `SecretVault`: `ai_generate_content` deve retornar erro claro (`"Chave de API Gemini não configurada. Configure em Sync & Ajustes."`) sem tentar rede.
- HTTP 401/403/429 ou bloqueio de segurança (`finishReason: "SAFETY"`) na resposta do Gemini: traduzir em mensagens legíveis em português sem vazar a chave ou o corpo bruto inseguro.
- `model_id` contendo caracteres inválidos (path traversal na URL, ex.: `../other`): validar `model_id` com regex estrita `^[a-zA-Z0-9._-]+$` antes de montar a URL.

---

### Task 1: Implementar extrator de documentos (`PDF`, `DOCX`, `MD`, `TXT`) e comando `rag_extract_document_text`

**Files:**
- Modify: `app/src-tauri/Cargo.toml`
- Create: `app/src-tauri/src/rag/mod.rs`
- Create: `app/src-tauri/src/rag/extractor.rs`
- Modify: `app/src-tauri/src/lib.rs` (declarar `pub mod rag;` e registrar `rag::rag_extract_document_text`)
- Test: `app/src-tauri/src/rag/extractor.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `sha2::Sha256`, `zip`, `quick-xml`, `pdf-extract`.
- Produces:
  ```rust
  #[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
  #[serde(rename_all = "camelCase")]
  pub struct ExtractedDocument {
      pub format: String,          // "pdf" | "docx" | "md" | "txt"
      pub extracted_text: String,
      pub content_sha256: String,
      pub file_size_bytes: usize,
  }

  #[tauri::command]
  pub fn rag_extract_document_text(
      file_name: String,
      file_bytes: Vec<u8>,
  ) -> Result<ExtractedDocument, String>
  ```

- [ ] **Step 1: Add `zip`, `quick-xml`, and `pdf-extract` to `app/src-tauri/Cargo.toml`**

Adicionar crates leves e puros Rust e baixar no cache (`cargo fetch`).

- [ ] **Step 2: Write failing unit tests in `app/src-tauri/src/rag/extractor.rs`**

Escrever testes cobrindo:
- Extração de `.md` e `.txt` UTF-8 com verificação do hash SHA-256 exato.
- Extração de `.docx` construído em memória (ZIP válido contendo `word/document.xml` com múltiplos `<w:p>` / `<w:t>`).
- Rejeição de arquivo vazio (`file_bytes.is_empty()`), extensão não suportada (`.exe`, `.png`) e arquivo acima do limite de 25 MB.
- Rejeição de `.docx` corrompido com mensagem clara.

- [ ] **Step 3: Implement `extractor.rs`, `rag/mod.rs`, and register `rag_extract_document_text` in `lib.rs`**

Implementar extração segura para `md`, `txt`, `docx` (com limite de leitura em `word/document.xml`) e `pdf` (via `pdf_extract::extract_text_from_mem`), retornando erro claro caso o texto extraído resulte vazio.

- [ ] **Step 4: Run Rust tests**

Run: `cd app/src-tauri; cargo test --lib --offline; cargo test --test dependency_tree_check --offline`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock app/src-tauri/src/rag/ app/src-tauri/src/lib.rs
git commit -m "feat(rag): add Rust document text extractor for PDF, DOCX, MD, and TXT (#13)"
```

---

### Task 2: Implementar cliente Gemini `generateContent` e comando `ai_generate_content`

**Files:**
- Create: `app/src-tauri/src/ai/gemini_chat.rs`
- Modify: `app/src-tauri/src/ai/mod.rs` (exportar `pub mod gemini_chat;` e comando `ai_generate_content`)
- Modify: `app/src-tauri/src/lib.rs` (registrar `ai::ai_generate_content` no `invoke_handler`)
- Test: `app/src-tauri/src/ai/gemini_chat.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `SecretVault` (`keychain://studyapp/gemini-api-key`), `sanitize_secret` de `gemini_client.rs`, `reqwest::Client`.
- Produces:
  ```rust
  #[derive(Debug, Clone, Deserialize)]
  #[serde(rename_all = "camelCase")]
  pub struct ChatTurnInput {
      pub role: String, // "user" | "assistant"
      pub content: String,
  }

  #[derive(Debug, Clone, Deserialize)]
  #[serde(rename_all = "camelCase")]
  pub struct RagContextChunkInput {
      pub material_title: String,
      pub heading_path: String,
      pub excerpt: String,
  }

  #[derive(Debug, Clone, Deserialize)]
  #[serde(rename_all = "camelCase")]
  pub struct GenerateContentRequest {
      pub model_id: String,
      pub system_instruction: String,
      pub user_prompt: String,
      #[serde(default)]
      pub history: Vec<ChatTurnInput>,
      #[serde(default)]
      pub rag_context: Vec<RagContextChunkInput>,
  }

  #[derive(Debug, Clone, Serialize, PartialEq, Eq)]
  #[serde(rename_all = "camelCase")]
  pub struct GenerateContentResponse {
      pub text: String,
      pub model_id: String,
  }

  #[tauri::command]
  pub async fn ai_generate_content(
      vault: tauri::State<'_, Arc<dyn SecretVault>>,
      request: GenerateContentRequest,
  ) -> Result<GenerateContentResponse, String>
  ```

- [ ] **Step 1: Write failing unit tests in `app/src-tauri/src/ai/gemini_chat.rs`**

Testar (sem chamadas de rede reais):
- `build_generate_url` valida `model_id` (`^[a-zA-Z0-9._-]+$`), rejeita path traversal (`../models`) e NUNCA inclui a API key na URL.
- `build_generate_payload` inclui `systemInstruction`, histórico mapeado (`assistant` -> `model`), `rag_context` formatado como fontes citáveis, e a mensagem atual do usuário.
- `parse_generate_response` extrai corretamente `candidates[0].content.parts[].text`, trata resposta vazia ou bloqueada (`SAFETY`) com erro claro.
- `generate_with_vault` retorna erro amigável quando `SecretVault` não possui chave salva e sanitiza a chave em qualquer erro de rede/HTTP.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app/src-tauri; cargo test --lib gemini_chat --offline`
Expected: FAIL porque `gemini_chat.rs` ainda não existe.

- [ ] **Step 3: Implement `gemini_chat.rs` and register `ai_generate_content` in `ai/mod.rs` and `lib.rs`**

Implementar o payload builder, parser de resposta, cliente HTTP via `reqwest` com header `x-goog-api-key` e timeout de 45s, e o comando Tauri `ai_generate_content`.

- [ ] **Step 4: Run Rust tests**

Run: `cd app/src-tauri; cargo test --lib --offline; cargo test --test dependency_tree_check --offline`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src-tauri/src/ai/gemini_chat.rs app/src-tauri/src/ai/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(ai): implement Rust Gemini generateContent command with RAG context (#13)"
```
