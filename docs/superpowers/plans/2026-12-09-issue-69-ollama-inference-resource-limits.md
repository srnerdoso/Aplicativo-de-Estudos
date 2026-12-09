# Issue #69 — Local Ollama Inference & Resource Limits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce safe default Ollama inference/resource options (`num_ctx`, `num_predict`) in `/api/chat` payloads, allow advanced users to optionally override `num_ctx`, `num_predict`, `num_thread`, and `num_gpu` via a collapsed advanced settings section persisted in `LocalDeviceSettings`, and harden local-model agent loops and timeout feedback in `AiUseCases` and Rust.

**Architecture:** Define a pure `OllamaRuntimeOptions` contract and validation bounds in `app/src/domain/settings/LocalDeviceSettings.ts` and `app/src/domain/ai/IAiRepositories.ts`. Thread `ollamaOptions` end-to-end through `LocalDeviceSettingsStorage`, `createSupportingFlowsStore`, `AiUseCases` (with local-model context/iteration/loop safeguards), `OrchestratorAgent`/`SpecialistAgents`, `TauriGeminiAiProvider` (both direct Ollama and Gemini 429/503 fallback), and Rust `GenerateContentRequest` -> `build_ollama_chat_payload` (which always emits an `"options"` block with safe defaults even when callers omit overrides). Surface optional overrides inside a collapsed `<details>` block in `AiProviderSettingsPanel.tsx` so standard users never face technical configuration.

**Tech Stack:** Rust (`serde`, `serde_json`, `reqwest`, Tauri 2), TypeScript Strict, React 19, Zustand 5, Tailwind CSS + CSS design tokens, Vitest 5 + `react-dom/server` (`renderToStaticMarkup`), `cargo test`.

**Spec:**
- GitHub Issue #69 (`https://github.com/srnerdoso/Aplicativo-de-Estudos/issues/69`)
- `docs/StudyApp/architecture/arquitetura-ia-skills.md` (`AI-03`, `AI-06`, `AI-11`)
- `docs/StudyApp/architecture/arquitetura-sistema.md` §3 (`LocalDeviceSettings` local-only device preferences — `RF-119`, `RN-26`)
- `app/src-tauri/src/ai/ollama_chat.rs:82-196` & `app/src-tauri/src/ai/gemini_chat.rs:189-205`
- `app/src/presentation/components/AiProviderSettingsPanel.tsx` (conditional rendering from Issue #65)

## Global Constraints

- Domain purity (`AGENTS.md` Guardrail 1): `app/src/domain/**` MUST remain pure TypeScript with zero Tauri, React, Zustand, SQLite, or I/O imports.
- Local-only device settings (`RF-119`, `RN-26`, `Y-02`): Ollama hardware/inference limits (`numCtx`, `numPredict`, `numThread`, `numGpu`) are strictly device-dependent and MUST live ONLY in `LocalDeviceSettings` / `LocalDeviceSettingsStorage`, NEVER in `SyncedSettings` or sync packages.
- Safe default values (pinned across TS domain and Rust backend):
  - `DEFAULT_OLLAMA_NUM_CTX = 4096` (valid integer range: `512..=131072`)
  - `DEFAULT_OLLAMA_NUM_PREDICT = 1024` (valid integer range: `64..=16384`)
  - `numThread`: `undefined` / `None` by default (automatic; when set, valid integer range: `1..=128`)
  - `numGpu`: `undefined` / `None` by default (automatic; when set, valid integer range: `0..=999`, where `0` explicitly forces CPU-only)
- Rust `/api/chat` payload invariant: `build_ollama_chat_payload` and `build_ollama_chat_stream_payload` MUST ALWAYS emit `"options": { "num_ctx": <u32>, "num_predict": <u32>, ... }`, omitting `"num_thread"` and `"num_gpu"` when `None`, and clamping any out-of-range IPC values defensively to the pinned bounds.
- Local agent safeguards (`provider === 'ollama'`):
  - `MAX_LOCAL_TOOL_CALL_ITERATIONS = 2` (Gemini stays `MAX_TOOL_CALL_ITERATIONS = 4`)
  - `MAX_LOCAL_HISTORY_TURNS = 6` (Gemini stays `12`)
  - Local RAG context budget when effective `numCtx <= 4096`: at most `3` chunks, each excerpt capped at `800` chars (when `numCtx > 4096`, keep full RAG context).
  - Background title refinement (`refineConversationTitleWithAi`) for Ollama caps `numPredict` to `Math.min(configuredNumPredict, 64)`.
- UI alignment with Issue #65 (`AiProviderSettingsPanel.tsx`): the advanced Ollama section MUST be collapsed by default (`<details id="ollama-advanced-settings">` without `open`), rendered inside `renderOllamaFields()` (so it appears in State 1 `ollama` and State 3 `gemini + fallback`, and remains hidden in State 2 `gemini` without fallback).
- Test runner has no `@testing-library/react` or `jsdom`; UI component tests use `vitest` + `react-dom/server` (`renderToStaticMarkup`).

## Review Focus

1. **`numGpu = 0` (CPU-only override) treated as falsy:** Passing `numGpu: 0` MUST be preserved as `0` across `LocalDeviceSettings`, `LocalDeviceSettingsStorage`, `TauriGeminiAiProvider`, and Rust `"options": { "num_gpu": 0 }` — never stripped by `if (numGpu)` truthiness checks (pinned in Tasks 1, 2, 3, and 5).
2. **Legacy or corrupted `localStorage` payload without/with invalid `ollamaOptions`:** Existing users' stored `LocalDeviceSettings` JSON without `ollamaOptions` MUST hydrate safe defaults (`4096`, `1024`, `undefined`, `undefined`) without resetting theme/model; out-of-range values in storage (e.g., `numCtx: 10` or `numThread: 0`) MUST fall back safely instead of crashing app startup (pinned in Task 3).
3. **Gemini 429/503 automatic fallback to Ollama dropping `ollamaOptions`:** When Gemini returns `RateLimited` or `ServerUnavailable` and `fallbackToOllamaOnQuota` is active, the fallback IPC request MUST carry `ollamaOptions` so the fallback local model is protected identically to primary Ollama mode (pinned in Task 3).
4. **Small local model stuck repeating identical tool calls or timing out mid-loop:** If an Ollama model repeats the exact same `(toolName, args)` signature in consecutive iterations, the loop MUST break cleanly without burning remaining turns, and on timeout/overload the activity step MUST transition to `status: 'error'` and surface actionable PT-BR guidance naming `num_ctx` / `num_predict` in Sync & Ajustes (pinned in Tasks 2, 4, and 5).
5. **Updating unrelated `LocalDeviceSettings` fields (provider/URL/model/fallback/theme) wiping `ollamaOptions`:** Calling `setAiProvider`, `setOllamaBaseUrl`, `setOllamaModel`, `setOllamaFallbackOnQuota`, or `updateAccessibilityPreferences` in `createSupportingFlowsStore` MUST preserve previously saved `ollamaOptions` verbatim (pinned in Task 5).

---

### Task 1: Define `OllamaRuntimeOptions` Contract & Bounds in Domain (`BC-08` / `BC-05`)

**Files:**
- Modify: `app/src/domain/settings/LocalDeviceSettings.ts:1-202`
- Modify: `app/src/domain/ai/IAiRepositories.ts:47-66`
- Modify: `app/src/domain/settings/index.ts` (export new symbols if barrel exports exist)
- Test: `app/src/domain/settings/__tests__/bc08-settings.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `InvariantViolationException` (`UI-01`), `DomainEvent`
- Produces:
  - In `app/src/domain/settings/LocalDeviceSettings.ts`:
    - `export const DEFAULT_OLLAMA_NUM_CTX = 4096;`
    - `export const DEFAULT_OLLAMA_NUM_PREDICT = 1024;`
    - `export const OLLAMA_NUM_CTX_MIN = 512;`
    - `export const OLLAMA_NUM_CTX_MAX = 131072;`
    - `export const OLLAMA_NUM_PREDICT_MIN = 64;`
    - `export const OLLAMA_NUM_PREDICT_MAX = 16384;`
    - `export const OLLAMA_NUM_THREAD_MIN = 1;`
    - `export const OLLAMA_NUM_THREAD_MAX = 128;`
    - `export const OLLAMA_NUM_GPU_MIN = 0;`
    - `export const OLLAMA_NUM_GPU_MAX = 999;`
    - `export interface OllamaRuntimeOptions { readonly numCtx?: number; readonly numPredict?: number; readonly numThread?: number; readonly numGpu?: number; }`
    - `export interface ResolvedOllamaRuntimeOptions { readonly numCtx: number; readonly numPredict: number; readonly numThread?: number; readonly numGpu?: number; }`
    - `export function createDefaultOllamaRuntimeOptions(): ResolvedOllamaRuntimeOptions`
    - `export function normalizeOllamaRuntimeOptions(input?: OllamaRuntimeOptions | null): ResolvedOllamaRuntimeOptions`
    - `LocalDeviceSettingsProps.ollamaOptions?: OllamaRuntimeOptions`
    - `LocalDeviceSettings.prototype.ollamaOptions: ResolvedOllamaRuntimeOptions` (getter returning defensive copy)
    - `LocalDeviceSettings.prototype.resetOllamaOptions(): void`
  - In `app/src/domain/ai/IAiRepositories.ts`:
    - `export interface OllamaInferenceOptions { readonly numCtx?: number; readonly numPredict?: number; readonly numThread?: number; readonly numGpu?: number; }`
    - `AiProviderGenerateOptions.ollamaOptions?: OllamaInferenceOptions`

- [ ] **Step 1: Write failing domain tests for `OllamaRuntimeOptions` defaults, bounds, `numGpu = 0`, and reset**

Add a `describe('OllamaRuntimeOptions (Issue #69)', ...)` block inside `app/src/domain/settings/__tests__/bc08-settings.test.ts`:

```ts
  describe('OllamaRuntimeOptions in LocalDeviceSettings (Issue #69)', () => {
    it('initializes with safe defaults (numCtx=4096, numPredict=1024, auto numThread/numGpu)', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      expect(settings.ollamaOptions).toEqual({
        numCtx: DEFAULT_OLLAMA_NUM_CTX,
        numPredict: DEFAULT_OLLAMA_NUM_PREDICT,
      });
      expect(settings.ollamaOptions.numThread).toBeUndefined();
      expect(settings.ollamaOptions.numGpu).toBeUndefined();
    });

    it('accepts valid overrides including numGpu=0 (CPU-only) and resets cleanly to defaults', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      settings.updatePreferences({
        ollamaOptions: { numCtx: 8192, numPredict: 2048, numThread: 4, numGpu: 0 },
      });

      expect(settings.ollamaOptions).toEqual({
        numCtx: 8192,
        numPredict: 2048,
        numThread: 4,
        numGpu: 0,
      });

      settings.resetOllamaOptions();
      expect(settings.ollamaOptions).toEqual({
        numCtx: 4096,
        numPredict: 1024,
      });
      expect(settings.pullDomainEvents().length).toBeGreaterThanOrEqual(2);
    });

    it('throws InvariantViolationException UI-01 for out-of-range or non-integer Ollama options', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      expect(() => settings.updatePreferences({ ollamaOptions: { numCtx: 256 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numCtx: 200000 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numPredict: 32 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numPredict: 20000 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numThread: 0 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numThread: 2.5 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numGpu: -1 } })).toThrow(InvariantViolationException);
    });
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir app test -- src/domain/settings/__tests__/bc08-settings.test.ts`
Expected: FAIL (`DEFAULT_OLLAMA_NUM_CTX` / `ollamaOptions` / `resetOllamaOptions` not defined).

- [ ] **Step 3: Implement `OllamaRuntimeOptions` in `LocalDeviceSettings.ts` and `OllamaInferenceOptions` in `IAiRepositories.ts`**

- In `app/src/domain/settings/LocalDeviceSettings.ts`:
  - Export the pinned constants and interfaces listed in `Produces`.
  - Implement `normalizeOllamaRuntimeOptions(input?: OllamaRuntimeOptions | null): ResolvedOllamaRuntimeOptions`: validate each defined numeric field is an integer within its `[MIN, MAX]` range (throwing `InvariantViolationException('UI-01', ...)` on violation), defaulting `numCtx` to `4096` and `numPredict` to `1024` when `undefined`, and explicitly checking `input.numThread !== undefined` / `input.numGpu !== undefined` (omitting keys whose value is `undefined` so clearing an optional override restores auto mode, and never using truthiness so `numGpu = 0` is kept).
  - Store `private _ollamaOptions: ResolvedOllamaRuntimeOptions` on `LocalDeviceSettings`, expose getter `ollamaOptions` returning `{ ...this._ollamaOptions }`, handle `params.ollamaOptions !== undefined` in `updatePreferences`, and add `resetOllamaOptions()` resetting to `createDefaultOllamaRuntimeOptions()` and emitting `LocalDeviceSettingsUpdated`.
- In `app/src/domain/ai/IAiRepositories.ts`:
  - Export `OllamaInferenceOptions` and add `ollamaOptions?: OllamaInferenceOptions` to `AiProviderGenerateOptions`.
- Re-export the new symbols from `app/src/domain/settings/index.ts` if it re-exports from `LocalDeviceSettings.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --dir app test -- src/domain/settings/__tests__/bc08-settings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/settings/LocalDeviceSettings.ts app/src/domain/settings/index.ts app/src/domain/ai/IAiRepositories.ts app/src/domain/settings/__tests__/bc08-settings.test.ts
git commit -m "feat(bc-08): add OllamaRuntimeOptions contract and bounds to LocalDeviceSettings"
```

---

### Task 2: Emit Safe Default & Custom `"options"` in Rust Ollama `/api/chat` Payloads and Enrich Timeout Guidance

**Files:**
- Modify: `app/src-tauri/src/ai/gemini_chat.rs:187-206` (and test literals initializing `GenerateContentRequest`)
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:11-27`, `82-196`, `484-502`, `613-626`, `680-909`
- Test: `app/src-tauri/src/ai/ollama_chat.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `GenerateContentRequest` in `app/src-tauri/src/ai/gemini_chat.rs`
- Produces:
  - In `app/src-tauri/src/ai/gemini_chat.rs`:
    - `#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)] #[serde(rename_all = "camelCase")] pub struct OllamaOptionsInput { #[serde(default)] pub num_ctx: Option<u32>, #[serde(default)] pub num_predict: Option<u32>, #[serde(default)] pub num_thread: Option<u32>, #[serde(default)] pub num_gpu: Option<u32> }`
    - `GenerateContentRequest.ollama_options: Option<OllamaOptionsInput>` (`#[serde(default)]`)
  - In `app/src-tauri/src/ai/ollama_chat.rs`:
    - `pub const DEFAULT_OLLAMA_NUM_CTX: u32 = 4096;`
    - `pub const DEFAULT_OLLAMA_NUM_PREDICT: u32 = 1024;`
    - `pub const OLLAMA_NUM_CTX_MIN: u32 = 512;` / `pub const OLLAMA_NUM_CTX_MAX: u32 = 131072;`
    - `pub const OLLAMA_NUM_PREDICT_MIN: u32 = 64;` / `pub const OLLAMA_NUM_PREDICT_MAX: u32 = 16384;`
    - `pub const OLLAMA_NUM_THREAD_MIN: u32 = 1;` / `pub const OLLAMA_NUM_THREAD_MAX: u32 = 128;`
    - `pub const OLLAMA_NUM_GPU_MAX: u32 = 999;`
    - `pub fn build_ollama_options_value(input: Option<&OllamaOptionsInput>) -> Value`

- [ ] **Step 1: Write failing Rust unit tests in `app/src-tauri/src/ai/ollama_chat.rs`**

Add these tests inside `mod tests` of `app/src-tauri/src/ai/ollama_chat.rs`:

```rust
    #[test]
    fn build_ollama_chat_payload_always_includes_safe_default_options() {
        let req = GenerateContentRequest {
            model_id: "qwen2.5:1.5b".to_string(),
            system_instruction: "Tutor".to_string(),
            user_prompt: "Oi".to_string(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: Some("ollama".to_string()),
            ollama_base_url: None,
            ollama_options: None,
        };

        let payload = build_ollama_chat_payload(&req, false);
        assert_eq!(payload["options"]["num_ctx"], DEFAULT_OLLAMA_NUM_CTX);
        assert_eq!(payload["options"]["num_predict"], DEFAULT_OLLAMA_NUM_PREDICT);
        assert!(payload["options"].get("num_thread").is_none());
        assert!(payload["options"].get("num_gpu").is_none());

        let stream_payload = build_ollama_chat_stream_payload(&req, false);
        assert_eq!(stream_payload["stream"], true);
        assert_eq!(stream_payload["options"]["num_ctx"], DEFAULT_OLLAMA_NUM_CTX);
        assert_eq!(stream_payload["options"]["num_predict"], DEFAULT_OLLAMA_NUM_PREDICT);
    }

    #[test]
    fn build_ollama_options_applies_overrides_preserves_zero_gpu_and_clamps_bounds() {
        let opts = OllamaOptionsInput {
            num_ctx: Some(8192),
            num_predict: Some(2048),
            num_thread: Some(6),
            num_gpu: Some(0),
        };
        let resolved = build_ollama_options_value(Some(&opts));
        assert_eq!(resolved["num_ctx"], 8192);
        assert_eq!(resolved["num_predict"], 2048);
        assert_eq!(resolved["num_thread"], 6);
        assert_eq!(resolved["num_gpu"], 0);

        let extreme = OllamaOptionsInput {
            num_ctx: Some(10),
            num_predict: Some(999_999),
            num_thread: Some(0),
            num_gpu: Some(5000),
        };
        let clamped = build_ollama_options_value(Some(&extreme));
        assert_eq!(clamped["num_ctx"], OLLAMA_NUM_CTX_MIN);
        assert_eq!(clamped["num_predict"], OLLAMA_NUM_PREDICT_MAX);
        assert_eq!(clamped["num_thread"], OLLAMA_NUM_THREAD_MIN);
        assert_eq!(clamped["num_gpu"], OLLAMA_NUM_GPU_MAX);
    }

    #[test]
    fn map_ollama_timeout_error_includes_actionable_resource_guidance() {
        let err = map_ollama_http_error(reqwest::StatusCode::GATEWAY_TIMEOUT, "");
        assert_eq!(err.code, AiErrorCode::Timeout);
        assert!(err.message.contains("num_ctx") || err.message.contains("num_predict"));
        assert!(err.message.contains("Sync & Ajustes"));
    }
```

- [ ] **Step 2: Run Rust tests to verify they fail**

Run: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib ai::ollama_chat::tests`
Expected: FAIL (`OllamaOptionsInput` / `ollama_options` / `build_ollama_options_value` not found).

- [ ] **Step 3: Implement `OllamaOptionsInput`, `build_ollama_options_value`, payload injection, and timeout guidance**

- In `app/src-tauri/src/ai/gemini_chat.rs`:
  - Add `OllamaOptionsInput` and `#[serde(default)] pub ollama_options: Option<OllamaOptionsInput>` to `GenerateContentRequest`.
  - Update existing `GenerateContentRequest { ... }` struct literals in `gemini_chat.rs` and `ollama_chat.rs` tests with `ollama_options: None`.
- In `app/src-tauri/src/ai/ollama_chat.rs`:
  - Export the pinned constants and `build_ollama_options_value(input: Option<&OllamaOptionsInput>) -> Value`:
    - `num_ctx = input.and_then(|o| o.num_ctx).unwrap_or(DEFAULT_OLLAMA_NUM_CTX).clamp(OLLAMA_NUM_CTX_MIN, OLLAMA_NUM_CTX_MAX)`
    - `num_predict = input.and_then(|o| o.num_predict).unwrap_or(DEFAULT_OLLAMA_NUM_PREDICT).clamp(OLLAMA_NUM_PREDICT_MIN, OLLAMA_NUM_PREDICT_MAX)`
    - Insert `"num_thread"` only when `Some(t)` (clamped `OLLAMA_NUM_THREAD_MIN..=OLLAMA_NUM_THREAD_MAX`) and `"num_gpu"` only when `Some(g)` (clamped `0..=OLLAMA_NUM_GPU_MAX`).
  - Set `"options": build_ollama_options_value(request.ollama_options.as_ref())` inside `build_ollama_chat_payload` (so non-streaming, streaming, and `OLLAMA_TOOLS_UNSUPPORTED` retry payloads all receive `"options"`).
  - Update the timeout message in both `map_ollama_http_error` (`408 | 504`) and `OllamaChatClient::send_generate` (`e.is_timeout()`) to:
    `"O Ollama local demorou mais do que o esperado para responder. Reduza num_ctx, num_predict ou ajuste num_thread nas configurações avançadas do Ollama em Sync & Ajustes e tente novamente."`

- [ ] **Step 4: Run Rust tests to verify they pass**

Run: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib ai::`
Expected: PASS (all `ai::ollama_chat` and `ai::gemini_chat` tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/ai/gemini_chat.rs app/src-tauri/src/ai/ollama_chat.rs
git commit -m "fix(bc-05): send safe default and custom options block in Ollama /api/chat payloads"
```

---

### Task 3: Persist `ollamaOptions` in `LocalDeviceSettingsStorage` and Forward via `TauriGeminiAiProvider` (Including Fallback)

**Files:**
- Modify: `app/src/infrastructure/settings/LocalDeviceSettingsStorage.ts:1-106`
- Modify: `app/src/infrastructure/ai/TauriGeminiAiProvider.ts:23-132`
- Test: `app/src/infrastructure/settings/__tests__/LocalDeviceSettingsStorage.test.ts`
- Test: `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`

**Interfaces:**
- Consumes: `LocalDeviceSettings`, `OllamaRuntimeOptions`, `DEFAULT_OLLAMA_NUM_CTX`, `DEFAULT_OLLAMA_NUM_PREDICT` (Task 1); `OllamaInferenceOptions` (Task 1)
- Produces:
  - `BrowserLocalDeviceSettingsStorage` persisting/restoring `ollamaOptions?: OllamaRuntimeOptions` (backwards-compatible with legacy JSON without `ollamaOptions`, and degrading gracefully on corrupted `ollamaOptions` without wiping unrelated fields)
  - `RustGenerateContentRequest.ollamaOptions?: OllamaInferenceOptions` forwarded on primary `provider: 'ollama'` calls AND on Gemini 429/503 -> Ollama fallback calls

- [ ] **Step 1: Write failing tests for storage persistence/resilience and provider forwarding (primary + fallback + `numGpu: 0`)**

Add to `app/src/infrastructure/settings/__tests__/LocalDeviceSettingsStorage.test.ts`:

```ts
  it('persists and restores ollamaOptions including numGpu=0 and hydrates defaults for legacy payloads', () => {
    const settings = LocalDeviceSettings.createDefault('device-local');
    settings.updatePreferences({
      aiProvider: 'ollama',
      ollamaModel: 'llama3.2:3b',
      ollamaOptions: { numCtx: 8192, numPredict: 512, numThread: 4, numGpu: 0 },
    });
    settingsStorage.save(settings);

    const restored = settingsStorage.load('device-local');
    expect(restored.ollamaOptions).toEqual({
      numCtx: 8192,
      numPredict: 512,
      numThread: 4,
      numGpu: 0,
    });

    // Legacy JSON without ollamaOptions preserves existing fields and fills safe defaults
    backingStorage.setItem(
      LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        themeMode: 'dark',
        layoutDensity: 'compact',
        fontScalePercent: 110,
        readingFontFamily: 'inter',
        aiProvider: 'ollama',
        ollamaModel: 'phi3:mini',
      }),
    );
    const fromLegacy = settingsStorage.load('device-local');
    expect(fromLegacy.themeMode).toBe('dark');
    expect(fromLegacy.ollamaModel).toBe('phi3:mini');
    expect(fromLegacy.ollamaOptions).toEqual({ numCtx: 4096, numPredict: 1024 });

    // Corrupted ollamaOptions falls back to safe ollama defaults without losing theme/model
    backingStorage.setItem(
      LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        themeMode: 'dark',
        layoutDensity: 'compact',
        fontScalePercent: 110,
        readingFontFamily: 'inter',
        ollamaModel: 'phi3:mini',
        ollamaOptions: { numCtx: 12, numThread: 0 },
      }),
    );
    const fromCorruptOpts = settingsStorage.load('device-local');
    expect(fromCorruptOpts.themeMode).toBe('dark');
    expect(fromCorruptOpts.ollamaModel).toBe('phi3:mini');
    expect(fromCorruptOpts.ollamaOptions).toEqual({ numCtx: 4096, numPredict: 1024 });
  });
```

Add to `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`:

```ts
  it('forwards ollamaOptions (including numGpu=0) on primary Ollama and on Gemini 429 fallback', async () => {
    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce({ text: 'OK primary', modelId: 'llama3.2', toolCalls: [] })
      .mockRejectedValueOnce({ code: 'RateLimited', message: '429' })
      .mockResolvedValueOnce({ text: 'OK fallback', modelId: 'llama3.2', toolCalls: [] });

    const provider = new TauriGeminiAiProvider(invokeMock);
    const opts = { numCtx: 4096, numPredict: 512, numThread: 4, numGpu: 0 };

    await provider.generateWithTools('Pergunta 1', {
      provider: 'ollama',
      modelId: 'llama3.2',
      ollamaOptions: opts,
    });
    expect(invokeMock).toHaveBeenNthCalledWith(1, 'ai_generate_content', {
      request: expect.objectContaining({
        provider: 'ollama',
        ollamaOptions: opts,
      }),
    });

    await provider.generateWithTools('Pergunta 2', {
      provider: 'gemini',
      modelId: 'gemini-2.5-flash',
      fallbackToOllamaOnQuota: true,
      ollamaFallbackModel: 'llama3.2',
      ollamaOptions: opts,
    });
    expect(invokeMock).toHaveBeenNthCalledWith(3, 'ai_generate_content', {
      request: expect.objectContaining({
        provider: 'ollama',
        modelId: 'llama3.2',
        ollamaOptions: opts,
      }),
    });
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir app test -- src/infrastructure/settings/__tests__/LocalDeviceSettingsStorage.test.ts src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`
Expected: FAIL (`ollamaOptions` not persisted / not forwarded).

- [ ] **Step 3: Update `LocalDeviceSettingsStorage.ts` and `TauriGeminiAiProvider.ts`**

- In `app/src/infrastructure/settings/LocalDeviceSettingsStorage.ts`:
  - Add `ollamaOptions?: OllamaRuntimeOptions` to `PersistedDeviceSettingsPayload`.
  - In `load()`, sanitize `parsed.ollamaOptions` via `try { normalizeOllamaRuntimeOptions(parsed.ollamaOptions); } catch { createDefaultOllamaRuntimeOptions(); }` before constructing `LocalDeviceSettings`, so invalid `ollamaOptions` never discard valid theme/model settings.
  - In `save()`, include `ollamaOptions: settings.ollamaOptions`.
- In `app/src/infrastructure/ai/TauriGeminiAiProvider.ts`:
  - Add `readonly ollamaOptions?: OllamaInferenceOptions` to `RustGenerateContentRequest`.
  - Include `...(options?.ollamaOptions ? { ollamaOptions: { ...options.ollamaOptions } } : {})` when `provider === 'ollama'` (keep Gemini cloud requests clean without `ollamaOptions`) AND explicitly include `...(options?.ollamaOptions ? { ollamaOptions: { ...options.ollamaOptions } } : {})` in `fallbackRequest` when Gemini falls back to Ollama on 429/503.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --dir app test -- src/infrastructure/settings/__tests__/LocalDeviceSettingsStorage.test.ts src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/settings/LocalDeviceSettingsStorage.ts app/src/infrastructure/ai/TauriGeminiAiProvider.ts app/src/infrastructure/settings/__tests__/LocalDeviceSettingsStorage.test.ts app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts
git commit -m "feat(bc-05): persist ollamaOptions and forward them in TauriGeminiAiProvider primary and fallback flows"
```

---

### Task 4: Harden Local Ollama Agent Execution in `AiUseCases`, `OrchestratorAgent`, and `SpecialistAgents`

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:124-142`, `464-522`, `600-850`, `928-975`
- Modify: `app/src/application/ai/agents/OrchestratorAgent.ts:33-53`, `158-168`
- Modify: `app/src/application/ai/agents/SpecialistAgents.ts:6-31`, `59-77`, `135-140`
- Test: `app/src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts`

**Interfaces:**
- Consumes: `OllamaInferenceOptions` (`app/src/domain/ai/IAiRepositories.ts`), `DEFAULT_OLLAMA_NUM_CTX`, `DEFAULT_OLLAMA_NUM_PREDICT`
- Produces:
  - In `app/src/application/ai/AiUseCases.ts`:
    - `export const MAX_LOCAL_TOOL_CALL_ITERATIONS = 2;`
    - `export const MAX_LOCAL_HISTORY_TURNS = 6;`
    - `export const LOCAL_RAG_MAX_CHUNKS = 3;`
    - `export const LOCAL_RAG_MAX_EXCERPT_CHARS = 800;`
    - `export const LOCAL_TITLE_MAX_PREDICT_TOKENS = 64;`
    - `SendMessageInput.ollamaOptions?: OllamaInferenceOptions`
    - `AiApplicationService.dispatchToSpecialist` & `refineConversationTitleWithAi` accept `ollamaOptions?: OllamaInferenceOptions`
  - In `OrchestratorAgent.ts` & `SpecialistAgents.ts`:
    - `OrchestratorDispatchInput.ollamaOptions?: OllamaInferenceOptions`
    - `SpecialistAgentRequest.ollamaOptions?: OllamaInferenceOptions`
    - `OpenAnswerGradingInput.ollamaOptions?: OllamaInferenceOptions`

- [ ] **Step 1: Write failing resilience tests in `app/src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts`**

Create `app/src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import {
  AiApplicationService,
  LOCAL_RAG_MAX_CHUNKS,
  LOCAL_RAG_MAX_EXCERPT_CHARS,
  LOCAL_TITLE_MAX_PREDICT_TOKENS,
  MAX_LOCAL_HISTORY_TURNS,
  MAX_LOCAL_TOOL_CALL_ITERATIONS,
} from '../AiUseCases';
import {
  AiProviderGenerateOptions,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { InMemoryConversationRepository, InMemorySkillRepository } from '../../../infrastructure/repositories/ai/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';

describe('AiApplicationService — Ollama local resilience safeguards (Issue #69)', () => {
  function setup(aiProvider: IAiProviderPort) {
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(new InProcessEventBus(), [skillRepo, convRepo]);
    const toolExecutor = vi.fn().mockResolvedValue({ count: 0, references: [] });
    const app = new AiApplicationService(
      uow,
      skillRepo,
      convRepo,
      aiProvider,
      new HybridLogicalClock('dev-ollama'),
      undefined,
      toolExecutor,
    );
    return { app, convRepo, toolExecutor };
  }

  it('caps history to 6 turns, bounds RAG chunks/excerpts for default numCtx=4096, and forwards ollamaOptions', async () => {
    const captured: AiProviderGenerateOptions[] = [];
    const provider: IAiProviderPort = {
      generateResponse: vi.fn(),
      generateWithTools: vi.fn(async (_prompt, opts) => {
        if (opts) captured.push(opts);
        return { text: 'Explicação concisa.', toolCalls: [] };
      }),
    };
    const { app, convRepo } = setup(provider);
    const conv = await app.startConversation('conv-budget', 'Estudo');
    for (let i = 0; i < 10; i++) {
      conv.addMessage({ id: `m-${i}`, role: i % 2 === 0 ? 'user' : 'assistant', content: `Msg ${i}`, timestamp: new Date().toISOString() });
    }
    await convRepo.save(conv);

    const longExcerpt = 'A'.repeat(1500);
    await app.sendMessage({
      conversationId: 'conv-budget',
      userMessage: 'Resuma o tema',
      provider: 'ollama',
      modelId: 'llama3.2:3b',
      ollamaOptions: { numCtx: 4096, numPredict: 512, numThread: 4, numGpu: 0 },
      ragContext: Array.from({ length: 5 }, (_, i) => ({
        materialTitle: `Mat ${i}`,
        headingPath: `Cap ${i}`,
        excerpt: longExcerpt,
      })),
    });

    expect(captured).toHaveLength(1);
    expect(captured[0].history).toHaveLength(MAX_LOCAL_HISTORY_TURNS);
    expect(captured[0].ragContext).toHaveLength(LOCAL_RAG_MAX_CHUNKS);
    expect(captured[0].ragContext![0].excerpt.length).toBeLessThanOrEqual(LOCAL_RAG_MAX_EXCERPT_CHARS);
    expect(captured[0].ollamaOptions).toEqual({ numCtx: 4096, numPredict: 512, numThread: 4, numGpu: 0 });
  });

  it('breaks out of duplicate tool-call loops and enforces MAX_LOCAL_TOOL_CALL_ITERATIONS=2 for Ollama', async () => {
    const generateWithTools = vi.fn().mockResolvedValue({
      text: '',
      toolCalls: [{ name: 'search_documents', args: { query: 'controle difuso' } }],
    });
    const provider: IAiProviderPort = { generateResponse: vi.fn(), generateWithTools };
    const { app, toolExecutor } = setup(provider);
    await app.startConversation('conv-loop', 'Loop');

    const result = await app.sendMessage({
      conversationId: 'conv-loop',
      userMessage: 'Busque controle difuso',
      provider: 'ollama',
      modelId: 'phi3:mini',
    });

    expect(generateWithTools.mock.calls.length).toBeLessThanOrEqual(MAX_LOCAL_TOOL_CALL_ITERATIONS);
    expect(toolExecutor).toHaveBeenCalledTimes(1);
    expect(result.assistantReply.trim().length).toBeGreaterThan(0);
  });

  it('caps numPredict to 64 for Ollama title refinement and marks activity error clearly on timeout', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Direito Constitucional');
    const generateWithTools = vi.fn().mockRejectedValue(
      new Error(JSON.stringify({ code: 'Timeout', message: 'O Ollama local demorou mais do que o esperado.' })),
    );
    const { app } = setup({ generateResponse, generateWithTools });
    await app.startConversation('conv-timeout', 'Nova conversa');

    const steps: Array<{ status: string; label: string }> = [];
    await expect(
      app.sendMessage({
        conversationId: 'conv-timeout',
        userMessage: 'Explique tudo',
        provider: 'ollama',
        modelId: 'llama3.2:3b',
        onStep: (s) => steps.push({ status: s.status, label: s.label }),
      }),
    ).rejects.toThrow(/Timeout|demorou/i);
    expect(steps.some((s) => s.status === 'error' && /tempo limite|timeout|ollama/i.test(s.label))).toBe(true);

    await app.refineConversationTitleWithAi({
      conversationId: 'conv-timeout',
      firstUserMessage: 'Explique controle difuso',
      assistantReply: 'Controle difuso é...',
      provider: 'ollama',
      modelId: 'llama3.2:3b',
      ollamaOptions: { numCtx: 4096, numPredict: 2048 },
    });
    expect(generateResponse).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        provider: 'ollama',
        ollamaOptions: expect.objectContaining({ numPredict: LOCAL_TITLE_MAX_PREDICT_TOKENS }),
      }),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir app test -- src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts`
Expected: FAIL (`MAX_LOCAL_TOOL_CALL_ITERATIONS` not exported / safeguards missing).

- [ ] **Step 3: Implement local resilience safeguards and `ollamaOptions` forwarding**

- In `app/src/application/ai/AiUseCases.ts`:
  - Export the 5 local constants listed in `Produces`.
  - In `sendMessage`:
    - Detect `const isLocalOllama = input.provider === 'ollama'`.
    - Slice `history` to `isLocalOllama ? -MAX_LOCAL_HISTORY_TURNS : -12`.
    - When `isLocalOllama && input.ragContext` and `(input.ollamaOptions?.numCtx ?? 4096) <= 4096`, trim `ragContext` to `LOCAL_RAG_MAX_CHUNKS` items with `excerpt.slice(0, LOCAL_RAG_MAX_EXCERPT_CHARS)`.
    - Set `maxIterations = isLocalOllama ? MAX_LOCAL_TOOL_CALL_ITERATIONS : MAX_TOOL_CALL_ITERATIONS`.
    - Forward `...(input.ollamaOptions ? { ollamaOptions: input.ollamaOptions } : {})` to `generateWithTools` and `generateResponse`.
    - Track `previousToolSignature` (canonical JSON of `toolCalls.map(c => ({ name: c.name, args: c.args }))`): if `isLocalOllama && previousToolSignature === currentSignature`, break before re-executing duplicate tools and set a fallback `aiReply` if empty (`'O modelo local atingiu o limite de consultas repetidas. Tente reformular a pergunta ou aumentar num_ctx nas configurações avançadas do Ollama.'`).
    - In the `catch (err)` block of `generateWithTools`, detect timeout errors (`String(err)` containing `Timeout` / `demorou`) and emit `label: isLocalOllama ? 'Tempo limite excedido no Ollama local' : 'Erro ao consultar o modelo de IA'`.
  - In `refineConversationTitleWithAi`: accept `ollamaOptions?: OllamaInferenceOptions`; when `input.provider === 'ollama'`, forward `ollamaOptions: { ...input.ollamaOptions, numPredict: Math.min(input.ollamaOptions?.numPredict ?? 1024, LOCAL_TITLE_MAX_PREDICT_TOKENS) }`.
  - In `dispatchToSpecialist`, `OrchestratorAgent.ts`, and `SpecialistAgents.ts`: accept and forward `ollamaOptions`.

- [ ] **Step 4: Run AI tests to verify they pass**

Run: `pnpm --dir app test -- src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts src/application/ai/`
Expected: PASS (new + existing AI application tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/application/ai/agents/OrchestratorAgent.ts app/src/application/ai/agents/SpecialistAgents.ts app/src/application/ai/__tests__/AiUseCasesOllamaResilience.test.ts
git commit -m "fix(bc-05): bound context, tool iterations, duplicate loops, and title tokens for local Ollama models"
```

---

### Task 5: Wire Store Actions & Collapsed Advanced Ollama Settings UI (`createSupportingFlowsStore`, `AiProviderSettingsPanel`, `App.tsx`)

**Files:**
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:245-254`, `379-423`, `929-1008`, `1600-1698`
- Modify: `app/src/presentation/components/AiProviderSettingsPanel.tsx:44-183`
- Modify: `app/src/App.tsx:1518-1546`
- Test: `app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx`
- Test: `app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaOptions.test.ts`

**Interfaces:**
- Consumes: `OllamaRuntimeOptions`, `ResolvedOllamaRuntimeOptions`, `DEFAULT_OLLAMA_NUM_CTX`, `DEFAULT_OLLAMA_NUM_PREDICT`, bounds constants (Task 1); `AiApplicationService.sendMessage` / `refineConversationTitleWithAi` with `ollamaOptions` (Task 4)
- Produces:
  - In `SupportingFlowsState` (`createSupportingFlowsStore.ts`):
    - `setOllamaOptions: (partial: Partial<OllamaRuntimeOptions>) => void;`
    - `resetOllamaOptions: () => void;`
    - `TitleRefinementDispatchPlan.ollamaOptions?: ResolvedOllamaRuntimeOptions;`
  - In `AiProviderSettingsPanel.tsx`:
    - `export function parseOptionalOllamaInt(raw: string): number | undefined`
    - Optional props on `AiProviderSettingsPanelProps` (defaulted safely when omitted):
      - `readonly ollamaOptions?: ResolvedOllamaRuntimeOptions;`
      - `readonly onChangeOllamaOptions?: (partial: Partial<OllamaRuntimeOptions>) => void;`
      - `readonly onResetOllamaOptions?: () => void;`
    - Collapsed `<details id="ollama-advanced-settings">` with `<summary>Configurações avançadas do modelo local</summary>`, inputs `#ollama-num-ctx-input`, `#ollama-num-predict-input`, `#ollama-num-thread-input`, `#ollama-num-gpu-input`, and button `#ollama-reset-options-btn` (`"Restaurar padrões"`).

- [ ] **Step 1: Write failing UI and store tests**

Create `app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaOptions.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { BrowserLocalDeviceSettingsStorage, StorageLike } from '../../../infrastructure/settings/LocalDeviceSettingsStorage';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

class MemoryStorage implements StorageLike {
  private readonly data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

describe('SupportingFlowsStore — Ollama runtime options persistence & dispatch (Issue #69)', () => {
  it('updates, preserves across unrelated setting mutations, forwards to sendMessage, and resets ollamaOptions', async () => {
    const storage = new BrowserLocalDeviceSettingsStorage(new MemoryStorage());
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-69' });
    const sendSpy = vi.spyOn(root.aiApp, 'sendMessage').mockResolvedValue({
      assistantReply: 'OK',
      spoilerProtectionActive: false,
      stagedOperations: [],
    });

    const store = createSupportingFlowsStore(root, storage);
    store.getState().setAiProvider('ollama');
    store.getState().setOllamaModel('llama3.2:3b');
    store.getState().setOllamaOptions({ numCtx: 8192, numPredict: 512, numThread: 4, numGpu: 0 });

    // Unrelated updates MUST NOT wipe ollamaOptions
    store.getState().setOllamaBaseUrl('http://127.0.0.1:11434');
    store.getState().setOllamaFallbackOnQuota(true);
    store.getState().updateAccessibilityPreferences({ themeMode: 'dark' });

    expect(store.getState().deviceSettings.ollamaOptions).toEqual({
      numCtx: 8192,
      numPredict: 512,
      numThread: 4,
      numGpu: 0,
    });

    await store.getState().sendAiMessage('Explique ato administrativo');
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'ollama',
        ollamaOptions: { numCtx: 8192, numPredict: 512, numThread: 4, numGpu: 0 },
      }),
    );

    store.getState().resetOllamaOptions();
    expect(store.getState().deviceSettings.ollamaOptions).toEqual({
      numCtx: 4096,
      numPredict: 1024,
    });
  });
});
```

Add to `app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx`:

```tsx
describe('AiProviderSettingsPanel — Advanced Ollama Limits (#69)', () => {
  it('renders collapsed advanced section in Ollama and Gemini+fallback states, hides it in Gemini without fallback, and preserves numGpu=0', () => {
    const ollamaHtml = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'llama3.2:3b',
          ollamaOptions: { numCtx: 4096, numPredict: 1024, numThread: 4, numGpu: 0 },
        })}
      />,
    );
    expect(ollamaHtml).toContain('id="ollama-advanced-settings"');
    expect(ollamaHtml).not.toMatch(/id="ollama-advanced-settings"[^>]*open/);
    expect(ollamaHtml).toContain('Configurações avançadas do modelo local');
    expect(ollamaHtml).toContain('id="ollama-num-ctx-input"');
    expect(ollamaHtml).toContain('id="ollama-num-predict-input"');
    expect(ollamaHtml).toContain('id="ollama-num-thread-input"');
    expect(ollamaHtml).toMatch(/id="ollama-num-gpu-input"[^>]*value="0"/);
    expect(ollamaHtml).toContain('id="ollama-reset-options-btn"');
    expect(ollamaHtml).toContain('Restaurar padrões');

    const geminiNoFallbackHtml = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({ aiProvider: 'gemini', ollamaFallbackOnQuota: false })}
      />,
    );
    expect(geminiNoFallbackHtml).not.toContain('id="ollama-advanced-settings"');
  });

  it('parseOptionalOllamaInt handles blank, non-numeric, and zero cleanly', () => {
    expect(parseOptionalOllamaInt('')).toBeUndefined();
    expect(parseOptionalOllamaInt('   ')).toBeUndefined();
    expect(parseOptionalOllamaInt('abc')).toBeUndefined();
    expect(parseOptionalOllamaInt('0')).toBe(0);
    expect(parseOptionalOllamaInt('4096')).toBe(4096);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir app test -- src/presentation/stores/__tests__/SupportingFlowsStoreOllamaOptions.test.ts src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx`
Expected: FAIL (`setOllamaOptions` / `resetOllamaOptions` / `parseOptionalOllamaInt` / `#ollama-advanced-settings` not found).

- [ ] **Step 3: Implement store helper/actions, `AiProviderSettingsPanel` collapsed advanced section, and `App.tsx` wiring**

- In `app/src/presentation/stores/createSupportingFlowsStore.ts`:
  - Add a private helper `cloneDeviceSettingsWith(current: LocalDeviceSettings, patch: Partial<LocalDeviceSettingsProps>): LocalDeviceSettings` that copies ALL fields (including `ollamaOptions: current.ollamaOptions`), and use it in `setAiProvider`, `setOllamaBaseUrl`, `setOllamaModel`, `setOllamaFallbackOnQuota`, `setOllamaOptions`, and `resetOllamaOptions` so no field is ever dropped.
  - Implement `setOllamaOptions(partial)` merging with `current.ollamaOptions` (catching invalid out-of-range domain exceptions into `ollamaError` instead of crashing the UI) and `resetOllamaOptions()` resetting to `createDefaultOllamaRuntimeOptions()` and clearing `ollamaError`.
  - Pass `ollamaOptions: currentSettings.ollamaOptions` to `root.aiApp.sendMessage(...)` and include `ollamaOptions` in `resolveTitleRefinementDispatch` / `refineConversationTitleWithAi(...)`.
- In `app/src/presentation/components/AiProviderSettingsPanel.tsx`:
  - Export `parseOptionalOllamaInt(raw: string): number | undefined` (returns `undefined` for blank/non-finite/non-integer strings, returns integer including `0`).
  - Add collapsed `<details id="ollama-advanced-settings" className="md:col-span-2 rounded-lg border p-3">` inside `renderOllamaFields()` with `<summary>Configurações avançadas do modelo local</summary>`, a brief explanation that safe defaults (`num_ctx=4096`, `num_predict=1024`, threads/GPU automáticos) are applied automatically, the 4 numeric inputs (`#ollama-num-ctx-input`, `#ollama-num-predict-input`, `#ollama-num-thread-input`, `#ollama-num-gpu-input` — rendering `value={ollamaOptions.numGpu ?? ''}` so `0` renders `"0"` and `undefined` renders `""`), and `#ollama-reset-options-btn` (`"Restaurar padrões"`).
- In `app/src/App.tsx`:
  - Pass `ollamaOptions={deviceSettings.ollamaOptions}`, `onChangeOllamaOptions={(opts) => supportingStore.getState().setOllamaOptions(opts)}`, and `onResetOllamaOptions={() => supportingStore.getState().resetOllamaOptions()}` to `<AiProviderSettingsPanel />`.
- In `app/src/presentation/features/ai/__tests__/` (verify `toFriendlyAiError` preserves the new Ollama timeout message containing `Sync & Ajustes` and `Ollama`).

- [ ] **Step 4: Run full frontend and Rust test suites + typecheck**

Run:
- `pnpm --dir app test`
- `pnpm --dir app build`
- `cargo test --manifest-path app/src-tauri/Cargo.toml`
Expected: ALL PASS with zero TypeScript, Vitest, or Cargo failures.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/components/AiProviderSettingsPanel.tsx app/src/App.tsx app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaOptions.test.ts
git commit -m "feat(bc-05): expose collapsed advanced Ollama limits panel and wire store persistence"
```
