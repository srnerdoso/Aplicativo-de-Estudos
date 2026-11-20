# Issue #8: Catálogo Curado e Estático de Modelos Gemini — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o carregamento dinâmico de modelos via API do Gemini (que expõe modelos indesejados de imagem, nano e experimentais) por um catálogo curado e estático de modelos suportados pelo StudyApp.

**Architecture:** `DEFAULT_STATIC_AI_MODELS` em `app/src/domain/ai/AiModelDescriptor.ts` torna-se a fonte única e curada de modelos disponíveis. `CompositionRoot.ts` passa a injetar `StaticAiModelCatalog` por padrão em todos os runtimes (incluindo desktop Tauri). A UI em `App.tsx` remove o botão "Atualizar lista", o listener do evento `ai-model-catalog-updated` e os avisos de cache/stale, e o backend Rust em `lib.rs` deixa de iniciar `spawn_periodic_catalog_refresh` em background.

**Tech Stack:** TypeScript (Strict Mode), React, Zustand, Rust (Tauri 2), Vitest, Cargo Test.

**Spec:** `AGENTS.md` (Guardrail 1), GitHub Issue `#8`.

## Global Constraints

- `app/src/domain/ai/AiModelDescriptor.ts` permanece 100% puro (zero dependências externas).
- Nenhuma chamada de rede desnecessária à listagem `/v1beta/models` durante inicialização ou salvamento de chave.
- A seleção do modelo global (`globalAiModel`) deve ser persistida localmente junto às configurações ou preservada de forma consistente, usando `gemini-2.5-flash` como padrão.
- **Decisão a confirmar na revisão:** Quais modelos exatos compõem `DEFAULT_STATIC_AI_MODELS` (proposta: `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.5-flash-lite` e `gemini-2.0-flash`).
- **Atomic commits:** Commits pequenos e atômicos com testes passando.

## Review Focus

- Modelo salvo/selecionado anteriormente que não está mais na lista curada: exibir aviso discreto ou fazer fallback seguro para `gemini-2.5-flash` sem quebrar o `<select>`.
- Testes antigos em `tauri-ai-model-catalog-adapter.test.ts` que verificavam auto-seleção de `TauriAiModelCatalogAdapter` em runtime Tauri precisam ser atualizados para refletir a nova decisão (`StaticAiModelCatalog` padrão).
- `saveAiApiKey` em `createSupportingFlowsStore.ts` não deve falhar nem exibir erro de rede de catálogo ao salvar a chave quando o usuário estiver offline.
- Remover `spawn_periodic_catalog_refresh` de `lib.rs` sem gerar warnings de dead code ou quebrar testes unitários existentes no crate `app_lib`.
- A UI do seletor de modelo deve continuar desabilitada quando `hasConfiguredAiKey === false` (ou permitir pré-seleção com indicação clara — confirmar na revisão).

---

### Task 1: Atualizar catálogo curado no domínio e wiring no `CompositionRoot`

**Files:**
- Modify: `app/src/domain/ai/AiModelDescriptor.ts`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:233-240`
- Test: `app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`

**Interfaces:**
- Consumes: `IAiModelCatalogPort`, `StaticAiModelCatalog`.
- Produces: `DEFAULT_STATIC_AI_MODELS` curado (apenas modelos de texto/raciocínio suportados) e `createStudyAppCompositionRoot` usando `StaticAiModelCatalog` por padrão em runtime desktop.

- [ ] **Step 1: Write/update failing tests**

Atualizar `app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts` para verificar que:
- `DEFAULT_STATIC_AI_MODELS` contém apenas modelos de texto/raciocínio curados (nenhum modelo `imagen`, `nano`, `embedding` ou `veo`).
- `createStudyAppCompositionRoot` usa `StaticAiModelCatalog` por padrão mesmo quando `__TAURI_INTERNALS__` está presente em `window`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`
Expected: FAIL porque `CompositionRoot` ainda instancia `TauriAiModelCatalogAdapter` quando `isTauriRuntime()` é verdadeiro.

- [ ] **Step 3: Update `AiModelDescriptor.ts` and `CompositionRoot.ts`**

- Curar `DEFAULT_STATIC_AI_MODELS` com a lista aprovada pelo usuário na revisão.
- Em `CompositionRoot.ts`, trocar `overrides?.modelCatalog ?? (desktopRuntime ? new TauriAiModelCatalogAdapter() : new StaticAiModelCatalog())` por `overrides?.modelCatalog ?? new StaticAiModelCatalog()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app; pnpm test src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/domain/ai/AiModelDescriptor.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/infrastructure/ai/__tests__/tauri-ai-model-catalog-adapter.test.ts
git commit -m "feat(ai): switch default model catalog to curated static list (#8)"
```

---

### Task 2: Simplificar UI de seleção de modelos e remover refresh periódico no Rust

**Files:**
- Modify: `app/src/App.tsx:110-134`, `app/src/App.tsx:886-940`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:379-402`
- Modify: `app/src-tauri/src/lib.rs:70-85`
- Test: `app/src/tests/challenger-m5-composition-and-stores.test.ts`

**Interfaces:**
- Consumes: `availableAiModels`, `globalAiModel`, `setGlobalAiModel` de `SupportingFlowsState`.
- Produces: UI limpa com apenas o `<select>` dos modelos curados (sem botão "Atualizar lista" nem evento periódico `ai-model-catalog-updated`).

- [ ] **Step 1: Write/verify store test for offline key save without catalog network call**

Garantir que `saveAiApiKey` salva a chave no `credentialVault` e mantém `availableAiModels` preenchido com a lista curada sem disparar erros de fetch de catálogo.

- [ ] **Step 2: Remove dynamic catalog UI controls and periodic background refresh**

- Em `App.tsx`: remover o `useEffect` que escuta `ai-model-catalog-updated`, remover o botão `"Atualizar lista"` e as mensagens de timestamp/stale de catálogo dinâmico.
- Em `app/src-tauri/src/lib.rs`: remover a chamada `ai::spawn_periodic_catalog_refresh(...)` no `.setup(...)` (evitando requisições HTTP em background a cada 1 hora).

- [ ] **Step 3: Run frontend and Rust tests**

Run: `cd app; pnpm test` and `cd app/src-tauri; cargo test --lib --offline`
Expected: PASS em ambas as suítes.

- [ ] **Step 4: Commit**

```powershell
git add app/src/App.tsx app/src/presentation/stores/createSupportingFlowsStore.ts app/src-tauri/src/lib.rs
git commit -m "chore(ai): remove dynamic model refresh UI and periodic background sync (#8)"
```
