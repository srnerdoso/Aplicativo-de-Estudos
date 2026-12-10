# Issue #70 — Cancelamento Real em Segundo Plano e Edição de Mensagens no Chat do Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar cancelamento real end-to-end da geração de IA (encerrando a conexão HTTP streaming no Rust via `bytes_stream()` + `tokio::select!` e interrompendo loops multi-turno sem estado órfão) e permitir editar mensagens já enviadas pelo usuário no Chat do Tutor IA com truncamento transacional seguro de turnos/rascunhos pendentes e reenvio.

**Architecture:** No backend Rust, substituímos o buffering integral (`resp.text().await`) por streaming incremental real (`bytes_stream()`) tanto no Gemini (`streamGenerateContent?alt=sse`) quanto no Ollama (`/api/chat` com `"stream": true`), coordenado por um `AiCancellationRegistry` em `tauri::State` acionado pelo comando `ai_cancel_generation(requestId)`. No frontend/domínio, propagamos `AbortSignal`/`requestId` do `SupportingFlowsStore` até o `TauriGeminiAiProvider` e `AiApplicationService`, tornamos a persistência de `StagedOperation`s atômica dentro do único `UnitOfWork` de `sendMessage`, e adicionamos `Conversation.editUserMessageAndTruncate` + caso de uso `editMessageAndResend` + UI de cancelamento/edição inline no `TutorChatPanel` e saída rápida na `ConversationHistoryBar`.

**Tech Stack:** Rust (`reqwest` com feature `stream`, `tokio` com feature `macros`, `futures-util`, `bytes`, `serde`), Tauri 2 IPC, TypeScript Strict (`~6.0.3`), React 19, Zustand 5, Tailwind CSS 4 + `tokens.css`, Vitest 5 (Node + `renderToStaticMarkup`), `cargo test`.

**Spec:** GitHub Issue #70 (`[FEATURE]: Cancelamento real em segundo plano e edição de mensagens enviadas no Chat do Tutor IA`), `docs/StudyApp/architecture/arquitetura-ia-skills.md` (`BC-05`, `AI-01..AI-12`), `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md` (`DA-01`, `DA-03`, `DA-06`), `docs/StudyApp/architecture/seguranca-observabilidade-ui.md` (WCAG AAA).

**Execution Wave Note:** Executar como **Wave 2** (após o merge da Issue #71 na branch alvo). Este plano assume que a worktree nasce sobre a branch alvo já contendo Issue #71 (`ollama_chat.rs`, `TauriGeminiAiProvider.ts`, `createSupportingFlowsStore.ts`, `TutorChatPanel.tsx`, `App.tsx`).

## Global Constraints

- **Domínio Puro (`app/src/domain/`):** zero frameworks, Tauri, React, SQLite ou I/O. `AbortSignal` é permitido em `IAiRepositories.ts` (tipo padrão `ES2020`/`DOM` em `app/tsconfig.json`).
- **Atomicidade de `UnitOfWork` e Eventos:** toda escrita em `ai_conversations` executa em um único `UnitOfWork` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`); eventos de domínio (`ConversationRenamedEvent`) publicados apenas após `commit()`.
- **Anti-Spoiler (`AI-03`) e Staging (`AI-05`):** `editMessageAndResend` deve aplicar integralmente `AntiSpoilerPolicy` e `SkillCompositionPolicy`; rascunhos (`create_draft_question` / `create_draft_simulation`) só são persistidos na conclusão atômica do turno (zero rascunhos órfãos se cancelado ou se o provedor falhar — `AI-11`).
- **Imutabilidade de Aprovados:** truncar turnos após uma edição remove apenas `StagedOperation`s com `status === 'pending_review'` pertencentes aos turnos removidos; operações `approved` ou `rejected` já materializadas/auditadas permanecem intactas.
- **Cancelamento nunca gera fallback nem erro falso:** `AiErrorCode::Cancelled` / `AiRequestCancelledError` jamais dispara `fallbackToOllamaOnQuota` e jamais exibe alerta vermelho (`aiError`) ao usuário; restaura o texto digitado no `chatInput`.
- **Segurança de Segredos (`SEC-01` / `RN-07`):** chave Gemini continua exclusiva no `SecretVault` OS Keyring, jamais presente em URLs, logs ou erros sanitizados.
- **Temas & Acessibilidade (WCAG AAA):** compatível com `light`, `dark` e `high_contrast` usando apenas tokens CSS (`--status-danger`, `--accent-primary`, `--bg-surface`, `--border-subtle`, `--text-primary`) e ícones SVG (`aria-hidden="true"`), zero emojis estruturais.
- **Git Workflow:** trabalhar em branch de trabalho (ex.: `feat/issue-70-tutor-cancel-and-edit` ou worktree isolado), nunca diretamente em `dev` ou `main`.

## Review Focus

1. **Corrida de IPC no cancelamento precoce (`ai_cancel_generation` chega antes de `ai_generate_content` registrar `requestId`):** `AiCancellationRegistry` deve registrar `early_cancelled` (conjunto limitado a 256 entradas para evitar vazamento de memória) de modo que `register(requestId)` já devolva token cancelado sem iniciar conexão HTTP — coberto em **Task 1**.
2. **Caracteres UTF-8 multi-byte (`ç`, `ã`, `é`) e linhas SSE/NDJSON quebrados entre chunks TCP de `bytes_stream()`:** acumular bytes brutos em `Vec<u8>` e fatiar estritamente em `b'\n'` antes de decodificar UTF-8 — coberto em **Task 1**.
3. **Rascunhos órfãos (`StagedOperation`) em cancelamento ou erro na iteração 2+ do loop de tool calling:** `sendMessage` e `editMessageAndResend` acumulam rascunhos em memória durante o loop e os gravam junto com `userMsg`/`assistantMsg` no único `UnitOfWork` final — coberto em **Task 4**.
4. **Duplicação da mensagem editada no histórico, hash de sync idêntico ou corrupção em cancelamento/erro durante edição:** `editMessageAndResend` envia apenas `messages.slice(0, targetIdx)` como `history`, aplica `editUserMessageAndTruncate` + nova resposta atomicamente **somente** após sucesso da IA, e inclui revisão/timestamp no `syncContentHash` para `BC-07` detectar edições com mesmo `messages.length` — coberto em **Task 2** e **Task 4**.
5. **Rejeição tardia de requisição cancelada sobrescrevendo nova requisição ou disparando `refineConversationTitleWithAi`:** `createSupportingFlowsStore` usa `activeAiOperationSeq` + `AbortController` para ignorar resultados/finally de gerações abortadas, restaurar `chatInput` somente se vazio e oferecer botão rápido `"Cancelar geração"` na `ConversationHistoryBar` — coberto em **Task 5** e **Task 6**.

---

## File Structure

| Arquivo | Ação | Responsabilidade única |
|---|---|---|
| `app/src-tauri/Cargo.toml` | Modify | Habilitar `reqwest` feature `"stream"`, `tokio` feature `"macros"`, e declarar `futures-util = "0.3"` e `bytes = "1"` (já presentes em `Cargo.lock`). |
| `app/src-tauri/src/ai/cancellation.rs` | Create | `CancelToken`, `CancellationGuard` (RAII `Drop`) e `AiCancellationRegistry` thread-safe com prevenção de corrida `early_cancelled` (limite 256). |
| `app/src-tauri/src/ai/gemini_chat.rs` | Modify | Adicionar `AiErrorCode::Cancelled`, `AiCommandError::cancelled()`, `GenerateContentRequest.request_id`, trait `StreamGenerateTransport` (`ByteChunkStream`), acumulador de linhas UTF-8, `GeminiChatClient::open_stream` (`bytes_stream()`) e `stream_with_vault_cancellable` com `tokio::select!`. |
| `app/src-tauri/src/ai/ollama_chat.rs` | Modify | Implementar `StreamGenerateTransport` para `OllamaChatClient` (`bytes_stream()` em `/api/chat` com `"stream": true`) e `stream_with_ollama_cancellable` com `tokio::select!` e fallback `OLLAMA_TOOLS_UNSUPPORTED` respeitando cancelamento. |
| `app/src-tauri/src/ai/mod.rs` | Modify | Expor `pub mod cancellation`, criar comando `ai_cancel_generation(registry, request_id)` e migrar `ai_generate_content` e `ai_stream_content` para os pipelines streaming canceláveis. |
| `app/src-tauri/src/lib.rs` | Modify | Gerenciar `Arc<AiCancellationRegistry>` em `tauri::Builder` e registrar `ai::ai_cancel_generation` em `generate_handler!`. |
| `app/src/domain/ai/AiDomainModels.ts` | Modify | Adicionar `AiRequestCancelledError`, `isAiRequestCancelledError`, `EditUserMessageResult` e `Conversation.editUserMessageAndTruncate(...)`. |
| `app/src/domain/ai/IAiRepositories.ts` | Modify | Adicionar `signal?: AbortSignal` e `requestId?: string` a `AiProviderGenerateOptions`. |
| `app/src/infrastructure/ai/TauriGeminiAiProvider.ts` | Modify | Exportar `cancelAiGeneration`, enviar `requestId` em `ai_generate_content`, ligar `AbortSignal` -> `ai_cancel_generation` com cleanup em `finally`, impedir fallback Ollama em cancelamento e normalizar erros cancelados para `AiRequestCancelledError`. |
| `app/src/presentation/features/ai/toFriendlyAiError.ts` | Modify | Adicionar `'Cancelled'` a `FriendlyAiErrorCode` e `CODE_MESSAGES`. |
| `app/src/application/ai/AiUseCases.ts` | Modify | Adicionar `signal?`/`requestId?` em `SendMessageInput` e `refineConversationTitleWithAi`, extrair `executeTutorOrchestration` com checkpoints de aborto e staging atômico em memória, e implementar `editMessageAndResend`. |
| `app/src/presentation/stores/createSupportingFlowsStore.ts` | Modify | Gerenciar `AbortController` + `activeAiOperationSeq`, expor `cancelAiMessage(): string \| null` e `editAndResendAiMessage(...)`, checar aborto entre etapas assíncronas e evitar `aiError` em cancelamentos. |
| `app/src/presentation/components/TutorChatPanel.tsx` | Modify | Substituir spinner por botão acessível `"Cancelar envio"` durante `isProcessing`, adicionar edição inline nas bolhas do usuário (`Salvar e reenviar`, `Cancelar`, `Enter`/`Escape`) e exportar helpers puros testáveis. |
| `app/src/presentation/components/ConversationHistoryBar.tsx` | Modify | Aceitar `onCancelProcessing?: () => void` e exibir botão rápido `"Cancelar geração"` quando `isAiProcessing` estiver ativo. |
| `app/src/App.tsx` | Modify | Conectar `onCancelMessage`, `onEditMessage` e `onCancelProcessing`, e restaurar `chatInput` em cancelamento ou erro de envio (somente se input ainda estiver vazio). |

---

### Task 1: Backend Rust — `AiCancellationRegistry`, Streaming Real (`bytes_stream()`) e `ai_cancel_generation`

**Files:**
- Modify: `app/src-tauri/Cargo.toml:34-38`
- Create: `app/src-tauri/src/ai/cancellation.rs`
- Modify: `app/src-tauri/src/ai/gemini_chat.rs:15-56,200-255,342-401,716-768`
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:310-365,637-682`
- Modify: `app/src-tauri/src/ai/mod.rs:1-90`
- Modify: `app/src-tauri/src/lib.rs:53-130`
- Test: `app/src-tauri/src/ai/cancellation.rs`, `app/src-tauri/src/ai/gemini_chat.rs`, `app/src-tauri/src/ai/ollama_chat.rs`

**Interfaces:**
- Consumes: `SecretVault`, `parse_gemini_sse_data_line`, `parse_ollama_stream_line`, `build_stream_generate_url`, `build_ollama_chat_stream_payload`, `map_gemini_http_error`, `map_ollama_http_error`.
- Produces:
  - `AiCancellationRegistry::new() -> Self`, `register(&self, request_id: &str) -> (Arc<CancelToken>, CancellationGuard)`, `cancel(&self, request_id: &str) -> bool`
  - `CancelToken::new() -> Self`, `cancel(&self)`, `is_cancelled(&self) -> bool`, `async fn cancelled(&self)`
  - `AiErrorCode::Cancelled` e `AiCommandError::cancelled() -> Self`
  - `GenerateContentRequest.request_id: Option<String>` (`#[serde(default)]`)
  - `pub type ByteChunkStream = Pin<Box<dyn futures_util::Stream<Item = Result<bytes::Bytes, AiCommandError>> + Send>>;`
  - `pub trait StreamGenerateTransport: Send + Sync { fn open_stream<'a>(&'a self, url: &'a str, api_key: &'a str, payload: Value) -> OpenStreamFuture<'a>; }`
  - `pub async fn stream_with_vault_cancellable<F>(vault: &Arc<dyn SecretVault>, request: &GenerateContentRequest, transport: &dyn StreamGenerateTransport, cancel: Arc<CancelToken>, on_chunk: F) -> Result<GenerateContentResponse, AiCommandError>`
  - `pub async fn stream_with_ollama_cancellable<F>(request: &GenerateContentRequest, transport: &dyn StreamGenerateTransport, cancel: Arc<CancelToken>, on_chunk: F) -> Result<GenerateContentResponse, AiCommandError>`
  - Comando Tauri `#[tauri::command] pub fn ai_cancel_generation(registry: tauri::State<'_, Arc<AiCancellationRegistry>>, request_id: String) -> Result<bool, AiCommandError>`

- [ ] **Step 1: Write the failing Rust unit tests for cancellation registry, stream drop on cancel, early cancel race, and split UTF-8 byte chunks**

1. Em `app/src-tauri/src/ai/cancellation.rs` (`#[cfg(test)] mod tests`):
   - `cancel_active_request_signals_token_and_guard_cleans_up`: registra `"req-1"`, chama `cancel("req-1")` -> `true`, `token.is_cancelled() == true`; ao dropar `guard`, `cancel("req-1")` retorna `false`.
   - `early_cancel_before_register_marks_token_immediately_cancelled`: chama `cancel("req-early")` antes de `register("req-early")`; `register` retorna token com `is_cancelled() == true`.
2. Em `app/src-tauri/src/ai/gemini_chat.rs` (`#[cfg(test)] mod tests`):
   - `stream_with_vault_cancellable_drops_stream_immediately_on_cancel`: usar `DropTrackingStream` que emite 1 chunk SSE e depois fica `Poll::Pending` eternamente, marcando `Arc<AtomicBool>` no `impl Drop`; ao acionar `cancel.cancel()`, `stream_with_vault_cancellable` retorna `Err(err)` com `err.code == AiErrorCode::Cancelled` e `dropped.load(Ordering::SeqCst) == true`.
   - `stream_with_vault_cancellable_reassembles_split_utf8_and_sse_lines`: dividir uma linha `data: {"candidates":[{"content":{"parts":[{"text":"Ação pedagógica"}]}}]}\n` no meio do caractere multi-byte `ç` em 3 chunks `Bytes` e validar `resp.text == "Ação pedagógica"`.
3. Em `app/src-tauri/src/ai/ollama_chat.rs` (`#[cfg(test)] mod tests`):
   - `stream_with_ollama_cancellable_drops_stream_immediately_on_cancel`: usar `DropTrackingStream` NDJSON; acionar `cancel.cancel()` após o 1o chunk e afirmar `err.code == AiErrorCode::Cancelled` e `dropped == true`.
   - `stream_with_ollama_cancellable_retries_without_tools_and_aborts_if_cancelled_before_retry`: 1a chamada retorna `OLLAMA_TOOLS_UNSUPPORTED` -> retry com `stream: true` sem `tools` tem sucesso; se `cancel` já ativo, retorna `AiErrorCode::Cancelled` sem retry.

- [ ] **Step 2: Run Rust tests to verify they fail**

Run (from `app/src-tauri`): `cargo test ai:: -- --nocapture`
Expected: FAIL com erros de compilação (`cancellation`, `StreamGenerateTransport`, `AiErrorCode::Cancelled` ausentes).

- [ ] **Step 3: Enable Cargo features and implement cancellation + incremental streaming in Rust**

1. Atualizar `app/src-tauri/Cargo.toml`:
   - `reqwest = { version = "0.13", default-features = false, features = ["rustls", "json", "stream"] }`
   - `tokio = { version = "1", features = ["rt", "time", "sync", "macros"] }`
   - Adicionar `futures-util = "0.3"` e `bytes = "1"`.
2. Criar `app/src-tauri/src/ai/cancellation.rs` implementando `CancelToken` (com `AtomicBool` + `tokio::sync::Notify`, registrando `self.notify.notified()` **antes** de checar `is_cancelled()` para evitar lost wakeup), `CancellationGuard` (remove do `HashMap` no `Drop`) e `AiCancellationRegistry` (mantendo `early_cancelled: HashSet<String>` com limite de 256 entradas).
3. Atualizar `app/src-tauri/src/ai/gemini_chat.rs`:
   - Adicionar `Cancelled` em `AiErrorCode` e `AiCommandError::cancelled()` (`"Geração cancelada pelo usuário."`).
   - Adicionar `#[serde(default)] pub request_id: Option<String>` em `GenerateContentRequest` (e `request_id: None` nos literais de teste existentes em `gemini_chat.rs` e `ollama_chat.rs`).
   - Definir `ByteChunkStream`, `OpenStreamFuture` e `StreamGenerateTransport`.
   - Implementar `impl StreamGenerateTransport for GeminiChatClient` usando `resp.bytes_stream()` mapeado com `futures_util::StreamExt::map`.
   - Implementar `stream_with_vault_cancellable`:
     - Checa `cancel.is_cancelled()` antes de abrir o stream;
     - Envolve `transport.open_stream(&url, &api_key, payload)` em `tokio::select! { biased; _ = cancel.cancelled() => return Err(AiCommandError::cancelled()), res = ... => res? }`;
     - Lê cada item de `stream.next()` dentro de `tokio::select! { biased; _ = cancel.cancelled() => { drop(stream); return Err(AiCommandError::cancelled()); }, item = stream.next() => item }`;
     - Acumula bytes em `pending_bytes: Vec<u8>`, extrai linhas completas delimitadas por `b'\n'`, decodifica com `String::from_utf8_lossy`, alimenta `parse_gemini_sse_data_line` e chama `on_chunk(chunk)` imediatamente; ao EOF processa sobra de `pending_bytes`; ao final valida que `full_text` ou `all_tool_calls` não estão vazios e sanitiza erros com `api_key`.
4. Atualizar `app/src-tauri/src/ai/ollama_chat.rs`:
   - Implementar `impl StreamGenerateTransport for OllamaChatClient` usando `resp.bytes_stream()` e tratando status não-2xx via `map_ollama_http_error`.
   - Implementar `stream_with_ollama_cancellable` usando `build_ollama_chat_stream_payload(request, include_tools)` (`"stream": true`), retry com `include_tools = false` em `OLLAMA_TOOLS_UNSUPPORTED` (checando `!cancel.is_cancelled()`), e leitura incremental `bytes_stream()` + `Vec<u8>` + `parse_ollama_stream_line` envolta em `tokio::select!`.
5. Atualizar `app/src-tauri/src/ai/mod.rs` e `app/src-tauri/src/lib.rs`:
   - Adicionar `pub mod cancellation;` em `ai/mod.rs`.
   - Adicionar `registry: tauri::State<'_, Arc<AiCancellationRegistry>>` em `ai_generate_content` e `ai_stream_content`, registrando `request.request_id` (ou `Arc::new(CancelToken::new())` quando `None`/vazio) e executando `stream_with_vault_cancellable` / `stream_with_ollama_cancellable`.
   - Expor `#[tauri::command] pub fn ai_cancel_generation(registry: tauri::State<'_, Arc<AiCancellationRegistry>>, request_id: String) -> Result<bool, AiCommandError>`.
   - Em `lib.rs`, instanciar `let ai_cancellation_registry = Arc::new(ai::cancellation::AiCancellationRegistry::new());`, chamar `.manage(ai_cancellation_registry)` e incluir `ai::ai_cancel_generation` em `tauri::generate_handler![...]`.

- [ ] **Step 4: Run Rust tests to verify they pass**

Run (from `app/src-tauri`): `cargo test`
Expected: PASS (todos os testes de `cancellation`, `gemini_chat`, `ollama_chat` e restante da crate verdes).

- [ ] **Step 5: Commit**

```powershell
git add app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock app/src-tauri/src/ai/cancellation.rs app/src-tauri/src/ai/gemini_chat.rs app/src-tauri/src/ai/ollama_chat.rs app/src-tauri/src/ai/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(rust): add real bytes_stream HTTP streaming and ai_cancel_generation command"
```

---

### Task 2: Domínio (`BC-05`) — `AiRequestCancelledError`, `IAiProviderPort` Abort Options e `Conversation.editUserMessageAndTruncate`

**Files:**
- Modify: `app/src/domain/ai/AiDomainModels.ts:652-891`
- Modify: `app/src/domain/ai/IAiRepositories.ts:56-74`
- Test (Create): `app/src/domain/ai/__tests__/ConversationEdit.test.ts`

**Interfaces:**
- Consumes: `InvariantViolationException`, `SyncMetadata`, `LifecycleState`, `ChatMessage`, `StagedOperation`.
- Produces:
  - `export class AiRequestCancelledError extends Error { readonly code = 'Cancelled' as const; }`
  - `export function isAiRequestCancelledError(err: unknown): boolean`
  - `export interface EditUserMessageResult { readonly editedMessage: ChatMessage; readonly removedMessagesCount: number; readonly removedPendingStagedCount: number; readonly editedFirstUserMessage: boolean; }`
  - `Conversation.editUserMessageAndTruncate(messageId: string, nextContent: string, nextSyncMetadata: SyncMetadata, editedAt?: string): EditUserMessageResult`
  - `AiProviderGenerateOptions` acrescido de `signal?: AbortSignal; requestId?: string;`

- [ ] **Step 1: Write the failing pure domain tests in `app/src/domain/ai/__tests__/ConversationEdit.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  AiRequestCancelledError,
  Conversation,
  isAiRequestCancelledError,
} from '../AiDomainModels';
import { InvariantViolationException } from '../../shared/DomainExceptions';
import { LifecycleState } from '../../shared/LifecycleState';
import { SyncMetadata } from '../../shared/SyncMetadata';

describe('Conversation.editUserMessageAndTruncate (Issue #70)', () => {
  it('edits user message, truncates subsequent turns, removes only pending staged ops from removed turns, and preserves approved/rejected and earlier pending ops', () => {
    const initialMeta = SyncMetadata.createInitial('1-0-dev', 'hash-1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.reconstitute({
      id: 'conv-1',
      title: 'Direito Constitucional',
      titleSource: 'auto',
      syncMetadata: initialMeta,
      lifecycle: LifecycleState.active(),
      messages: [
        { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
        { id: 'a1', role: 'assistant', content: 'Resposta 1', timestamp: '2026-12-10T10:00:05.000Z' },
        { id: 'u2', role: 'user', content: 'Pergunta 2', timestamp: '2026-12-10T10:01:00.000Z' },
        { id: 'a2', role: 'assistant', content: 'Resposta 2', timestamp: '2026-12-10T10:01:05.000Z' },
        { id: 'u3', role: 'user', content: 'Pergunta 3', timestamp: '2026-12-10T10:02:00.000Z' },
        { id: 'a3', role: 'assistant', content: 'Resposta 3', timestamp: '2026-12-10T10:02:05.000Z' },
      ],
      stagedOperations: [
        { operationId: 'op-early-pending', kind: 'create_draft_question', summary: 'Early', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:00:04.000Z', resolvedAt: null, messageId: 'a1' },
        { operationId: 'op-removed-pending', kind: 'create_draft_question', summary: 'Removed', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:01:04.000Z', resolvedAt: null, messageId: 'a2' },
        { operationId: 'op-legacy-removed', kind: 'create_draft_question', summary: 'Legacy', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:02:03.000Z', resolvedAt: null },
        { operationId: 'op-removed-approved', kind: 'create_draft_question', summary: 'Approved', payloadJson: '{}', status: 'approved', createdAt: '2026-12-10T10:01:04.000Z', resolvedAt: '2026-12-10T10:01:30.000Z', messageId: 'a2' },
        { operationId: 'op-removed-rejected', kind: 'create_draft_simulation', summary: 'Rejected', payloadJson: '{}', status: 'rejected', createdAt: '2026-12-10T10:02:04.000Z', resolvedAt: '2026-12-10T10:02:30.000Z', messageId: 'a3' },
      ],
    });

    const nextMeta = initialMeta.advance('2-0-dev', 'hash-edit-2', '2026-12-10T10:05:00.000Z');
    const res = conv.editUserMessageAndTruncate('u2', '  Pergunta 2 revisada  ', nextMeta);

    expect(res.editedMessage).toEqual({
      id: 'u2',
      role: 'user',
      content: 'Pergunta 2 revisada',
      timestamp: '2026-12-10T10:05:00.000Z',
    });
    expect(res.removedMessagesCount).toBe(3);
    expect(res.removedPendingStagedCount).toBe(2);
    expect(res.editedFirstUserMessage).toBe(false);
    expect(conv.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
    expect(conv.stagedOperations.map((op) => op.operationId)).toEqual([
      'op-early-pending',
      'op-removed-approved',
      'op-removed-rejected',
    ]);
    expect(conv.syncMetadata.syncRevision).toBe('2-0-dev');
  });

  it('flags editedFirstUserMessage=true and rejects empty content, missing id, assistant role, and trashed conversation', () => {
    const meta = SyncMetadata.createInitial('1-0-dev', 'h1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.create('conv-2', 'Nova conversa', meta);
    conv.addMessage({ id: 'u1', role: 'user', content: 'Oi', timestamp: '2026-12-10T10:00:00.000Z' });
    conv.addMessage({ id: 'a1', role: 'assistant', content: 'Olá', timestamp: '2026-12-10T10:00:01.000Z' });

    const nextMeta = meta.advance('2-0-dev', 'h2', '2026-12-10T10:01:00.000Z');
    expect(() => conv.editUserMessageAndTruncate('u1', '   ', nextMeta)).toThrow(InvariantViolationException);
    expect(() => conv.editUserMessageAndTruncate('missing', 'novo', nextMeta)).toThrow(InvariantViolationException);
    expect(() => conv.editUserMessageAndTruncate('a1', 'novo', nextMeta)).toThrow(InvariantViolationException);

    const res = conv.editUserMessageAndTruncate('u1', 'Nova primeira pergunta', nextMeta);
    expect(res.editedFirstUserMessage).toBe(true);

    const trashed = Conversation.reconstitute({
      id: 'conv-t',
      title: 'Lixeira',
      messages: [{ id: 'u1', role: 'user', content: 'Oi', timestamp: '2026-12-10T10:00:00.000Z' }],
      stagedOperations: [],
      syncMetadata: meta,
      lifecycle: LifecycleState.trashed('2026-12-10T10:02:00.000Z', 'batch-1'),
    });
    expect(() => trashed.editUserMessageAndTruncate('u1', 'Edit', nextMeta)).toThrow(InvariantViolationException);
  });

  it('identifies AiRequestCancelledError, DOM AbortError, and serialized Rust Cancelled errors', () => {
    expect(isAiRequestCancelledError(new AiRequestCancelledError())).toBe(true);
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    expect(isAiRequestCancelledError(abortErr)).toBe(true);
    expect(isAiRequestCancelledError({ code: 'Cancelled', message: 'Geração cancelada.' })).toBe(true);
    expect(isAiRequestCancelledError(new Error('{"code":"Cancelled","message":"Cancelado"}'))).toBe(true);
    expect(isAiRequestCancelledError({ code: 'RateLimited', message: '429' })).toBe(false);
  });
});
```

- [ ] **Step 2: Run domain tests to verify they fail**

Run (from `app`): `pnpm test -- src/domain/ai/__tests__/ConversationEdit.test.ts`
Expected: FAIL (`AiRequestCancelledError`, `isAiRequestCancelledError` e `editUserMessageAndTruncate` ausentes).

- [ ] **Step 3: Implement domain types/methods in `AiDomainModels.ts` and `IAiRepositories.ts`**

1. Em `app/src/domain/ai/AiDomainModels.ts`:
   - Exportar `AiRequestCancelledError` (estendendo `Error`, `readonly code = 'Cancelled' as const`, `this.name = 'AiRequestCancelledError'`, mensagem padrão `'Geração cancelada pelo usuário.'`).
   - Exportar `isAiRequestCancelledError(err: unknown): boolean` tratando instância `AiRequestCancelledError`, `Error` com `name === 'AbortError'`, objeto `{ code: 'Cancelled' }`, e string/Error JSON contendo `"code":"Cancelled"`.
   - Exportar `EditUserMessageResult` e implementar `Conversation.editUserMessageAndTruncate`:
     - Validar `this._lifecycle.isActive()` (`AI-12`), `nextContent.trim()` não vazio (`AI-01`), existência da mensagem (`AI-01`) e `role === 'user'` (`AI-01`).
     - Detectar `editedFirstUserMessage` comparando `idx === this._messages.findIndex((m) => m.role === 'user')`.
     - Capturar `removedMessages = this._messages.slice(idx + 1)`, `removedMessageIds`, `originalTargetTimestampMs = Date.parse(this._messages[idx].timestamp)`.
     - Substituir mensagem em `idx` com `content: trimmed` e `timestamp: editedAt ?? nextSyncMetadata.updatedAt`, truncar `this._messages` para `0..=idx`.
     - Filtrar `this._stagedOperations`: manter sempre operações com `status !== 'pending_review'`; para `pending_review`, remover se `op.messageId && removedMessageIds.has(op.messageId)` ou se `!op.messageId` e `Date.parse(op.createdAt) >= originalTargetTimestampMs`.
     - Atualizar `this._syncMetadata = nextSyncMetadata` e retornar `EditUserMessageResult`.
2. Em `app/src/domain/ai/IAiRepositories.ts`:
   - Adicionar `signal?: AbortSignal;` e `requestId?: string;` em `AiProviderGenerateOptions`.

- [ ] **Step 4: Run domain tests to verify they pass**

Run (from `app`): `pnpm test -- src/domain/ai/__tests__/`
Expected: PASS (todos os testes de domínio de `BC-05` verdes).

- [ ] **Step 5: Commit**

```powershell
git add app/src/domain/ai/AiDomainModels.ts app/src/domain/ai/IAiRepositories.ts app/src/domain/ai/__tests__/ConversationEdit.test.ts
git commit -m "feat(bc-05): add AiRequestCancelledError, AbortSignal port options, and Conversation.editUserMessageAndTruncate"
```

---

### Task 3: Infraestrutura e Mapeamento de Erros — `TauriGeminiAiProvider` e `toFriendlyAiError`

**Files:**
- Modify: `app/src/infrastructure/ai/TauriGeminiAiProvider.ts:24-155`
- Modify: `app/src/presentation/features/ai/toFriendlyAiError.ts:1-40,175-232`
- Test (Modify): `app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts`
- Test (Modify): `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`
- Test (Modify): `app/src/presentation/features/ai/__tests__/toFriendlyAiError.test.ts`

**Interfaces:**
- Consumes: `AiRequestCancelledError`, `isAiRequestCancelledError`, `AiProviderGenerateOptions.signal`/`requestId`, comando Tauri `ai_cancel_generation`.
- Produces:
  - `export async function cancelAiGeneration(requestId: string, invokeFn: TauriInvokeFn = invoke): Promise<boolean>`
  - `RustGenerateContentRequest.requestId?: string` enviado a `ai_generate_content`
  - `'Cancelled'` em `FriendlyAiErrorCode` (`toFriendlyAiError.ts`)

- [ ] **Step 1: Write the failing provider and error-mapping tests**

1. Em `app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts`, adicionar testes:
   - Quando `signal` já está abortado antes da chamada -> rejeita imediatamente com `AiRequestCancelledError` sem invocar `ai_generate_content`.
   - Quando `controller.abort()` é disparado durante `ai_generate_content` -> invoca `ai_cancel_generation` com o mesmo `requestId` enviado em `request.requestId`, remove o listener no `finally` e rejeita com `AiRequestCancelledError`.
   - Quando Gemini é cancelado com `fallbackToOllamaOnQuota: true` e `ollamaFallbackModel: 'llama3.2'` -> **nunca** chama fallback Ollama (apenas 1 chamada `ai_generate_content` + 1 `ai_cancel_generation`) e rejeita com `AiRequestCancelledError`.
2. Em `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`, adicionar teste:
   - Cancelar durante fallback Ollama (após 429 real do Gemini) dispara `ai_cancel_generation` com o `requestId` do fallback (`${requestId}-fallback`) e rejeita com `AiRequestCancelledError`.
3. Em `app/src/presentation/features/ai/__tests__/toFriendlyAiError.test.ts`, adicionar teste:
   - `parseFriendlyAiError({ code: 'Cancelled', message: 'Geração cancelada pelo usuário.' })` retorna `{ code: 'Cancelled', message: 'Geração cancelada pelo usuário.', isInvalidKey: false }`.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `app`): `pnpm test -- src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts src/presentation/features/ai/__tests__/toFriendlyAiError.test.ts`
Expected: FAIL (`requestId` ausente, `ai_cancel_generation` não invocado, `Cancelled` mapeado como `Unknown`).

- [ ] **Step 3: Implement cancellation forwarding in `TauriGeminiAiProvider.ts` and `Cancelled` code in `toFriendlyAiError.ts`**

1. Em `app/src/infrastructure/ai/TauriGeminiAiProvider.ts`:
   - Adicionar `readonly requestId?: string;` a `RustGenerateContentRequest`.
   - Exportar `cancelAiGeneration(requestId: string, invokeFn: TauriInvokeFn = invoke): Promise<boolean>` chamando `invokeFn<boolean>('ai_cancel_generation', { requestId })`.
   - Em `TauriGeminiAiProvider.generateWithTools`:
     - Se `options?.signal?.aborted`, lançar `new AiRequestCancelledError()` imediatamente.
     - Resolver `let activeRequestId = options?.requestId?.trim() || \`ai-req-\${Date.now()}-\${Math.random().toString(36).slice(2, 10)}\`;` e incluir `requestId: activeRequestId` em `request`.
     - Registrar `const onAbort = () => { void Promise.resolve(cancelAiGeneration(activeRequestId, this.invokeFn)).catch(() => {}); };` via `options?.signal?.addEventListener('abort', onAbort, { once: true })` e limpar no `finally`.
     - No `catch`: **antes** de verificar `fallbackToOllamaOnQuota`, checar `if (options?.signal?.aborted || isAiRequestCancelledError(error)) throw new AiRequestCancelledError();`.
     - Se entrar no fallback 429/503: checar `if (options?.signal?.aborted) throw new AiRequestCancelledError();`, atualizar `activeRequestId = \`\${activeRequestId}-fallback\``, passar `requestId: activeRequestId` em `fallbackRequest`, e no erro do fallback também normalizar `aborted || isAiRequestCancelledError` para `new AiRequestCancelledError()`.
2. Em `app/src/presentation/features/ai/toFriendlyAiError.ts`:
   - Incluir `'Cancelled'` em `FriendlyAiErrorCode` e `Cancelled: 'Geração cancelada pelo usuário.'` em `CODE_MESSAGES`.

- [ ] **Step 4: Run tests to verify they pass**

Run (from `app`): `pnpm test -- src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts src/presentation/features/ai/__tests__/toFriendlyAiError.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/ai/TauriGeminiAiProvider.ts app/src/presentation/features/ai/toFriendlyAiError.ts app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts app/src/presentation/features/ai/__tests__/toFriendlyAiError.test.ts
git commit -m "feat(bc-05): propagate AbortSignal to ai_cancel_generation and guard Ollama fallback"
```

---

### Task 4: Camada de Aplicação (`BC-05`) — Orquestração Cancelável, Staging Atômico e `editMessageAndResend`

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:125-145,570-1065`
- Test (Create): `app/src/application/ai/__tests__/AiUseCasesCancellationAndEdit.test.ts`

**Interfaces:**
- Consumes: `AiRequestCancelledError`, `isAiRequestCancelledError`, `Conversation.editUserMessageAndTruncate`, `IAiProviderPort` (`signal`/`requestId`), `AntiSpoilerPolicy`, `SkillCompositionPolicy`, `ToolExecutionGuard`, `IUnitOfWork`.
- Produces:
  - `SendMessageInput` acrescido de `signal?: AbortSignal; requestId?: string;`
  - `export interface EditMessageAndResendInput extends Omit<SendMessageInput, 'userMessage'> { messageId: string; nextContent: string; }`
  - `AiApplicationService.editMessageAndResend(input: EditMessageAndResendInput): Promise<SendMessageResult>`
  - `refineConversationTitleWithAi` acrescido de `signal?: AbortSignal` opcional

- [ ] **Step 1: Write the failing application tests in `app/src/application/ai/__tests__/AiUseCasesCancellationAndEdit.test.ts`**

Cobrir 6 cenários críticos:
1. `aborts sendMessage between tool-calling iterations without persisting partial conversation or orphan StagedOperations`:
   - Iteração 1 do `generateWithTools` retorna `create_draft_question` (`op-orphan-test`); durante a 2a iteração `controller.abort()` é acionado.
   - `sendMessage` rejeita com `AiRequestCancelledError`.
   - Recarregar `convRepo.findById(convId)`: `conv.messages` tem tamanho `0` e `conv.stagedOperations` tem tamanho `0` (zero rascunhos órfãos!).
2. `persists userMsg, assistantMsg, and stagedOperations atomically on successful sendMessage`:
   - Iteração 1 cria `create_draft_question` + iteração 2 retorna resposta final -> `conv.messages` tem 2 itens e `conv.stagedOperations` tem 1 item com `messageId === conv.messages[1].id`.
3. `editMessageAndResend sends only history strictly before edited message and commits truncated+new turn atomically without duplicating user message`:
   - Conversa com `[u1, a1, u2, a2, u3, a3]` + `pending_review` em `a2` + `approved` em `a2`.
   - Chamar `editMessageAndResend({ conversationId, messageId: 'u2', nextContent: 'Nova pergunta 2' })`.
   - Verificar que `generateWithTools` recebeu `prompt === 'Nova pergunta 2'` e `history` contendo **apenas** `[u1, a1]`.
   - Verificar que `conv.messages` possui exatamente 4 mensagens `[u1, a1, u2("Nova pergunta 2"), a2_new]`, `pending_review` de `a2` foi removido, `approved` de `a2` foi mantido, e `syncContentHash` mudou mesmo mantendo `messages.length === 4`.
4. `editMessageAndResend enforces AntiSpoilerPolicy (AI-03) and blocks spoiler-restricted tools when attemptContext is active`.
5. `editMessageAndResend updates auto title when editing first user message, preserves user-defined title`:
   - Com `titleSource === 'auto'`, editar `u1` atualiza `conv.title` via `deriveProvisionalTitle`.
   - Com `titleSource === 'user'` (após `renameConversation`), editar `u1` preserva o título manual.
6. `editMessageAndResend leaves persisted conversation intact when cancelled or when AI provider fails (AI-11)`:
   - Cancelar durante geração ou lançar erro 503 -> conversa original `[u1, a1, u2, a2]` permanece intacta no repositório.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `app`): `pnpm test -- src/application/ai/__tests__/AiUseCasesCancellationAndEdit.test.ts`
Expected: FAIL (`editMessageAndResend` inexistente e `create_draft_question` ainda persiste fora do `UnitOfWork` final).

- [ ] **Step 3: Refactor `sendMessage` and implement `editMessageAndResend` in `app/src/application/ai/AiUseCases.ts`**

1. Adicionar `signal?: AbortSignal; requestId?: string;` em `SendMessageInput`, exportar `EditMessageAndResendInput`, e adicionar helper `assertNotAborted(signal?: AbortSignal): void` (lança `new AiRequestCancelledError()` se `signal?.aborted`).
2. Extrair método privado `executeTutorOrchestration(params)` compartilhado por `sendMessage` e `editMessageAndResend`:
   - Recebe `userMessage`, `history`, `assistantMessageId`, `attemptContext`, `skillIds`, `ragContext`, opções do provedor, `signal`, `requestId`, `onStep`.
   - Checa `assertNotAborted(signal)` na entrada, antes de cada iteração do loop, após `generateWithTools`/`generateResponse`, antes/depois de cada `toolExecutor`.
   - Repassa `signal` e `requestId` (sufixado com `-iter-${iteration}` se fornecido) para `aiProvider.generateWithTools` / `generateResponse`.
   - Em `create_draft_question` e `create_draft_simulation`, em vez de chamar `this.generateQuestionDraft`/`this.generateSimulationDraft` (que gravam imediatamente no DB), valida `SkillCompositionPolicy.assertSimulationPayloadAllowed`, constrói `PendingStagedDraft` em memória (`operationId`, `kind`, `summary`, `payloadJson`, `createdAt`, `messageId: assistantMessageId`) e devolve o mesmo `turnResults` ao modelo.
   - Se `err` for cancelamento (`isAiRequestCancelledError(err)`), relança `new AiRequestCancelledError()` sem emitir step de erro.
   - Retorna `{ aiReply, spoilerProtectionActive, pendingDrafts, toolsUsed }`.
3. Em `sendMessage(input)`:
   - Checa `assertNotAborted(input.signal)`, carrega histórico de `existingConv`, executa `executeTutorOrchestration`.
   - Checa `assertNotAborted(input.signal)` antes de abrir o único `this.uow.execute`: adiciona `userMsg`, `assistantMsg`, chama `conv.stageOperation(draft)` para cada item de `pendingDrafts`, avança `syncMetadata`, deriva título provisório se `titleSource === 'default'`, salva `conv` e coleta eventos.
   - Retorna `{ assistantReply, spoilerProtectionActive, stagedOperations }` (os `StagedOperation`s recém-inseridos de `conv.stagedOperations`).
4. Implementar `editMessageAndResend(input: EditMessageAndResendInput)`:
   - Valida `assertNotAborted(input.signal)`, `trimmed = input.nextContent.trim()` não vazio (`AI-01`), carrega `existingConv` verificando existência (`AI-01`), `lifecycle.isActive()` (`AI-12`), índice `targetIdx` e `role === 'user'` (`AI-01`).
   - Constrói `history` usando exclusivamente `existingConv.messages.slice(0, targetIdx)` (respeitando `historyLimit` do Ollama local).
   - Executa `executeTutorOrchestration` com `userMessage: trimmed` e `history`.
   - Checa `assertNotAborted(input.signal)` antes de abrir `this.uow.execute`:
     - Recarrega `conv` dentro de `txId`, gera `nextRev = this.nextSyncRevision(conv.syncMetadata.syncRevision)` e `updatedMeta = conv.syncMetadata.advance(nextRev, \`hash-conv-edit-\${conv.id}-\${nextRev}\`, now)`.
     - Chama `const editRes = conv.editUserMessageAndTruncate(input.messageId, trimmed, updatedMeta, now)`.
     - Adiciona `assistantMsg` e chama `conv.stageOperation(draft)` para cada item de `pendingDrafts`.
     - Se `editRes.editedFirstUserMessage && (conv.titleSource === 'auto' || conv.titleSource === 'default')`, recalcula `provisionalTitle = deriveProvisionalTitle(trimmed, { spoilerProtectionActive })` e chama `conv.rename(provisionalTitle, 'auto', updatedMeta)` + `this.collectConversationEvents(conv)`.
     - Salva `conv` em `txId` e retorna `SendMessageResult`.
5. Em `refineConversationTitleWithAi`: aceitar `signal?: AbortSignal`, checar `if (input.signal?.aborted) return null;` antes da chamada e antes do `uow.execute`, e repassar `signal: input.signal` ao `aiProvider.generateResponse`.

- [ ] **Step 4: Run application tests to verify they pass**

Run (from `app`): `pnpm test -- src/application/ai/__tests__/`
Expected: PASS (todos os testes novos + `AiUseCases.test.ts` + `AiUseCasesOllamaResilience.test.ts` verdes).

- [ ] **Step 5: Commit**

```powershell
git add app/src/application/ai/AiUseCases.ts app/src/application/ai/__tests__/AiUseCasesCancellationAndEdit.test.ts
git commit -m "feat(bc-05): support AbortSignal, atomic draft staging, and editMessageAndResend in AiApplicationService"
```

---

### Task 5: Store (`createSupportingFlowsStore`) — `cancelAiMessage`, Rollback Limpo e `editAndResendAiMessage`

**Files:**
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:148-190,446-475,764-795,832-1045`
- Test (Create): `app/src/presentation/stores/__tests__/SupportingFlowsStoreCancellationAndEdit.test.ts`

**Interfaces:**
- Consumes: `AiApplicationService.sendMessage` (`signal`, `requestId`), `AiApplicationService.editMessageAndResend`, `isAiRequestCancelledError`.
- Produces:
  - `sendAiMessage(...): Promise<'sent' | 'cancelled'>`
  - `cancelAiMessage: () => string | null`
  - `editAndResendAiMessage: (messageId: string, nextContent: string, options?: { contextQuestionId?: string; skillIds?: ReadonlyArray<string>; materialIds?: ReadonlyArray<string> }) => Promise<'sent' | 'cancelled'>`

- [ ] **Step 1: Write the failing store tests in `app/src/presentation/stores/__tests__/SupportingFlowsStoreCancellationAndEdit.test.ts`**

Cobrir 5 cenários:
1. `cancelAiMessage aborts in-flight sendAiMessage, restores previousMessages without aiError, returns cancelled prompt, and suppresses refineConversationTitleWithAi`:
   - Provedor mock aguarda `signal.addEventListener('abort', ...)` e rejeita com `AiRequestCancelledError`.
   - Iniciar `const sendPromise = store.getState().sendAiMessage('Minha pergunta importante');`
   - Chamar `const restored = store.getState().cancelAiMessage();` -> `restored === 'Minha pergunta importante'`, `isAiProcessing === false`, `aiActivitySteps` vazio, `chatMessages` revertido e `aiError === null`.
   - `await sendPromise` resolve para `'cancelled'` (não rejeita!), `refineConversationTitleWithAi` não foi chamado.
2. `cancelAiMessage during pre-AI stages (searchHybridRag) stops before calling aiApp.sendMessage`.
3. `cancelled request settling late does not clobber a subsequent active sendAiMessage`:
   - Cancelar req 1 e iniciar req 2 imediatamente; quando req 1 termina tardiamente, `isAiProcessing` e `chatMessages` da req 2 permanecem íntegros.
4. `editAndResendAiMessage updates optimistic UI, persists edited turn and truncated replies, and refreshes conversations list`.
5. `cancelAiMessage during editAndResendAiMessage reverts chatMessages and stagedOperations cleanly with aiError === null and preserves DB state`.

- [ ] **Step 2: Run store tests to verify they fail**

Run (from `app`): `pnpm test -- src/presentation/stores/__tests__/SupportingFlowsStoreCancellationAndEdit.test.ts`
Expected: FAIL (`cancelAiMessage` e `editAndResendAiMessage` não existem na store).

- [ ] **Step 3: Implement cancellation controller, sequence guard, and `editAndResendAiMessage` in `createSupportingFlowsStore.ts`**

1. No closure de `createSupportingFlowsStore`:
   ```ts
   let activeAiAbortController: AbortController | null = null;
   let activeAiOperationSeq = 0;
   let activeAiRollbackSnapshot: {
     promptToRestore: string | null;
     previousMessages: ChatMessage[];
     previousStagedOperations: StagedOperation[];
   } | null = null;
   ```
2. Extrair helper interno `prepareTutorContext(message, options, signal, isStale)` compartilhado por `sendAiMessage` e `editAndResendAiMessage` para executar `ensureBuiltinSkills`, `getActiveAttempt`, `PromptReferenceParser.parse` e `searchHybridRag`, checando `signal.aborted || isStale()` entre cada etapa assíncrona.
3. Implementar `cancelAiMessage: () => string | null`:
   - Se não houver `activeAiAbortController` nem `get().isAiProcessing`, retornar `null`.
   - Capturar `const snapshot = activeAiRollbackSnapshot;`, incrementar `activeAiOperationSeq += 1`, limpar `activeAiRollbackSnapshot = null`, abortar e zerar `activeAiAbortController`.
   - Resetar estado imediatamente: `isAiProcessing: false`, `aiActivitySteps: []`, `aiError: null`, e se `snapshot`, restaurar `chatMessages: snapshot.previousMessages` e `stagedOperations: snapshot.previousStagedOperations`.
   - Retornar `snapshot?.promptToRestore ?? null`.
4. Atualizar `sendAiMessage`:
   - Se já houver operação ativa, cancelar defensivamente via `get().cancelAiMessage()`.
   - Criar `AbortController`, `operationSeq = ++activeAiOperationSeq`, salvar `activeAiRollbackSnapshot = { promptToRestore: message, previousMessages, previousStagedOperations }`.
   - Passar `signal: controller.signal` e `requestId: \`tutor-send-\${operationSeq}-\${Date.now()}\`` para `root.aiApp.sendMessage`.
   - Checar `controller.signal.aborted || operationSeq !== activeAiOperationSeq` após cada `await` e antes de disparar `refineConversationTitleWithAi` (passando `signal: controller.signal`).
   - Em `catch`: se `controller.signal.aborted || operationSeq !== activeAiOperationSeq || isAiRequestCancelledError(err)`, restaurar estado somente se `operationSeq === activeAiOperationSeq` com `aiError: null` e retornar `'cancelled'`; caso contrário, manter comportamento atual (`aiError: toFriendlyAiError(err)` + `throw err`).
   - Em `finally`: limpar `activeAiAbortController`, `activeAiRollbackSnapshot`, `isAiProcessing: false`, `aiActivitySteps: []` **somente** se `operationSeq === activeAiOperationSeq`.
   - Retornar `'sent'` em sucesso.
5. Implementar `editAndResendAiMessage(messageId, nextContent, options)`:
   - Validar `convId = get().activeConversationId` e `trimmed = nextContent.trim()`.
   - Cancelar defensivamente qualquer geração ativa via `get().cancelAiMessage()`.
   - Também garantir que `selectConversation` e `startNewConversation` chamem `get().cancelAiMessage()` se houver geração ativa, evitando que uma resposta da conversa A sobreponha o estado ao trocar para a conversa B.
   - Salvar `previousMessages` e `previousStagedOperations` em `activeAiRollbackSnapshot` (`promptToRestore: null` pois o texto está no editor inline, não no `chatInput`).
   - Aplicar prévia otimista truncando `chatMessages` até `messageId` com `content: trimmed`.
   - Executar `prepareTutorContext` + `root.aiApp.editMessageAndResend({ conversationId: convId, messageId, nextContent: trimmed, ..., signal: controller.signal, requestId })`.
   - Em sucesso, recarregar `conv` + `conversations`, atualizar store e disparar `refineConversationTitleWithAi` se `conv.titleSource === 'auto'` e a 1a mensagem do usuário foi editada (`conv.messages.filter((m) => m.role === 'user').length === 1`).
   - Em cancelamento, reverter sem `aiError` e retornar `'cancelled'`. Em erro real, reverter, definir `aiError: toFriendlyAiError(err)` e relançar.

- [ ] **Step 4: Run store tests to verify they pass**

Run (from `app`): `pnpm test -- src/presentation/stores/__tests__/ src/presentation/stores/SupportingFlowsStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/stores/__tests__/SupportingFlowsStoreCancellationAndEdit.test.ts
git commit -m "feat(bc-05): add cancelAiMessage and editAndResendAiMessage to SupportingFlowsStore"
```

---

### Task 6: Interface do Usuário (`TutorChatPanel`, `ConversationHistoryBar`, `App`) — Botão Cancelar, Restauração do Prompt e Edição Inline

**Files:**
- Modify: `app/src/presentation/components/TutorChatPanel.tsx:27-54,196-230,382-415,895-944`
- Modify: `app/src/presentation/components/ConversationHistoryBar.tsx:5-20,250-282`
- Modify: `app/src/App.tsx:1040-1070,1140-1186`
- Test (Create): `app/src/presentation/components/__tests__/TutorChatPanelCancelAndEdit.test.tsx`

**Interfaces:**
- Consumes: `cancelAiMessage(): string | null`, `sendAiMessage(...) => Promise<'sent' | 'cancelled'>`, `editAndResendAiMessage(...) => Promise<'sent' | 'cancelled'>`.
- Produces:
  - `TutorChatPanelProps` acrescido de:
    - `readonly onCancelMessage?: () => void;`
    - `readonly onEditMessage?: (messageId: string, nextContent: string) => void | 'sent' | 'cancelled' | Promise<void | 'sent' | 'cancelled'>;`
    - `readonly initialEditingMessageId?: string | null;`
  - Helpers puros exportados de `TutorChatPanel.tsx`:
    - `export function canEditChatMessage(msg: ChatMessage, isProcessing: boolean, hasEditHandler: boolean): boolean`
    - `export function canSubmitEditedMessage(draftContent: string): boolean`
    - `export function resolveMessageEditKeyAction(event: { readonly key: string; readonly shiftKey?: boolean }): 'submit' | 'cancel' | null`
  - `ConversationHistoryBarProps` acrescido de `readonly onCancelProcessing?: () => void;`

- [ ] **Step 1: Write the failing UI tests in `app/src/presentation/components/__tests__/TutorChatPanelCancelAndEdit.test.tsx`**

Cobrir:
1. Helpers puros:
   - `canEditChatMessage`: `true` apenas para `role === 'user'`, `id` real (não `optimistic-*`), `!isProcessing` e `hasEditHandler === true`.
   - `canSubmitEditedMessage`: `false` para `""`/`"   "`, `true` para `"Texto editado"`.
   - `resolveMessageEditKeyAction`: `'submit'` em `Enter` sem `Shift`, `null` em `Shift+Enter`, `'cancel'` em `Escape`.
2. Renderização `TutorChatPanel` durante `isProcessing={true}` com `onCancelMessage`:
   - Contém botão `type="button"` com `aria-label="Cancelar envio"` e `var(--status-danger)`, **não** está `disabled`, e não renderiza `aria-label="Pensando..."`.
3. Renderização `TutorChatPanel` com bolha `role === 'user'` + `onEditMessage`:
   - Em modo normal: exibe botão `aria-label="Editar mensagem"` apenas na bolha do usuário (nunca na bolha do assistente nem em mensagem `optimistic-*`).
   - Com `initialEditingMessageId="u1"`: renderiza `role="region"` (`aria-label="Editar mensagem enviada"`), `<textarea aria-label="Editar texto da mensagem">`, botão `"Salvar e reenviar"` e botão `"Cancelar"`, usando tokens `var(--bg-surface)` / `var(--accent-primary)` / `var(--border-subtle)`.
4. Renderização `ConversationHistoryBar` com `isAiProcessing={true}` e `onCancelProcessing`:
   - Exibe botão acessível `"Cancelar geração"` (`aria-label="Cancelar geração em andamento"`) não desabilitado mesmo enquanto o `<select>` e `"Nova conversa"` estão bloqueados.

- [ ] **Step 2: Run UI tests to verify they fail**

Run (from `app`): `pnpm test -- src/presentation/components/__tests__/TutorChatPanelCancelAndEdit.test.tsx`
Expected: FAIL (`canEditChatMessage`, `canSubmitEditedMessage`, `resolveMessageEditKeyAction` e props ausentes).

- [ ] **Step 3: Implement Cancel button, inline message editor, history quick-cancel, and `App.tsx` prompt restoration**

1. Em `app/src/presentation/components/TutorChatPanel.tsx`:
   - Exportar os 3 helpers puros (`canEditChatMessage`, `canSubmitEditedMessage`, `resolveMessageEditKeyAction`).
   - Adicionar `onCancelMessage`, `onEditMessage`, `initialEditingMessageId` em `TutorChatPanelProps`.
   - Adicionar estado `editingMessageId` (inicializado com `initialEditingMessageId ?? null`) e `editingDraft` (inicializado com o conteúdo da mensagem correspondente se `initialEditingMessageId` estiver definido), com `useEffect` fechando `editingMessageId` caso o `id` em edição deixe de existir em `messages` (ex.: troca de conversa).
   - Na renderização das mensagens `isUser`:
     - Quando `editingMessageId === msg.id`: renderizar editor inline (`role="region" aria-label="Editar mensagem enviada"`) com `<textarea aria-label="Editar texto da mensagem" ... />` reagindo a `resolveMessageEditKeyAction(e)` (`Enter` submete se válido; `Escape` fecha edição), botões `"Salvar e reenviar"` (`--accent-primary` / `--accent-primary-fg`) e `"Cancelar"` (`--bg-surface` / `--border-subtle` / `--text-secondary`). Ao confirmar, chamar `onEditMessage(msg.id, trimmed)`; se retornar `'cancelled'` ou rejeitar, reabrir/preservar `editingMessageId` e `editingDraft` para não perder o texto editado.
     - Caso contrário: renderizar bolha do usuário + botão discreto `aria-label="Editar mensagem"` (ícone lápis SVG `aria-hidden="true"`, exibido quando `onEditMessage` existe e `!msg.id.startsWith('optimistic-')`, desabilitado se `isProcessing`).
   - No rodapé do composer: quando `isProcessing && onCancelMessage`, substituir o botão submit por `<button type="button" onClick={onCancelMessage} aria-label="Cancelar envio" title="Cancelar envio" ...>` com ícone quadrado de parada SVG (`aria-hidden="true"`) estilizado com `var(--status-danger)` / `var(--status-danger-fg)`.
2. Em `app/src/presentation/components/ConversationHistoryBar.tsx`:
   - Adicionar `readonly onCancelProcessing?: () => void;` em `ConversationHistoryBarProps`.
   - Quando `isAiProcessing && onCancelProcessing`, renderizar botão `type="button"` `"Cancelar geração"` (`aria-label="Cancelar geração em andamento"`) com `borderColor: 'var(--status-danger)'` e `color: 'var(--status-danger)'`.
3. Em `app/src/App.tsx`:
   - Em `<ConversationHistoryBar />`, passar `onCancelProcessing={() => { const restored = supportingStore.getState().cancelAiMessage(); if (restored) setChatInput((cur) => (cur.trim().length === 0 ? restored : cur)); }}`.
   - Em `<TutorChatPanel />`:
     - Atualizar `onSendMessage` para aguardar `const outcome = await supportingStore.getState().sendAiMessage(message, options);` e restaurar `message` no `chatInput` (se `current.trim().length === 0`) tanto quando `outcome === 'cancelled'` quanto no `catch` de erro de API.
     - Passar `onCancelMessage` chamando `supportingStore.getState().cancelAiMessage()` e restaurando o prompt retornado em `setChatInput` se `current.trim().length === 0`.
     - Passar `onEditMessage={(messageId, nextContent) => supportingStore.getState().editAndResendAiMessage(messageId, nextContent)}`.

- [ ] **Step 4: Run complete verification suite (TS + Vitest + Rust)**

Run (from `app`): `pnpm test; pnpm exec tsc --noEmit`
Run (from `app/src-tauri`): `cargo test`
Expected: PASS com 0 falhas e 0 erros de tipo em toda a base (Frontend + Backend Rust).

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/components/TutorChatPanel.tsx app/src/presentation/components/ConversationHistoryBar.tsx app/src/App.tsx app/src/presentation/components/__tests__/TutorChatPanelCancelAndEdit.test.tsx
git commit -m "feat(bc-05): add cancel button, prompt restoration, and inline message editing in TutorChatPanel"
```
