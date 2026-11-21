# Issue #8: Catálogo Curado e Estático de Modelos Gemini — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o carregamento dinâmico de modelos via API do Gemini (que expõe modelos indesejados de imagem, nano e experimentais) por um catálogo curado e estático de modelos suportados pelo StudyApp, separado por plano da chave API (`free` e `paid`) com seleção explícita pelo usuário.

**Architecture:** Um arquivo TypeScript dedicado em `app/src/domain/ai/curatedGeminiModels.ts` exporta o objeto `CURATED_GEMINI_MODELS = { free: [...], paid: [...] }` com os modelos ativos de novembro de 2026. `AiModelDescriptor.ts` deriva `DEFAULT_STATIC_AI_MODELS` a partir desse objeto (mantendo o domínio 100% puro). `CompositionRoot.ts` passa a injetar `StaticAiModelCatalog` por padrão em todos os runtimes (incluindo desktop Tauri). O usuário seleciona nas Configurações o plano da sua chave (`free` | `paid`, persistido localmente sem gastar tokens em probes), filtrando os modelos exibidos no `<select>` (`free` mostra apenas `free`; `paid` mostra `free` + `paid`). A UI em `App.tsx` remove o botão "Atualizar lista", o listener do evento `ai-model-catalog-updated` e os avisos de cache/stale, e o backend Rust em `lib.rs` deixa de iniciar `spawn_periodic_catalog_refresh` em background.

**Tech Stack:** TypeScript (Strict Mode), React, Zustand, Rust (Tauri 2), Vitest, Cargo Test.

**Spec:** `AGENTS.md` (Guardrail 1), GitHub Issue `#8`.

## Global Constraints

- `app/src/domain/ai/curatedGeminiModels.ts` e `app/src/domain/ai/AiModelDescriptor.ts` permanecem 100% puros (zero dependências externas).
- Nenhuma chamada de rede desnecessária à listagem `/v1beta/models` nem chamadas de teste que gastem tokens do usuário para inferir o plano.
- **Catálogo curado aprovado (novembro de 2026):**
  - `free`: `gemini-4-hydrogen` (padrão), `gemini-3.8-flash`, `gemini-3.5-flash-lite`
  - `paid`: `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-argon`
- A seleção do plano da chave (`aiApiTier: 'free' | 'paid'`, padrão `'free'`) e do modelo global (`globalAiModel`, padrão `'gemini-4-hydrogen'`) deve ser persistida localmente.
- **Atomic commits:** Commits pequenos e atômicos com testes passando.

## Review Focus

- Troca de plano `paid -> free` com um modelo pago selecionado (ex.: `gemini-4-neon`): fazer fallback automático e seguro para `gemini-4-hydrogen` sem quebrar o `<select>`.
- Modelo salvo/selecionado anteriormente que não está mais na lista curada (ex.: `gemini-2.5-flash` legado): fazer fallback seguro para `gemini-4-hydrogen` sem quebrar o `<select>`.
- Testes antigos em `tauri-ai-model-catalog-adapter.test.ts` que verificavam auto-seleção de `TauriAiModelCatalogAdapter` em runtime Tauri precisam ser atualizados para refletir a nova decisão (`StaticAiModelCatalog` padrão).
- `saveAiApiKey` em `createSupportingFlowsStore.ts` não deve falhar nem exibir erro de rede de catálogo ao salvar a chave quando o usuário estiver offline.
- Remover `spawn_periodic_catalog_refresh` de `lib.rs` sem gerar warnings de dead code ou quebrar testes unitários existentes no crate `app_lib`.
- A UI do seletor de modelo deve continuar desabilitada quando `hasConfiguredAiKey === false`.

---

### Task 1: Criar catálogo curado `{ free, paid }` no domínio e atualizar wiring no `CompositionRoot`

**Files:**
- Create: `app/src/domain/ai/curatedGeminiModels.ts`
- Modify: `app/src/domain/ai/AiModelDescriptor.ts`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:233-240`
- Test: `app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`

**Interfaces:**
- Consumes: `IAiModelCatalogPort`, `StaticAiModelCatalog`.
- Produces:
  - `AiApiTier = 'free' | 'paid'`
  - `CURATED_GEMINI_MODELS: { readonly free: readonly AiModelDescriptor[]; readonly paid: readonly AiModelDescriptor[] }`
  - `getCuratedGeminiModelsForTier(tier: AiApiTier): readonly AiModelDescriptor[]`
  - `DEFAULT_STATIC_AI_MODELS` derivado de `CURATED_GEMINI_MODELS` e `createStudyAppCompositionRoot` usando `StaticAiModelCatalog` por padrão em runtime desktop.

- [ ] **Step 1: Write/update failing tests**

Atualizar `app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts` para verificar que:
- `CURATED_GEMINI_MODELS.free` contém `gemini-4-hydrogen`, `gemini-3.8-flash` e `gemini-3.5-flash-lite`.
- `CURATED_GEMINI_MODELS.paid` contém `gemini-4-neon`, `gemini-4-carbon` e `gemini-4-argon`.
- `getCuratedGeminiModelsForTier('free')` retorna apenas os modelos gratuitos, e `getCuratedGeminiModelsForTier('paid')` retorna gratuitos + pagos.
- Nenhum modelo `imagen`, `nano`, `embedding` ou `veo` está presente.
- `createStudyAppCompositionRoot` usa `StaticAiModelCatalog` por padrão mesmo quando `__TAURI_INTERNALS__` está presente em `window`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`
Expected: FAIL porque `curatedGeminiModels.ts` ainda não existe e `CompositionRoot` ainda instancia `TauriAiModelCatalogAdapter` quando `isTauriRuntime()` é verdadeiro.

- [ ] **Step 3: Create `curatedGeminiModels.ts` and update `AiModelDescriptor.ts` and `CompositionRoot.ts`**

- Criar `app/src/domain/ai/curatedGeminiModels.ts` com `CURATED_GEMINI_MODELS = { free: [...], paid: [...] }` e `getCuratedGeminiModelsForTier(tier)`.
- Atualizar `AiModelDescriptor.ts` para exportar `DEFAULT_STATIC_AI_MODELS` a partir do catálogo curado (com `gemini-4-hydrogen` como padrão).
- Em `CompositionRoot.ts`, trocar `overrides?.modelCatalog ?? (desktopRuntime ? new TauriAiModelCatalogAdapter() : new StaticAiModelCatalog())` por `overrides?.modelCatalog ?? new StaticAiModelCatalog()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app; pnpm test src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/domain/ai/curatedGeminiModels.ts app/src/domain/ai/AiModelDescriptor.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts
git commit -m "feat(ai): add curated free/paid Gemini model catalog and switch default to static (#8)"
```

---

### Task 2: Adicionar seletor de plano (`free` / `paid`) na UI, simplificar seleção de modelos e remover refresh periódico no Rust

**Files:**
- Modify: `app/src/App.tsx:110-134`, `app/src/App.tsx:886-940`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:379-402`
- Modify: `app/src-tauri/src/lib.rs:70-85`
- Test: `app/src/tests/challenger-m5-composition-and-stores.test.ts`

**Interfaces:**
- Consumes: `CURATED_GEMINI_MODELS`, `getCuratedGeminiModelsForTier`, `availableAiModels`, `globalAiModel`, `setGlobalAiModel`.
- Produces: `aiApiTier: 'free' | 'paid'`, `setAiApiTier(tier)` no store (com persistência local e fallback automático de `globalAiModel` ao mudar de `paid` para `free`), seletor de plano nas Configurações e UI limpa sem botão "Atualizar lista" nem evento periódico `ai-model-catalog-updated`.

- [ ] **Step 1: Write/verify store tests for tier selection and offline key save**

Garantir que:
- `setAiApiTier('free')` filtra `availableAiModels` para os modelos `free` e faz fallback de `globalAiModel` para `gemini-4-hydrogen` caso um modelo `paid` estivesse selecionado.
- `setAiApiTier('paid')` libera os modelos `free` + `paid`.
- `saveAiApiKey` salva a chave no `credentialVault` e mantém `availableAiModels` preenchido com a lista curada sem disparar erros de fetch de catálogo.

- [ ] **Step 2: Add tier selector, remove dynamic catalog UI controls and periodic background refresh**

- Em `createSupportingFlowsStore.ts`: adicionar `aiApiTier` (`'free' | 'paid'`, padrão `'free'`) e `setAiApiTier(tier)` com persistência local e fallback seguro de `globalAiModel`.
- Em `App.tsx`: adicionar o seletor de plano da chave API (`Gratuito` / `Pago`) acima do `<select>` de modelos; remover o `useEffect` que escuta `ai-model-catalog-updated`, remover o botão `"Atualizar lista"` e as mensagens de timestamp/stale de catálogo dinâmico.
- Em `app/src-tauri/src/lib.rs`: remover a chamada `ai::spawn_periodic_catalog_refresh(...)` no `.setup(...)` (evitando requisições HTTP em background a cada 1 hora).

- [ ] **Step 3: Run frontend and Rust tests**

Run: `cd app; pnpm test` and `cd app/src-tauri; cargo test --lib --offline`
Expected: PASS em ambas as suítes.

- [ ] **Step 4: Commit**

```powershell
git add app/src/App.tsx app/src/presentation/stores/createSupportingFlowsStore.ts app/src-tauri/src/lib.rs app/src/tests/challenger-m5-composition-and-stores.test.ts
git commit -m "feat(ai): add free/paid API tier selector and remove dynamic catalog refresh (#8)"
```
