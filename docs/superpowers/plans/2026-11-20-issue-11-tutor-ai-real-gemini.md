# Issue #11: Conectar Tutor IA ao Modelo Gemini Real + Contexto RAG + SQLite — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o `DefaultStubAiProvider` (que retorna `"Resposta pedagógica padrão offline."`) no runtime de produção por um `TauriGeminiAiProvider` real conectado ao comando Rust `ai_generate_content` (Issue `#13`), injetando automaticamente trechos relevantes dos Materiais RAG e persistindo as conversas no SQLite (`ai_conversations`).

**Architecture:**
1. Estender opcionalmente o contrato `IAiProviderPort.generateResponse` (`app/src/domain/ai/IAiRepositories.ts`) para aceitar `modelId`, `history` e `ragContext` opcionais (100% retrocompatível com todos os testes existentes!).
2. Criar `TauriGeminiAiProvider` (`app/src/infrastructure/ai/TauriGeminiAiProvider.ts`) que invoca `ai_generate_content` no backend Rust usando o modelo selecionado (`globalAiModel`) e o contexto RAG recuperado.
3. Implementar `SqliteConversationRepository` e `SqliteSkillRepository` (`app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts`) mapeando `ai_conversations` e `skills` de `V001__initial_schema.sql`, conectando `TauriGeminiAiProvider` e os repositórios SQLite no `createProductionCompositionRoot`.
4. Em `createSupportingFlowsStore.ts` e `App.tsx`: antes de chamar `root.aiApp.sendMessage`, consultar `root.ragApp.searchHybridRag(message, 4)` para anexar citações relevantes ao contexto do Tutor IA, passar o `globalAiModel` ativo e o histórico recente, e exibir estados de `isAiProcessing` ("Pensando...") e `aiError` na interface do chat.

**Tech Stack:** TypeScript (Strict Mode), React, Zustand, Tauri 2 IPC, SQLite, Vitest.

**Spec:** `docs/StudyApp/architecture/arquitetura-ia-skills.md`, `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`, `AGENTS.md` (Guardrails 1, 2 e 5 — `AI-03` Anti-Spoiler), GitHub Issue `#11` (depende da Issue `#13` Task 2 e Issue `#10`).

## Global Constraints

- **Guardrail 1:** `IAiProviderPort` no domínio permanece 100% puro; nenhuma importação Tauri no domínio.
- **Guardrail 5 (`AI-03` Anti-Spoiler):** Durante simulados ativos (`attemptContext.hasActiveAttempt === true`), a `AntiSpoilerPolicy.buildSafePromptContext(...)` DEVE continuar sendo aplicada e sua `systemInstruction` enviada integralmente ao Gemini (e nunca filtrada ou ignorada pelo RAG).
- **Retrocompatibilidade:** `DefaultStubAiProvider` continua sendo o padrão em `createTestingCompositionRoot` / testes unitários offline; `TauriGeminiAiProvider` é injetado em `createProductionCompositionRoot` (runtime Tauri).
- **Atomic commits:** Commits pequenos e atômicos com testes verdes.

## Review Focus

- Usuário envia mensagem no Tutor IA sem ter configurado a chave de API: exibir `aiError` claro na tela do chat com orientação para configurar a chave em **Sync & Ajustes**, sem travar `isAiProcessing`.
- Usuário troca o modelo global em **Sync & Ajustes** (ex.: `gemini-2.5-flash` -> `gemini-2.5-pro`): a próxima mensagem no chat DEVE enviar imediatamente o novo `modelId` para `ai_generate_content`.
- Busca RAG falha ou não há nenhum material indexado: o chat DEVE continuar funcionando normalmente com `ragContext: []` (degradação elegante).
- Erro de rede/API durante `sendAiMessage`: a mensagem do usuário não fica em estado inconsistente e `isAiProcessing` sempre volta para `false` no `finally`.
- Histórico de conversa: enviar as últimas N mensagens (ex.: últimas 12 mensagens) para manter contexto multi-turno sem estourar o limite de tokens.

---

### Task 1: Implementar `TauriGeminiAiProvider` e estender `IAiProviderPort` + `AiApplicationService`

**Files:**
- Modify: `app/src/domain/ai/IAiRepositories.ts`
- Modify: `app/src/application/ai/AiUseCases.ts`
- Create: `app/src/infrastructure/ai/TauriGeminiAiProvider.ts`
- Test: `app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts`

**Interfaces:**
- Consumes: Comando Tauri `ai_generate_content` (Issue `#13`).
- Produces:
  ```ts
  export interface AiProviderGenerateOptions {
    systemInstruction?: string;
    tools?: ReadonlyArray<string>;
    modelId?: string;
    history?: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
    ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
  }
  export class TauriGeminiAiProvider implements IAiProviderPort {
    constructor(invokeFn?: TauriInvokeFn, defaultModelId?: string);
    generateResponse(prompt: string, options?: AiProviderGenerateOptions): Promise<string>;
  }
  ```

- [ ] **Step 1: Write failing unit tests for `TauriGeminiAiProvider`**

Criar `app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts` testando:
- Encaminha `modelId`, `systemInstruction`, `userPrompt`, `history` e `ragContext` para `invokeFn('ai_generate_content', { request: ... })` e retorna `response.text`.
- Usa `defaultModelId` (`gemini-2.5-flash`) quando `options.modelId` não é informado.
- Converte rejeição string do Rust em `Error` preservando a mensagem.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts`
Expected: FAIL.

- [ ] **Step 3: Extend `IAiProviderPort` / `SendMessageInput` and implement `TauriGeminiAiProvider`**

- Atualizar `IAiRepositories.ts` com `AiProviderGenerateOptions` (todos os novos campos opcionais).
- Atualizar `SendMessageInput` em `AiUseCases.ts` para aceitar `modelId?` e `ragContext?` opcionais e repassá-los junto com o histórico existente da conversa para `this.aiProvider.generateResponse(...)`.
- Implementar `TauriGeminiAiProvider.ts`.

- [ ] **Step 4: Run tests**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/domain/ai/IAiRepositories.ts app/src/application/ai/AiUseCases.ts app/src/infrastructure/ai/TauriGeminiAiProvider.ts app/src/infrastructure/ai/__tests__/TauriGeminiAiProvider.test.ts
git commit -m "feat(ai): add TauriGeminiAiProvider with RAG context and history support (#11)"
```

---

### Task 2: Persistir conversas em SQLite, conectar no `CompositionRoot` e exibir loading/erros no Chat

**Files:**
- Create: `app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:290-357`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:154-194`
- Modify: `app/src/App.tsx:648-715`
- Test: `app/src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`

**Interfaces:**
- Consumes: `ISqliteConnection`, `TauriGeminiAiProvider`, `RagApplicationService.searchHybridRag`.
- Produces:
  - `SqliteConversationRepository implements IConversationRepository`
  - `SqliteSkillRepository implements ISkillRepository`
  - `createProductionCompositionRoot` conectado a `TauriGeminiAiProvider` + `SqliteConversationRepository` + `SqliteSkillRepository`.

- [ ] **Step 1: Write failing tests for `SqliteConversationRepository` and store RAG-augmented `sendAiMessage`**

Testar persistência/reconstituição de `Conversation` (mensagens + `stagedOperations`) em `ai_conversations` e verificar que `sendAiMessage` na store envia `globalAiModel` e `ragContext` para `root.aiApp.sendMessage`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `SqliteAiRepositories`, wire `CompositionRoot`, and update Store + `App.tsx`**

- Implementar `SqliteConversationRepository` e `SqliteSkillRepository`.
- Em `createProductionCompositionRoot`, usar `options?.aiProvider ?? new TauriGeminiAiProvider()`, `SqliteConversationRepository` e `SqliteSkillRepository` com `SqliteUnitOfWork`.
- Em `createSupportingFlowsStore.ts`: em `sendAiMessage`, buscar até 4 trechos relevantes via `root.ragApp.searchHybridRag(message, 4)` (dentro de `try/catch` para nunca bloquear o chat) e passar `modelId: get().globalAiModel` e `ragContext`.
- Em `App.tsx`: subscrever `isAiProcessing` e `aiError` na store, desabilitar botão Enviar durante processamento (`Pensando...`), e exibir `aiError` em `role="alert"` quando ocorrer falha (ex.: chave não configurada).

- [ ] **Step 4: Run full frontend test suite**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/repositories/ai/ app/src/infrastructure/composition/CompositionRoot.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/App.tsx
git commit -m "fix(ai): connect Tutor IA to Gemini backend with RAG context and SQLite persistence (#11)"
```
