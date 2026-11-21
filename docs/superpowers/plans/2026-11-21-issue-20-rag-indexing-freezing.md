# Issue #20 — RAG Indexing Freezing & Non-Blocking Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate UI freezing ("Not Responding") during RAG material indexing (especially large PDFs up to 25 MB) by switching IPC file transfer to raw binary payloads, offloading Rust PDF/DOCX extraction and SQLite chunk batch inserts to background threads, and splitting oversized blocks cleanly in the domain chunker.

**Architecture:** The current freeze comes from four stacked bottlenecks: (1) `Array.from(file.bytes)` serializing 15+ MB to ~60 MB JSON on the WebView main thread, (2) synchronous `#[tauri::command] pub fn rag_extract_document_text` running CPU-bound `pdf-extract` on the Windows UI thread, (3) `SqliteDerivedRagIndexRepository.replaceChunksForMaterial` executing `2 × N` individual synchronous SQLite IPC autocommits in a loop, and (4) `SemanticChunkingPolicy` not splitting single blocks larger than `maxCharsPerChunk`. We fix all four cleanly across Rust (`tauri::ipc::Request` raw bytes + `spawn_blocking` + single-transaction `rag_replace_chunks_batch`), Infrastructure (`TauriDocumentExtractor` + `SqliteDerivedRagIndexRepository` batch hook + `CompositionRoot`), and Domain (`SemanticChunkingPolicy` oversized block splitting).

**Tech Stack:** Rust (`tauri` v2 `ipc::Request`, `tauri::async_runtime::spawn_blocking`, `rusqlite`), TypeScript (Strict Mode), Vitest, Cargo Test.

**Spec:** GitHub Issue #20 (`[BUG]: Travamento (freezing) da interface durante a indexação de materiais RAG`), `AGENTS.md` (Guardrails 1, 2, 3), `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`.

## Global Constraints

- `app/src/domain/` MUST remain 100% pure TypeScript with zero framework, Tauri, or I/O imports (Guardrail 1).
- Derived tables (`derived_rag_chunks`, `derived_rag_chunks_fts`) MUST remain local-only and 100% rebuildable (Guardrail 3).
- Maximum upload size limit remains 25 MB (`MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024`) and DOCX XML zip-bomb cap remains 10 MB (`MAX_DOCX_XML_BYTES`).
- On Windows, run Rust tests with `cargo test --lib --offline` and `cargo test --test dependency_tree_check --offline` (do NOT add external crates unless strictly required; zero new Cargo crates needed here).
- Do NOT break existing `SqliteRagRepositories.test.ts` mock contracts (`batchReplaceFn` must be optional).

## Review Focus

1. **Filenames with accents, spaces, or Unicode (e.g., `Algoritmos & Lógica (Revisão).pdf`)**: HTTP IPC headers only allow ASCII; `TauriDocumentExtractor` MUST `encodeURIComponent(file.name)` in `x-file-name` and Rust MUST percent-decode it cleanly without adding new crates.
2. **Legacy/empty/corrupt IPC payloads**: If `x-file-name` header is missing/empty or `InvokeBody::Raw` is empty, Rust MUST return a clear Portuguese `Err(...)` string (never panic).
3. **Batch insert rollback on SQLite error**: `SqliteDbManager::replace_rag_chunks_batch` MUST execute `DELETE` + all `INSERT`s inside a single explicit `BEGIN IMMEDIATE ... COMMIT` transaction and execute `ROLLBACK` on any failure so old chunks are not lost partially.
4. **PDF text without double newlines (`\n\n`)**: A 50,000-char single block without paragraph breaks MUST be split into chunks of `<= maxCharsPerChunk` (breaking on sentence/whitespace boundaries when possible, hard-splitting only continuous tokens longer than `maxCharsPerChunk`) without losing text or entering an infinite loop.
5. **UI paint before local work**: `createSupportingFlowsStore.indexStudyMaterialFile` MUST yield a macrotask tick after setting `isIndexingMaterial: true` so the `"Indexando..."` button state renders immediately before local chunking runs.

---

### Task 1: Split Oversized Text Blocks in `SemanticChunkingPolicy` (Domain Pure TDD)

**Files:**
- Modify: `app/src/domain/rag/StudyMaterialModels.ts:281-346`
- Test: `app/src/domain/rag/__tests__/StudyMaterialModels.test.ts` (create if missing, or add to existing test file in `app/src/domain/rag/`)

**Interfaces:**
- Consumes: `SemanticChunkingPolicy.chunkDocument(input)` existing signature (unchanged).
- Produces: Same `DocumentChunk[]` return contract, now guaranteeing every chunk generated from oversized blocks without `\n\n` respects `maxCharsPerChunk`.

- [ ] **Step 1: Locate existing domain tests for `SemanticChunkingPolicy` and add failing tests**

Check `app/src/domain/rag/` for existing test files. Add tests verifying:
1. A single 2,000-character paragraph with spaces and zero `\n\n` breaks into multiple chunks where each `chunk.contentText.length <= 600` (with `maxCharsPerChunk: 600`) and all words are preserved in order with sequential `chunkIndex` (`0, 1, 2, ...`).
2. A continuous 1,300-character token with no spaces (e.g., `'a'.repeat(1300)`) splits into chunks of at most `600` chars without infinite looping and preserves total length `1300`.
3. Existing markdown heading (`# Title`) and page marker (`--- [Page 2] ---`) behaviors remain intact.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/domain/rag`
Expected: FAIL — oversized single block currently produces 1 chunk with length 2000 > 600.

- [ ] **Step 3: Implement oversized block splitting in `SemanticChunkingPolicy.chunkDocument`**

In `app/src/domain/rag/StudyMaterialModels.ts`:
Add a private static helper `splitOversizedBlock(block: string, maxChars: number): string[]`:
- If `block.length <= maxChars`, return `[block]`.
- Iteratively slice segments of at most `maxChars`:
  - Prefer splitting at the last sentence boundary (`. `, `! `, `? `, `\n`) within `[Math.floor(maxChars * 0.5), maxChars]`.
  - Otherwise prefer the last whitespace within `[Math.floor(maxChars * 0.5), maxChars]`.
  - Otherwise hard-split at `maxChars` so progress is strictly guaranteed (`end > start`).
- Feed each sub-block produced by `splitOversizedBlock(block, maxChars)` into the existing buffer accumulator loop.

- [ ] **Step 4: Run domain tests to verify they pass**

Run: `cd app && pnpm test src/domain/rag`
Expected: PASS (all existing + new tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/rag/StudyMaterialModels.ts app/src/domain/rag/
git commit -m "fix(domain): split oversized text blocks in SemanticChunkingPolicy (#20)"
```

---

### Task 2: Async Raw-Binary `rag_extract_document_text` Command in Rust

**Files:**
- Modify: `app/src-tauri/src/rag/mod.rs:1-11`
- Test: inline `#[cfg(test)] mod tests` in `app/src-tauri/src/rag/mod.rs`

**Interfaces:**
- Consumes: `extractor::extract_document_text(file_name: &str, file_bytes: &[u8]) -> Result<ExtractedDocument, String>`.
- Produces:
  - Helper `decode_percent_encoded_header(raw: &str) -> Result<String, String>` (pure UTF-8 percent-decoder, no new crates).
  - `#[tauri::command] pub async fn rag_extract_document_text(request: tauri::ipc::Request<'_>) -> Result<ExtractedDocument, String>` accepting `InvokeBody::Raw(bytes)` + header `x-file-name` (URI-encoded), executing `extract_document_text` inside `tauri::async_runtime::spawn_blocking`.

- [ ] **Step 1: Write failing unit tests in `app/src-tauri/src/rag/mod.rs`**

Add `#[cfg(test)] mod tests` covering:
1. `decode_percent_encoded_header_handles_unicode_and_spaces`: `"Algoritmos%20%26%20L%C3%B3gica.pdf"` -> `"Algoritmos & Lógica.pdf"`.
2. `decode_percent_encoded_header_rejects_empty_or_invalid_utf8`: `""` and `"%FF%FE"` return `Err(...)`.
3. `extract_document_from_raw_parts_runs_on_blocking_pool`: async test using `tokio::runtime::Runtime` or helper `extract_document_text_async(file_name, bytes)` verifying `.txt` extraction returns valid `ExtractedDocument` and empty bytes returns `Err`.

- [ ] **Step 2: Run Rust tests to verify they fail**

Run: `cd app/src-tauri && cargo test --lib --offline rag::`
Expected: FAIL (functions not defined yet).

- [ ] **Step 3: Implement raw binary IPC + `spawn_blocking` in `app/src-tauri/src/rag/mod.rs`**

Implement:
- `pub fn decode_percent_encoded_header(raw: &str) -> Result<String, String>`: decodes `%XX` hex sequences into `Vec<u8>` and validates `String::from_utf8`. Rejects blank result with Portuguese message.
- `pub async fn extract_document_text_async(file_name: String, file_bytes: Vec<u8>) -> Result<ExtractedDocument, String>`: wraps `extract_document_text(&file_name, &file_bytes)` inside `tauri::async_runtime::spawn_blocking(move || extract_document_text(&file_name, &file_bytes)).await.map_err(|e| format!("Falha interna ao processar documento em segundo plano: {}", e))?`.
- Update `#[tauri::command] pub async fn rag_extract_document_text(request: tauri::ipc::Request<'_>) -> Result<ExtractedDocument, String>`:
  - Read `x-file-name` header via `request.headers().get("x-file-name")`, convert `.to_str()`, decode with `decode_percent_encoded_header`.
  - Match `request.body()`:
    - `tauri::ipc::InvokeBody::Raw(bytes)` => clone owned `Vec<u8>` before `.await` (`bytes.clone()`) and call `extract_document_text_async(file_name, owned_bytes).await`.
    - `tauri::ipc::InvokeBody::Json(_)` => return descriptive `Err("Payload binário esperado para extração de documento.".to_string())`.

- [ ] **Step 4: Run Rust tests to verify compilation and tests pass**

Run: `cd app/src-tauri && cargo test --lib --offline rag::`
Expected: PASS (all extractor + rag::mod tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/rag/mod.rs
git commit -m "perf(rust): stream raw binary bytes and offload rag_extract_document_text to spawn_blocking (#20)"
```

---

### Task 3: Single-Transaction Async `rag_replace_chunks_batch` Command in Rust

**Files:**
- Modify: `app/src-tauri/src/db/mod.rs` (add `RagChunkBatchItem`, `SqliteDbManager::replace_rag_chunks_batch`, and `#[tauri::command] pub async fn rag_replace_chunks_batch`)
- Modify: `app/src-tauri/src/lib.rs:88-107` (register `db::rag_replace_chunks_batch` in `tauri::generate_handler!`)
- Test: inline `#[cfg(test)]` tests in `app/src-tauri/src/db/mod.rs`

**Interfaces:**
- Produces:
  ```rust
  #[derive(Debug, Clone, Serialize, Deserialize)]
  #[serde(rename_all = "camelCase")]
  pub struct RagChunkBatchItem {
      pub id: String,
      pub material_id: String,
      pub material_version: i64,
      pub chunk_index: i64,
      pub heading_path: String,
      pub page_number: Option<i64>,
      pub content_text: String,
      pub embedding_blob: Option<String>,
      pub embedding_model_id: String,
      pub created_at: String,
  }
  ```
  - `SqliteDbManager::replace_rag_chunks_batch(&self, material_id: &str, chunks: &[RagChunkBatchItem]) -> Result<usize, String>`
  - `#[tauri::command] pub async fn rag_replace_chunks_batch(state: tauri::State<'_, Arc<SqliteDbManager>>, material_id: String, chunks: Vec<RagChunkBatchItem>) -> Result<usize, String>` (delegates to `tauri::async_runtime::spawn_blocking` cloning `Arc::clone(&state)`).

- [ ] **Step 1: Write failing Rust unit tests in `app/src-tauri/src/db/mod.rs`**

Add tests in `db::tests`:
1. `replace_rag_chunks_batch_inserts_many_chunks_and_fts_atomically`: creates an in-memory `SqliteDbManager`, inserts a parent `study_materials` row, calls `replace_rag_chunks_batch("mat-1", &chunks_250)` with 250 chunks, asserts returned count `== 250`, queries `COUNT(*) FROM derived_rag_chunks` == 250, and verifies an FTS5 `MATCH` query finds chunk #249.
2. `replace_rag_chunks_batch_replaces_previous_chunks_cleanly`: calls `replace_rag_chunks_batch` a second time with 2 new chunks and asserts old 250 chunks are gone (count == 2 in both `derived_rag_chunks` and `derived_rag_chunks_fts`).
3. `replace_rag_chunks_batch_rolls_back_on_error_preserving_previous_chunks`: seeds 2 valid chunks, then calls `replace_rag_chunks_batch` with a duplicate chunk `id` in the same batch so the second insert violates `PRIMARY KEY`; asserts `Err(...)` and asserts the original 2 chunks are still intact in `derived_rag_chunks` and `derived_rag_chunks_fts`.

- [ ] **Step 2: Run Rust tests to verify they fail**

Run: `cd app/src-tauri && cargo test --lib --offline db::tests::replace_rag_chunks_batch`
Expected: FAIL (`replace_rag_chunks_batch` not found).

- [ ] **Step 3: Implement `replace_rag_chunks_batch`, async Tauri command, and register handler**

In `app/src-tauri/src/db/mod.rs`:
- Define `RagChunkBatchItem` with `#[serde(rename_all = "camelCase")]`.
- Implement `SqliteDbManager::replace_rag_chunks_batch`:
  - Acquire `conn` mutex lock.
  - Execute `BEGIN IMMEDIATE;`.
  - Run inner closure:
    - `DELETE FROM derived_rag_chunks_fts WHERE material_id = ?1`
    - `DELETE FROM derived_rag_chunks WHERE material_id = ?1`
    - Prepare `insert_chunk_stmt` and `insert_fts_stmt` once outside the loop.
    - Iterate `chunks` executing both prepared statements.
  - On `Ok`: `COMMIT;` and return `Ok(chunks.len())`.
  - On `Err(e)`: `let _ = conn.execute_batch("ROLLBACK;");` and return `Err(e)`.
- Implement `#[tauri::command] pub async fn rag_replace_chunks_batch(...)` cloning `Arc::clone(&*state)` and running inside `tauri::async_runtime::spawn_blocking`.
- Register `db::rag_replace_chunks_batch` in `app/src-tauri/src/lib.rs`.

- [ ] **Step 4: Run Rust tests**

Run: `cd app/src-tauri && cargo test --lib --offline && cargo test --test dependency_tree_check --offline`
Expected: PASS (all tests green, including dependency tree check).

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/db/mod.rs app/src-tauri/src/lib.rs
git commit -m "perf(rust): add single-transaction async rag_replace_chunks_batch command (#20)"
```

---

### Task 4: Frontend Raw-Binary Extractor, Batch Repository Wiring, and UI Yield

**Files:**
- Modify: `app/src/infrastructure/rag/TauriDocumentExtractor.ts:19-66`
- Modify: `app/src/infrastructure/repositories/rag/SqliteRagRepositories.ts:213-267`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:340-375`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:244-269`
- Test: `app/src/infrastructure/rag/__tests__/TauriDocumentExtractor.test.ts`
- Test: `app/src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts`

**Interfaces:**
- Consumes:
  - Rust `rag_extract_document_text` (raw `Uint8Array` body + `{ headers: { 'x-file-name': encodeURIComponent(file.name) } }`)
  - Rust `rag_replace_chunks_batch` (`{ materialId, chunks }`)
- Produces:
  - `TauriDocumentExtractor` calling `invoke('rag_extract_document_text', file.bytes, { headers: { 'x-file-name': encodeURIComponent(file.name) } })` with ZERO `Array.from()`.
  - `export type RagChunksBatchReplaceFn = (materialId: string, chunks: ReadonlyArray<RagChunkBatchPayload>) => Promise<number>;`
  - `SqliteDerivedRagIndexRepository` constructor: `constructor(private readonly connection: ISqliteConnection, private readonly batchReplaceFn?: RagChunksBatchReplaceFn)`.

- [ ] **Step 1: Update & write failing unit tests in `TauriDocumentExtractor.test.ts` and `SqliteRagRepositories.test.ts`**

1. In `TauriDocumentExtractor.test.ts`:
   - Update Tauri runtime test to assert `invokeMock` is called with `('rag_extract_document_text', bytes, { headers: { 'x-file-name': encodeURIComponent('Direito_Constitucional_Revisão.pdf') } })` where the 2nd arg is the exact `Uint8Array` instance (NOT an array of numbers).
2. In `SqliteRagRepositories.test.ts`:
   - Add test asserting that when `batchReplaceFn` is provided, `replaceChunksForMaterial` delegates to `batchReplaceFn` in a single call with properly mapped camelCase payloads (`embeddingBlob: null` when vector empty) and makes ZERO calls to `conn.execute`.
   - Keep existing test without `batchReplaceFn` passing to guarantee fallback compatibility.

- [ ] **Step 2: Run Vitest to verify new tests fail**

Run: `cd app && pnpm test src/infrastructure/rag/__tests__/TauriDocumentExtractor.test.ts src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `TauriDocumentExtractor.ts`, `SqliteRagRepositories.ts`, `CompositionRoot.ts`, and `createSupportingFlowsStore.ts`**

1. `TauriDocumentExtractor.ts`:
   - Update `InvokeFn` type to `<T>(cmd: string, args?: Record<string, unknown> | Uint8Array | ArrayBuffer, options?: { headers?: Record<string, string> }) => Promise<T>`.
   - Invoke `rag_extract_document_text` passing `file.bytes` directly and `{ headers: { 'x-file-name': encodeURIComponent(file.name) } }`.
2. `SqliteRagRepositories.ts`:
   - Export `RagChunkBatchPayload` & `RagChunksBatchReplaceFn`.
   - In `SqliteDerivedRagIndexRepository.replaceChunksForMaterial`: if `this.batchReplaceFn` is provided, map `chunks` to `RagChunkBatchPayload[]` and `await this.batchReplaceFn(materialId, payload)` in one call; otherwise preserve existing loop fallback.
3. `CompositionRoot.ts`:
   - In `createProductionStudyAppCompositionRoot` (when Tauri runtime is active), pass a `batchReplaceFn` to `new SqliteDerivedRagIndexRepository(sqliteConn, batchReplaceFn)` that invokes `'rag_replace_chunks_batch'` via `@tauri-apps/api/core` `invoke`.
4. `createSupportingFlowsStore.ts`:
   - In `indexStudyMaterialFile`, after `set({ isIndexingMaterial: true, ragError: null, ragSuccessMessage: null })`, await one micro/macro yield (`await new Promise<void>((resolve) => setTimeout(resolve, 0))`) so React flushes `"Indexando..."` to the DOM before reading/chunking large files.

- [ ] **Step 4: Run full frontend and Rust test suites**

Run:
- `cd app && pnpm test`
- `cd app/src-tauri && cargo test --lib --offline && cargo test --test dependency_tree_check --offline`
Expected: ALL tests PASS (zero regressions).

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/rag/TauriDocumentExtractor.ts app/src/infrastructure/rag/__tests__/TauriDocumentExtractor.test.ts app/src/infrastructure/repositories/rag/SqliteRagRepositories.ts app/src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/presentation/stores/createSupportingFlowsStore.ts
git commit -m "perf(rag): use raw binary IPC and single-transaction batch indexing to eliminate UI freeze (#20)"
```
