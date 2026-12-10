# Issue #71 — Aviso na UI para Modelos Ollama sem Suporte a Ferramentas (`tools`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detectar via `POST /api/show` no backend Rust quais modelos locais do Ollama suportam `tools`, propagar `capabilities`/`supportsTools` pela store com hidratação silenciosa quando Ollama/fallback estiver ativo, e exibir um aviso acessível (ícone SVG `warning-triangle` + popover interativo) em `AiProviderSettingsPanel` e `TutorChatPanel` apenas quando `supportsTools === false`.

**Architecture:** Enriquecemos `OllamaModelInfo` em `app/src-tauri/src/ai/ollama_chat.rs` consultando `POST /api/show` com degradação graciosa após `GET /api/tags`, propagamos `OllamaModelDescriptor` e um modo `silent` de hidratação no `SupportingFlowsStore` (com guarda de sequência contra race conditions), e extraímos um componente acessível reutilizável `OllamaToolsWarningPopover` consumido tanto em `AiProviderSettingsPanel` (modo Ollama e fallback 429/503) quanto no cabeçalho do `TutorChatPanel`.

**Tech Stack:** Rust (`reqwest`, `serde`, `tokio`), Tauri 2 IPC, TypeScript Strict (`~6.0.3`), React 19, Zustand 5, Tailwind CSS 4 + CSS Custom Properties (`tokens.css`), Vitest 5 (Node environment + `renderToStaticMarkup`), `cargo test`.

**Spec:** GitHub Issue #71 (`[FEATURE]: Exibir aviso na UI quando modelo Ollama não suportar ferramentas (tools)`), `docs/StudyApp/architecture/arquitetura-ia-skills.md` (`BC-05`, `AI-05`, `AI-11`), `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md` (`DA-03`, `DA-06`), `docs/StudyApp/architecture/seguranca-observabilidade-ui.md` (`RF-128..RF-132`, WCAG AAA).

**Execution Wave Note:** Executar como **Wave 1** (antes da Issue #70). Ambos os planos alteram `ollama_chat.rs`, `TauriGeminiAiProvider.ts`, `createSupportingFlowsStore.ts`, `TutorChatPanel.tsx` e `App.tsx`; concluir #71 primeiro elimina conflitos de merge.

## Global Constraints

- **Domínio Puro (`app/src/domain/`):** zero frameworks, zero I/O; este plano não precisa modificar `app/src/domain/`.
- **Segurança SSRF Loopback (Ollama):** `validate_ollama_base_url` aceita apenas `http://` ou `https://` em `localhost`, `127.0.0.1`, `::1` ou `[::1]`, com `redirect::Policy::none()`.
- **IPC Tipado sem `panic!`:** todos os comandos Tauri retornam `Result<T, AiCommandError>` estruturado (`camelCase`).
- **Tripla Codificação Semântica e Temas (`tokens.css`):** suportar `light`, `dark` e `high_contrast` (WCAG AAA >= 7:1) usando exclusivamente tokens CSS (`--status-warning`, `--bg-surface`, `--bg-elevated`, `--text-primary`, `--text-secondary`, `--border-subtle`) e ícone SVG vetorial `warning-triangle`; **zero emojis estruturais**.
- **Sem falso aviso (`supportsTools`):** exibir aviso exclusivamente quando `supportsTools === false`. Quando `supportsTools` for `true`, `null` ou `undefined` (Ollama antigo sem campo `capabilities`, falha parcial de `/api/show`, modelo salvo ausente da lista ou Ollama offline), nenhum aviso é exibido.
- **Ambiente de Testes Frontend:** Vitest roda com `environment: "node"` (sem `@testing-library/react`/jsdom); testes de componente usam `renderToStaticMarkup` + helpers puros exportados para lógica de teclado/popover/estado.
- **Git Workflow:** trabalhar exclusivamente em branch de trabalho (ex.: `feat/issue-71-ollama-tools-warning` ou worktree isolado), nunca diretamente em `dev` ou `main`.

## Review Focus

1. **Modelo salvo sem tag explícita (`"gemma3"` vs `"gemma3:latest"`) ou ausente da lista:** `resolveOllamaModelSupportsTools` deve tentar match exato primeiro, depois `<id>:latest` quando o valor salvo não contém `:`, e retornar `null` (sem falso aviso) quando não encontrado — coberto em **Task 2**.
2. **Ollama antigo (< 0.6.4) omitindo `capabilities` ou retornando `"capabilities": null`:** `parse_ollama_show_capabilities` deve retornar `(None, None)` para nunca disparar falso positivo — coberto em **Task 1**.
3. **Falha parcial de `POST /api/show` ou Ollama caindo no meio da listagem:** erro HTTP/JSON em um modelo deixa apenas aquele modelo com `supports_tools: None` sem abortar `/api/tags`; erro `AiErrorCode::Network` interrompe o loop de enriquecimento imediatamente mantendo os modelos já listados — coberto em **Task 1**.
4. **Race condition e spam de rede ao digitar `ollamaBaseUrl`:** `setOllamaBaseUrl` limpa `ollamaModels` desatualizados quando a URL muda, `refreshOllamaModels` descarta respostas fora de ordem via contador sequencial (`ollamaModelsRequestSeq`), e `App.tsx` usa debounce de 350ms na hidratação silenciosa — coberto em **Task 2** e **Task 3**.
5. **Interação Desktop + Mobile/Android e acessibilidade de teclado/ARIA:** o popover abre por hover, foco de teclado e clique/toque (`hovered || focused || pinnedByClick`), fecha em `Escape` ou clique fora do container, expõe `aria-expanded`, `aria-controls`, `aria-describedby` e `role="tooltip"`, sem emojis estruturais — coberto em **Task 3**.

---

## File Structure

| Arquivo | Ação | Responsabilidade única |
|---|---|---|
| `app/src-tauri/src/ai/ollama_chat.rs` | Modify | Estender `OllamaModelInfo` com `capabilities`/`supports_tools`, adicionar `build_ollama_show_url`, `parse_ollama_show_capabilities`, `OllamaTagsTransport::fetch_show`, `OllamaChatClient::fetch_show` (`POST /api/show`, timeout 5s) e enriquecimento gracioso em `list_ollama_models_with_transport`. |
| `app/src/infrastructure/ai/TauriGeminiAiProvider.ts` | Modify | Estender `OllamaModelDescriptor` com `capabilities?: ReadonlyArray<string>` e `supportsTools?: boolean \| null`; exportar helper puro `resolveOllamaModelSupportsTools`. |
| `app/src/presentation/stores/createSupportingFlowsStore.ts` | Modify | Suportar `refreshOllamaModels(options?: { silent?: boolean })` com guarda de sequência e injeção opcional de `listOllamaModelsFn`; limpar `ollamaModels` ao alterar `ollamaBaseUrl`. |
| `app/src/presentation/components/OllamaToolsWarningPopover.tsx` | Create | Componente acessível reutilizável (`warning-triangle` SVG + `--status-warning` + popover hover/focus/click/touch + `Escape`/clique fora) e helpers puros testáveis (`formatOllamaModelOptionLabel`, `resolveWarningPopoverOpenState`, `shouldCloseWarningPopoverOnKeyDown`, `shouldCloseWarningPopoverOnOutsideTarget`). |
| `app/src/presentation/components/AiProviderSettingsPanel.tsx` | Modify | Estender `AiModelOption` com `supportsTools?`; sinalizar modelos sem `tools` no `<select>` e exibir `OllamaToolsWarningPopover` ao lado do seletor quando `supportsTools === false` (modo Ollama e fallback 429/503). |
| `app/src/presentation/components/TutorChatPanel.tsx` | Modify | Aceitar `ollamaModel?` e `ollamaModelSupportsTools?`; exibir `OllamaToolsWarningPopover` em variante compacta no cabeçalho do chat quando `aiProvider === 'ollama'` e `ollamaModelSupportsTools === false`. |
| `app/src/App.tsx` | Modify | Passar `ollamaModel` e `ollamaModelSupportsTools` ao `TutorChatPanel`; adicionar `useEffect` com debounce (350ms na edição de URL, imediato no mount/troca de provedor) chamando `refreshOllamaModels({ silent: true })` quando `isTauriRuntime()` e Ollama/fallback ativo. |
| `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts` | Modify | Testar propagação de `capabilities`/`supportsTools` em `listOllamaModels` e resolução de tag `:latest`/ausente em `resolveOllamaModelSupportsTools`. |
| `app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts` | Create | Testar `refreshOllamaModels` normal e `{ silent: true }`, Ollama offline sem erro bloqueante, preservação de `ollamaModel` no modo silencioso, limpeza ao trocar `ollamaBaseUrl` e descarte de resposta stale fora de ordem. |
| `app/src/presentation/components/__tests__/OllamaToolsWarningPopover.test.tsx` | Create | Testar helpers de estado/teclado/clique fora, formatação de `<option>`, atributos ARIA (`aria-expanded`, `role="tooltip"`), variantes inline/compacta, ausência de emojis e uso de `--status-warning`. |
| `app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx` | Modify | Testar exibição do aviso no modo Ollama e fallback quando `supportsTools === false`, sinalização no `<select>` e ausência de falso aviso para `true`/`null`/`undefined`/modelo salvo ausente. |
| `app/src/presentation/components/__tests__/TutorChatPanel.test.tsx` | Modify | Testar exibição do indicador compacto quando `aiProvider === 'ollama'` e `ollamaModelSupportsTools === false`, e ocultação para `gemini`, `true` ou `null`. |

---

### Task 1: Backend Rust — Consultar `POST /api/show` e preencher `capabilities` e `supportsTools`

**Files:**
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:11-75`
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:111-116`
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:463-502`
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:589-635`
- Modify: `app/src-tauri/src/ai/ollama_chat.rs:683-717`
- Test: `app/src-tauri/src/ai/ollama_chat.rs:944-976`

**Interfaces:**
- Consumes: `validate_ollama_base_url(base_url: Option<&str>) -> Result<String, AiCommandError>`, `map_ollama_http_error(status, raw_body) -> AiCommandError`, `OllamaChatClient`
- Produces:
  - `pub const OLLAMA_SHOW_TIMEOUT_SECS: u64 = 5;`
  - `OllamaModelInfo` com campos adicionais `pub capabilities: Option<Vec<String>>` (`#[serde(default, skip_serializing_if = "Option::is_none")]`) e `pub supports_tools: Option<bool>` (`#[serde(default)]`)
  - `pub fn build_ollama_show_url(base_url: Option<&str>) -> Result<String, AiCommandError>`
  - `pub fn parse_ollama_show_capabilities(json_str: &str) -> (Option<Vec<String>>, Option<bool>)`
  - `OllamaTagsTransport::fetch_show<'a>(&'a self, url: &'a str, model_name: &'a str) -> TagsFuture<'a>` (com implementação padrão `Ok("{}".to_string())` para compatibilidade)

- [ ] **Step 1: Write the failing unit tests in `app/src-tauri/src/ai/ollama_chat.rs`**

Adicionar ao módulo `#[cfg(test)] mod tests` em `app/src-tauri/src/ai/ollama_chat.rs` um mock com mapa de respostas por modelo para `fetch_show` e os testes abaixo:

```rust
    #[test]
    fn parse_ollama_show_capabilities_distinguishes_tools_no_tools_and_missing() {
        let (caps_yes, sup_yes) =
            parse_ollama_show_capabilities(r#"{"capabilities":["completion","Tools","vision"]}"#);
        assert_eq!(
            caps_yes,
            Some(vec!["completion".into(), "Tools".into(), "vision".into()])
        );
        assert_eq!(sup_yes, Some(true));

        let (caps_no, sup_no) =
            parse_ollama_show_capabilities(r#"{"capabilities":["completion","vision"]}"#);
        assert_eq!(caps_no, Some(vec!["completion".into(), "vision".into()]));
        assert_eq!(sup_no, Some(false));

        let (caps_empty, sup_empty) = parse_ollama_show_capabilities(r#"{"capabilities":[]}"#);
        assert_eq!(caps_empty, Some(vec![]));
        assert_eq!(sup_empty, Some(false));

        assert_eq!(parse_ollama_show_capabilities(r#"{"license":"MIT"}"#), (None, None));
        assert_eq!(parse_ollama_show_capabilities(r#"{"capabilities":null}"#), (None, None));
        assert_eq!(parse_ollama_show_capabilities("not-json"), (None, None));
    }

    #[test]
    fn list_ollama_models_enriches_capabilities_and_degrades_gracefully_on_show_errors() {
        run_async(async {
            // MockTagsAndShowTransport retorna 4 modelos no /api/tags:
            // - qwen2.5:7b -> {"capabilities":["completion","tools"]} => supports_tools: Some(true)
            // - gemma3:4b  -> {"capabilities":["completion","vision"]} => supports_tools: Some(false)
            // - legacy:1b  -> {"details":{"family":"llama"}} (sem capabilities) => supports_tools: None
            // - broken:1b  -> Err(BadRequest) => supports_tools: None sem falhar a listagem
            let models = list_ollama_models_with_transport(None, &mock_transport)
                .await
                .expect("should still succeed on partial /api/show failure");
            assert_eq!(models.len(), 4);
            assert_eq!(models[0].supports_tools, Some(true));
            assert_eq!(models[1].supports_tools, Some(false));
            assert_eq!(models[2].supports_tools, None);
            assert_eq!(models[3].supports_tools, None);

            // Verifica serialização JSON camelCase com supportsTools: false / true / null
            let json_val = serde_json::to_value(&models[1]).expect("serialize");
            assert_eq!(json_val["supportsTools"], false);
            assert_eq!(json_val["capabilities"], json!(["completion", "vision"]));
            let json_null = serde_json::to_value(&models[2]).expect("serialize");
            assert!(json_null["supportsTools"].is_null());
            assert!(json_null.get("capabilities").is_none());
        });
    }

    #[test]
    fn list_ollama_models_short_circuits_show_loop_on_network_error_and_validates_show_url() {
        assert_eq!(
            build_ollama_show_url(Some("http://127.0.0.1:11434/")).unwrap(),
            "http://127.0.0.1:11434/api/show"
        );
        assert!(build_ollama_show_url(Some("http://169.254.169.254:11434")).is_err());

        run_async(async {
            // 3 modelos no /api/tags; primeiro /api/show retorna AiErrorCode::Network.
            // Deve encerrar o loop após 1 chamada a fetch_show e retornar os 3 modelos com supports_tools: None.
            let models = list_ollama_models_with_transport(None, &network_fail_transport)
                .await
                .expect("tags list must still be returned");
            assert_eq!(models.len(), 3);
            assert!(models.iter().all(|m| m.supports_tools.is_none()));
            assert_eq!(network_fail_transport.show_calls(), 1);
        });
    }
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `app/src-tauri`): `cargo test ollama_chat::tests -- --nocapture`
Expected: FAIL com erros de compilação (`parse_ollama_show_capabilities`, `build_ollama_show_url`, campo `supports_tools` inexistentes).

- [ ] **Step 3: Implement `/api/show` inspection and graceful degradation in `app/src-tauri/src/ai/ollama_chat.rs`**

1. Definir `pub const OLLAMA_SHOW_TIMEOUT_SECS: u64 = 5;` junto às constantes no topo de `ollama_chat.rs`.
2. Adicionar `capabilities` e `supports_tools` a `OllamaModelInfo` (inicializando ambos como `None` em `parse_ollama_tags_response`).
3. Implementar `pub fn build_ollama_show_url(base_url: Option<&str>) -> Result<String, AiCommandError>` delegando a `validate_ollama_base_url(base_url)?` e retornando `format!("{}/api/show", base)`.
4. Implementar `pub fn parse_ollama_show_capabilities(json_str: &str) -> (Option<Vec<String>>, Option<bool>)`: deserializar `RawOllamaShowResponse { capabilities: Option<Vec<String>> }`, sanitizar strings com `trim()` descartando vazias, calcular `supports_tools = Some(caps.iter().any(|c| c.eq_ignore_ascii_case("tools")))` quando `capabilities` for `Some(caps)`, ou `(None, None)` se ausente/nulo/inválido.
5. Adicionar `fn fetch_show<'a>(&'a self, url: &'a str, model_name: &'a str) -> TagsFuture<'a>` em `OllamaTagsTransport` com default retornando `Ok("{}".to_string())`.
6. Implementar `fetch_show` em `impl OllamaTagsTransport for OllamaChatClient`: `self.tags_client.post(url).timeout(Duration::from_secs(OLLAMA_SHOW_TIMEOUT_SECS)).json(&json!({ "model": model_name })).send().await`, mapeando timeout/rede/HTTP com `map_ollama_http_error`.
7. Atualizar `list_ollama_models_with_transport`: após `parse_ollama_tags_response`, calcular `show_url = build_ollama_show_url(base_url)?` e iterar `for model in &mut models`:
   - `Ok(show_body)` -> `(model.capabilities, model.supports_tools) = parse_ollama_show_capabilities(&show_body);`
   - `Err(err)` se `err.code == AiErrorCode::Network` -> logar `eprintln!` e `break;` (evita esperar múltiplos timeouts se o serviço caiu).
   - `Err(err)` nos demais casos -> logar `eprintln!` e continuar (deixa `capabilities: None, supports_tools: None`).

- [ ] **Step 4: Run Rust tests to verify they pass**

Run (from `app/src-tauri`): `cargo test ollama_chat::tests -- --nocapture`
Expected: PASS (todos os testes de `ollama_chat::tests`, novos e antigos, verdes).

- [ ] **Step 5: Commit**

```powershell
git add app/src-tauri/src/ai/ollama_chat.rs
git commit -m "feat(bc-05): enrich Ollama models with /api/show capabilities and supportsTools"
```

---

### Task 2: Infraestrutura e Store — Propagar `supportsTools` e Hidratação Silenciosa

**Files:**
- Modify: `app/src/infrastructure/ai/TauriGeminiAiProvider.ts:15-22`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:247-257,446-455,1671-1792`
- Test: `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`
- Test (Create): `app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts`

**Interfaces:**
- Consumes: Tauri IPC `ai_list_ollama_models` retornando `OllamaModelInfo[]` com `capabilities?: string[]` e `supportsTools?: boolean | null`.
- Produces:
  - `OllamaModelDescriptor` em `TauriGeminiAiProvider.ts` com `readonly capabilities?: ReadonlyArray<string>; readonly supportsTools?: boolean | null;`
  - `export function resolveOllamaModelSupportsTools(models: ReadonlyArray<Pick<OllamaModelDescriptor, 'id' | 'supportsTools'>>, selectedModelId: string): boolean | null` em `TauriGeminiAiProvider.ts`
  - `refreshOllamaModels: (options?: { silent?: boolean }) => Promise<void>` em `SupportingFlowsState`
  - Parâmetro opcional `listOllamaModelsFn?: (baseUrl?: string) => Promise<OllamaModelDescriptor[]>` no final da assinatura de `createSupportingFlowsStore` (default `listOllamaModels`)

- [ ] **Step 1: Write the failing tests in `TauriOllamaProvider.test.ts` and `SupportingFlowsStoreOllamaCapabilities.test.ts`**

1. Em `app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts`, adicionar testes:

```ts
describe('OllamaModelDescriptor & resolveOllamaModelSupportsTools (Issue #71)', () => {
  it('propagates capabilities and supportsTools from ai_list_ollama_models', async () => {
    const invokeMock = vi.fn().mockResolvedValue([
      {
        id: 'gemma3:4b',
        name: 'gemma3:4b',
        displayName: 'gemma3:4b (4B)',
        sizeBytes: 3000000000,
        parameterSize: '4B',
        family: 'gemma3',
        capabilities: ['completion', 'vision'],
        supportsTools: false,
      },
      {
        id: 'qwen2.5:7b',
        name: 'qwen2.5:7b',
        displayName: 'qwen2.5:7b (7B)',
        sizeBytes: 4700000000,
        parameterSize: '7B',
        family: 'qwen2',
        capabilities: ['completion', 'tools'],
        supportsTools: true,
      },
    ]);

    const models = await listOllamaModels('http://localhost:11434', invokeMock);
    expect(models[0].supportsTools).toBe(false);
    expect(models[0].capabilities).toEqual(['completion', 'vision']);
    expect(models[1].supportsTools).toBe(true);
  });

  it('resolves exact match, untagged :latest fallback, indeterminate null, and absent model', () => {
    const models = [
      { id: 'gemma3:4b', supportsTools: false },
      { id: 'gemma3:latest', supportsTools: false },
      { id: 'qwen2.5:7b', supportsTools: true },
      { id: 'legacy:1b', supportsTools: null },
    ];

    expect(resolveOllamaModelSupportsTools(models, 'gemma3:4b')).toBe(false);
    expect(resolveOllamaModelSupportsTools(models, 'gemma3')).toBe(false);
    expect(resolveOllamaModelSupportsTools(models, 'qwen2.5:7b')).toBe(true);
    expect(resolveOllamaModelSupportsTools(models, 'legacy:1b')).toBeNull();
    expect(resolveOllamaModelSupportsTools(models, 'custom-absent:1b')).toBeNull();
    expect(resolveOllamaModelSupportsTools(models, '   ')).toBeNull();
  });
});
```

2. Criar `app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts` testando:
   - `refreshOllamaModels({ silent: true })` popula `ollamaModels` com `supportsTools` sem sobrescrever `ollamaModel` quando vazio;
   - `refreshOllamaModels({ silent: true })` com Ollama offline (promise rejeitada) **não** define `ollamaError` e não lança exceção;
   - `refreshOllamaModels()` (não-silencioso) com Ollama offline define `ollamaError` amigável e limpa `ollamaModels`;
   - `setOllamaBaseUrl` limpa `ollamaModels` desatualizados quando o endereço normalizado muda;
   - Resposta lenta fora de ordem (1a chamada resolve depois da 2a) é descartada pela guarda sequencial.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `app`): `pnpm test -- src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts`
Expected: FAIL (`resolveOllamaModelSupportsTools` não exportado; `refreshOllamaModels` não aceita `{ silent: true }` nem injeção `listOllamaModelsFn`).

- [ ] **Step 3: Implement descriptor, resolver, and store silent hydration**

1. Em `app/src/infrastructure/ai/TauriGeminiAiProvider.ts`:
   - Adicionar `readonly capabilities?: ReadonlyArray<string>;` e `readonly supportsTools?: boolean | null;` a `OllamaModelDescriptor`.
   - Exportar `resolveOllamaModelSupportsTools(models, selectedModelId)`: fazer `const trimmed = selectedModelId.trim();`, retornar `null` se vazio; procurar `m.id === trimmed`; se não encontrar e `!trimmed.includes(':')`, procurar `m.id === `${trimmed}:latest``; retornar `matched?.supportsTools ?? null`.
2. Em `app/src/presentation/stores/createSupportingFlowsStore.ts`:
   - Adicionar 6o parâmetro opcional `listOllamaModelsFn: (baseUrl?: string) => Promise<OllamaModelDescriptor[]> = listOllamaModels` em `createSupportingFlowsStore`.
   - Declarar `let ollamaModelsRequestSeq = 0;` no closure do store.
   - Em `setOllamaBaseUrl`: se `baseUrl.trim() !== current.ollamaBaseUrl.trim()`, também resetar `ollamaModels: []`.
   - Atualizar `refreshOllamaModels: async (options) => { ... }`:
     - Incrementar `const reqSeq = ++ollamaModelsRequestSeq;`
     - `const silent = Boolean(options?.silent);`
     - Se `!silent`, `set({ isLoadingOllamaModels: true, ollamaError: null });`; se `silent`, `set({ isLoadingOllamaModels: true });` (sem piscar/forçar erro).
     - Chamar `await listOllamaModelsFn(get().deviceSettings.ollamaBaseUrl)`.
     - Se `reqSeq !== ollamaModelsRequestSeq`, retornar imediatamente sem alterar estado.
     - Em sucesso: `set({ ollamaModels: models, ollamaError: null })`; se `!silent && !currentModel && models.length > 0`, chamar `get().setOllamaModel(models[0].id)`.
     - Em erro: se `reqSeq !== ollamaModelsRequestSeq`, retornar; se `!silent`, `set({ ollamaModels: [], ollamaError: toFriendlyAiError(err) })`; se `silent`, manter `ollamaError` inalterado (sem erro bloqueante).
     - Em `finally`: se `reqSeq === ollamaModelsRequestSeq`, `set({ isLoadingOllamaModels: false })`.

- [ ] **Step 4: Run tests to verify they pass**

Run (from `app`): `pnpm test -- src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts src/presentation/stores/__tests__/SupportingFlowsStoreOllamaOptions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/ai/TauriGeminiAiProvider.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/infrastructure/ai/__tests__/TauriOllamaProvider.test.ts app/src/presentation/stores/__tests__/SupportingFlowsStoreOllamaCapabilities.test.ts
git commit -m "feat(bc-05): propagate Ollama supportsTools and add silent capability hydration"
```

---

### Task 3: UI Acessível (`OllamaToolsWarningPopover`, `AiProviderSettingsPanel`, `TutorChatPanel`, `App`)

**Files:**
- Create: `app/src/presentation/components/OllamaToolsWarningPopover.tsx`
- Modify: `app/src/presentation/components/AiProviderSettingsPanel.tsx:26-30,134-212`
- Modify: `app/src/presentation/components/TutorChatPanel.tsx:27-53,196-225,359-385`
- Modify: `app/src/App.tsx:259-282,1140-1185`
- Test (Create): `app/src/presentation/components/__tests__/OllamaToolsWarningPopover.test.tsx`
- Test (Modify): `app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx`
- Test (Modify): `app/src/presentation/components/__tests__/TutorChatPanel.test.tsx`

**Interfaces:**
- Consumes: `resolveOllamaModelSupportsTools` (`TauriGeminiAiProvider.ts`), `isTauriRuntime` (`CompositionRoot.ts`), tokens CSS `--status-warning`, `--bg-surface`, `--text-primary`, `--text-secondary`, `--border-subtle`.
- Produces:
  - `OllamaToolsWarningPopover(props: { readonly modelName?: string; readonly compact?: boolean; readonly defaultOpen?: boolean; readonly onOpenSettings?: () => void }): React.ReactElement`
  - `formatOllamaModelOptionLabel(model: { readonly displayName: string; readonly supportsTools?: boolean | null }): string`
  - `resolveWarningPopoverOpenState(state: { readonly hovered: boolean; readonly focused: boolean; readonly pinnedByClick: boolean }): boolean`
  - `shouldCloseWarningPopoverOnKeyDown(key: string): boolean`
  - `shouldCloseWarningPopoverOnOutsideTarget(container: { contains: (node: Node | null) => boolean } | null, target: Node | null): boolean`
  - `AiModelOption` em `AiProviderSettingsPanel.tsx` com `readonly supportsTools?: boolean | null;` e `readonly capabilities?: ReadonlyArray<string>;`
  - `TutorChatPanelProps` com `readonly ollamaModel?: string;` e `readonly ollamaModelSupportsTools?: boolean | null;`

- [ ] **Step 1: Write the failing component and helper tests**

1. Criar `app/src/presentation/components/__tests__/OllamaToolsWarningPopover.test.tsx`:
   - Testar `formatOllamaModelOptionLabel`: retorna `"gemma3:4b (4B) (sem suporte a ferramentas)"` quando `supportsTools === false`, e retorna `displayName` inalterado para `true`, `null` e `undefined`.
   - Testar `resolveWarningPopoverOpenState`: `true` se qualquer um de `hovered`, `focused` ou `pinnedByClick` for `true`; `false` se todos `false`.
   - Testar `shouldCloseWarningPopoverOnKeyDown('Escape') === true` e `'Enter' === false`; testar `shouldCloseWarningPopoverOnOutsideTarget`.
   - Renderizar `<OllamaToolsWarningPopover modelName="gemma3:4b" />` (fechado): contém `aria-expanded="false"`, `Modelo sem suporte a ferramentas`, `var(--status-warning)`, SVG `path` do `warning-triangle`, não contém `role="tooltip"` e não contém emojis (`⚠️`).
   - Renderizar `<OllamaToolsWarningPopover modelName="gemma3:4b" defaultOpen />` (aberto): contém `aria-expanded="true"`, `role="tooltip"`, menção a materiais RAG/PDFs, banco de questões, desempenho, rascunhos em staging (`AI-05`), risco de alucinação de ações e recomendação de `qwen2.5`, `llama3.1`, `llama3.2`.
   - Renderizar variante `compact`: exibe rótulo compacto (`Sem suporte a ferramentas`) e botão opcional `Trocar modelo` quando `onOpenSettings` é passado.

2. Em `app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx`, adicionar suite `describe('AiProviderSettingsPanel — Ollama tools capability warning (Issue #71)', ...)`:
   - Modo `ollama` com `gemma3:4b` (`supportsTools: false`): renderiza aviso `Modelo sem suporte a ferramentas`, `var(--status-warning)` e `<option>` contendo `(sem suporte a ferramentas)`.
   - Modo `gemini` com `ollamaFallbackOnQuota: true` e `gemma3:4b` (`supportsTools: false`): também renderiza aviso ao lado do seletor.
   - Modo `ollama` com `qwen2.5:7b` (`supportsTools: true`), `legacy:1b` (`supportsTools: null`) ou modelo salvo ausente da lista: **não** renderiza `Modelo sem suporte a ferramentas`.

3. Em `app/src/presentation/components/__tests__/TutorChatPanel.test.tsx`, adicionar testes:
   - `aiProvider="ollama"` + `ollamaModel="gemma3:4b"` + `ollamaModelSupportsTools={false}` -> renderiza indicador compacto `Sem suporte a ferramentas` com `var(--status-warning)`.
   - `aiProvider="ollama"` + `ollamaModelSupportsTools={true}` ou `null` -> não renderiza aviso.
   - `aiProvider="gemini"` + `ollamaModelSupportsTools={false}` -> não renderiza aviso (modelo ativo no chat é Gemini).

- [ ] **Step 2: Run tests to verify they fail**

Run (from `app`): `pnpm test -- src/presentation/components/__tests__/OllamaToolsWarningPopover.test.tsx src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx src/presentation/components/__tests__/TutorChatPanel.test.tsx`
Expected: FAIL (`OllamaToolsWarningPopover.tsx` não existe).

- [ ] **Step 3: Implement `OllamaToolsWarningPopover` and wire into `AiProviderSettingsPanel`, `TutorChatPanel`, and `App`**

1. Criar `app/src/presentation/components/OllamaToolsWarningPopover.tsx`:
   - Exportar os 4 helpers puros (`formatOllamaModelOptionLabel`, `resolveWarningPopoverOpenState`, `shouldCloseWarningPopoverOnKeyDown`, `shouldCloseWarningPopoverOnOutsideTarget`).
   - Usar `useId()` para `popoverId`, `useRef<HTMLDivElement>` para o container, e estado `{ hovered: false, focused: false, pinnedByClick: Boolean(defaultOpen) }`.
   - Registrar listeners `keydown` (`Escape`) e `pointerdown`/`mousedown` fora do container enquanto `isOpen` for `true` para fechar limpando `{ hovered: false, focused: false, pinnedByClick: false }`.
   - Trigger `<button type="button" aria-expanded={isOpen} aria-controls={popoverId} aria-describedby={isOpen ? popoverId : undefined} ...>` com handlers `onClick` (toggle `pinnedByClick`), `onFocus`/`onBlur` (gerenciando foco dentro do container via `containerRef.current?.contains(e.relatedTarget)`), e `onMouseEnter`/`onMouseLeave` no wrapper.
   - Ícone SVG vetorial `warning-triangle` (`aria-hidden="true"`, mesmas coordenadas de `SemanticStatusBadge.tsx`), zero emojis, cores exclusivamente via `var(--status-warning)`, `var(--bg-surface)`, `var(--text-primary)`, `var(--text-secondary)`.
   - Conteúdo do popover (`id={popoverId}`, `role="tooltip"`): listar claramente recursos indisponíveis (consulta a questões, análise de desempenho, leitura/busca em materiais locais RAG/PDFs e criação de rascunhos em staging `AI-05`), risco de respostas genéricas ou alucinação de ações, e modelos compatíveis recomendados (`qwen2.5`, `llama3.1`, `llama3.2`).
2. Atualizar `app/src/presentation/components/AiProviderSettingsPanel.tsx`:
   - Estender `AiModelOption` com `readonly supportsTools?: boolean | null; readonly capabilities?: ReadonlyArray<string>;`.
   - Calcular `const selectedOllamaSupportsTools = resolveOllamaModelSupportsTools(ollamaModels, trimmedModel);`.
   - No `<select id="ollama-model-select">`, envolver em `div` flex responsivo (`flex flex-wrap items-center gap-2`) com `<select className="flex-1 min-w-[200px] ...">` e, ao lado, `{selectedOllamaSupportsTools === false && <OllamaToolsWarningPopover modelName={trimmedModel} />}`.
   - Nas `<option>` de `ollamaModels`, renderizar `{formatOllamaModelOptionLabel(m)}`.
3. Atualizar `app/src/presentation/components/TutorChatPanel.tsx`:
   - Adicionar props opcionais `ollamaModel?: string` e `ollamaModelSupportsTools?: boolean | null`.
   - Quando `aiProvider === 'ollama' && ollamaModelSupportsTools === false`, renderizar barra compacta no topo do painel com `<OllamaToolsWarningPopover compact modelName={ollamaModel} onOpenSettings={onOpenSettings} />`.
4. Atualizar `app/src/App.tsx`:
   - Adicionar `useEffect` observando `[supportingStore, deviceSettings.aiProvider, deviceSettings.ollamaFallbackOnQuota, deviceSettings.ollamaBaseUrl]`: se `isTauriRuntime() && (deviceSettings.aiProvider === 'ollama' || deviceSettings.ollamaFallbackOnQuota)`, agendar `setTimeout(() => { void supportingStore.getState().refreshOllamaModels({ silent: true }); }, delayMs)` (0ms na primeira hidratação/troca de provedor, 350ms quando apenas a URL mudou, limpando `clearTimeout` no cleanup).
   - Passar `ollamaModel={deviceSettings.ollamaModel}` e `ollamaModelSupportsTools={resolveOllamaModelSupportsTools(ollamaModels, deviceSettings.ollamaModel)}` ao `<TutorChatPanel />`.

- [ ] **Step 4: Run full verification suite (TS + Rust)**

Run (from `app`): `pnpm test; pnpm exec tsc --noEmit`
Run (from `app/src-tauri`): `cargo test`
Expected: PASS em todas as suítes, 0 erros de TypeScript e 0 regressões.

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/components/OllamaToolsWarningPopover.tsx app/src/presentation/components/AiProviderSettingsPanel.tsx app/src/presentation/components/TutorChatPanel.tsx app/src/App.tsx app/src/presentation/components/__tests__/OllamaToolsWarningPopover.test.tsx app/src/presentation/components/__tests__/AiProviderSettingsPanel.test.tsx app/src/presentation/components/__tests__/TutorChatPanel.test.tsx
git commit -m "feat(bc-05): display accessible warning popover when Ollama model lacks tools support"
```
