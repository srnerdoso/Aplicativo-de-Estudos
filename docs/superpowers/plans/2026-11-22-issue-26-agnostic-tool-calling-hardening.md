# Issue #26 — Contrato Agnóstico de Tool Calling e Hardening de Fechamento Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar os 3 gaps residuais da Issue #26 sobre o contrato canônico agnóstico de Tool Calling (`BC-05`), garantindo schemas completos para geração de questões/simulados, atomicidade real na aprovação de `StagedOperation` e wiring SQLite correto de `askContextualTutor` em produção.

**Architecture:** Auditoria no branch `dev` (commit `2970a42`) confirmou que os 8 critérios centrais da Issue #26 já foram implementados e mesclados (`18b4eec`, `4021b40`, `8f5f4f7`, `71dae62`, `c0b5145`, `2970a42`). Restam 3 defeitos de borda que impedem o fechamento limpo da issue: (1) propriedades ausentes nos schemas de `create_draft_question` e `create_draft_simulation` em `CANONICAL_AI_TOOLS`, (2) commit prematuro de `'approved'` antes de `onApproveStagedOperation` em `resolveStagedOperation`, e (3) `askContextualTutor` em produção apontando para o repositório em memória de `root.aiApp`.

**Tech Stack:** TypeScript (Strict Mode), Vitest (Node environment), Rust/Tauri 2 (Cargo tests), Zod, SQLite.

**Spec:** GitHub Issue #26 (`[FEATURE]: Contrato agnóstico de Tool Calling e geração de simulados/questões pelo chat do Tutor IA (AI-05/AI-06)`), `AGENTS.md` (Guardrails 1, 2, 5), `docs/StudyApp/architecture/arquitetura-ia-skills.md`, `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`, `docs/superpowers/plans/2026-11-21-issue-26-agnostic-tool-calling.md`.

## Auditoria do Estado Atual em `dev` (`2970a42`)

| Critério da Issue #26 | Status | Evidência Verificada |
|---|---|---|
| 1. Contrato canônico `IAiProviderPort` (`AiToolDeclaration`, `AiToolCall`, `AiToolResult`, `AiToolTurn`, `AiProviderResponse`) | Implementado | `app/src/domain/ai/IAiRepositories.ts:18-60` |
| 2. Loop agnóstico multi-turno (`MAX_TOOL_CALL_ITERATIONS = 4`) + `AI-06`/`AI-03`/`AI-05` | Implementado | `app/src/application/ai/AiUseCases.ts:284-482` |
| 3. Adaptador Gemini Rust (`functionDeclarations`, `functionCall`, `functionResponse`, `thoughtSignature`) + TS | Implementado | `app/src-tauri/src/ai/gemini_chat.rs`, `app/src/infrastructure/ai/TauriGeminiAiProvider.ts:42-82` |
| 4. Materialização `create_draft_question` (`BC-01`) e `create_draft_simulation` (`BC-02`) | Implementado | `app/src/infrastructure/composition/CompositionRoot.ts:117-223` |
| 5. Cards acessíveis de aprovação/rejeição no chat (`StagedOperationsPanel`) | Implementado | `app/src/presentation/components/StagedOperationsPanel.tsx:329-511`, `TutorChatPanel.tsx:218-252` |
| 6. Recarga de `coreStore` após aprovação | Implementado | `app/src/App.tsx:1122-1129` |
| 7. `AntiSpoilerPolicy` (`AI-03`) & `ToolExecutionGuard` (`AI-06`) | Implementado | `app/src/domain/ai/AiDomainModels.ts:13-74` |
| 8. Suíte TDD (Vitest + Cargo) | Implementado | `AiUseCases.test.ts:141-408`, `TauriGeminiAiProvider.test.ts:85-187`, `gemini_chat.rs:668-899` |

## Global Constraints

- `app/src/domain/` permanece TypeScript puro com zero imports de framework/SDK/Tauri/React/SQLite (Guardrail 1).
- Toda escrita de domínio respeita `UnitOfWork` sem transações aninhadas (`InMemoryUnitOfWork` e `SqliteUnitOfWork` rejeitam transações aninhadas) e despacha eventos apenas após `commit()` (Guardrail 2).
- `AntiSpoilerPolicy` (`AI-03`), `StagedOperation` (`AI-05`), catálogo fechado `ToolExecutionGuard` (`AI-06`) e isolamento de API keys no Keyring (`RN-07` / `SEC-01`, Guardrail 5) são obrigatórios.
- Testes rodam no ambiente Node Vitest existente (`cd app && pnpm test`) e Cargo (`cd app/src-tauri && cargo test`).

## Review Focus

1. **Falha na materialização ao aprovar `StagedOperation`:** Se `onApproveStagedOperation` lançar exceção (ex.: questão/disciplina inexistente ou erro de SQLite), a operação NÃO pode ficar persistida como `'approved'` — deve permanecer em `'pending_review'` e propagar o erro. (Testado na Task 2.)
2. **Geração de questão `multiple_choice` ou `true_false` via Tool Calling:** `CANONICAL_AI_TOOLS` (`create_draft_question`) hoje omite `correctOptionIds`, `trueFalseValue`, `items`, `expectedKeywords` e `subtopicId`, impedindo o modelo de preencher o gabarito estruturado nessas modalidades. (Testado na Task 1.)
3. **Geração de simulado por critérios (`mode: 'criteria'`) via Tool Calling:** `CANONICAL_AI_TOOLS` (`create_draft_simulation`) hoje omite `criteria`, embora `createStagedOperationApprover` e `StagedOperationsPanel` já consumam `criteria`. (Testado na Task 1.)
4. **`askContextualTutor` em produção (`createProductionCompositionRoot`):** Hoje fecha sobre o `InMemoryConversationRepository` de `root.aiApp` em vez do `convRepo`/`attemptRepo` SQLite de produção. (Testado na Task 3.)
5. **Regressão em `AI-03` e `AI-06` após ajustes de schema/staging:** Garantir que `SPOILER_RESTRICTED_TOOLS` e `ToolExecutionGuard.ALLOWED_TOOLS` continuem bloqueando chamadas indevidas e que `create_draft_question`/`create_draft_simulation` continuem exclusivamente em `pending_review`. (Testado nas Tasks 1, 2 e 3.)

---

### Task 1: Completar JSON Schemas em `CANONICAL_AI_TOOLS` (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:88-139`
- Test: `app/src/application/ai/__tests__/AiUseCases.test.ts`

**Interfaces:**
- Consumes: `AiToolDeclaration` (`app/src/domain/ai/IAiRepositories.ts:18-22`), consumo em `createStagedOperationApprover` (`app/src/infrastructure/composition/CompositionRoot.ts:123-221`).
- Produces: `CANONICAL_AI_TOOLS` atualizado com:
  - `create_draft_question.parametersSchema.properties`: manter campos existentes + adicionar `subtopicId` (`string`), `correctOptionIds` (`string[]`), `trueFalseValue` (`boolean`), `items` (`Array<{ id, statement, isTrue, explanation? }>`), `expectedKeywords` (`string[]`), `tags` (`string[]`).
  - `create_draft_simulation.parametersSchema.properties`: manter campos existentes + adicionar `criteria` (`{ nodeRefIds: string[], difficulties?: string[], count?: number }`).

- [ ] **Step 1: Escrever teste falhando em `app/src/application/ai/__tests__/AiUseCases.test.ts`**

```ts
it('declares complete provider-agnostic schemas for multiple_choice, true_false, open_ended and criteria simulations (#26)', () => {
  const questionTool = CANONICAL_AI_TOOLS.find((t) => t.name === 'create_draft_question');
  const simTool = CANONICAL_AI_TOOLS.find((t) => t.name === 'create_draft_simulation');

  const qProps = questionTool?.parametersSchema.properties as Record<string, unknown>;
  const simProps = simTool?.parametersSchema.properties as Record<string, unknown>;

  expect(qProps).toHaveProperty('correctOptionIds');
  expect(qProps).toHaveProperty('trueFalseValue');
  expect(qProps).toHaveProperty('items');
  expect(qProps).toHaveProperty('expectedKeywords');
  expect(qProps).toHaveProperty('subtopicId');
  expect(qProps).toHaveProperty('tags');
  expect(simProps).toHaveProperty('criteria');
});
```

- [ ] **Step 2: Rodar o teste para verificar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/AiUseCases.test.ts`
Expected: FAIL (`expected qProps to have property "correctOptionIds"`).

- [ ] **Step 3: Atualizar `CANONICAL_AI_TOOLS` em `app/src/application/ai/AiUseCases.ts:88-139`**

Adicionar em `create_draft_question.parametersSchema.properties`:
- `subtopicId: { type: 'string' }`
- `correctOptionIds: { type: 'array', items: { type: 'string' } }`
- `trueFalseValue: { type: 'boolean' }`
- `items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, statement: { type: 'string' }, isTrue: { type: 'boolean' }, explanation: { type: 'string' } }, required: ['id', 'statement', 'isTrue'] } }`
- `expectedKeywords: { type: 'array', items: { type: 'string' } }`
- `tags: { type: 'array', items: { type: 'string' } }`

Adicionar em `create_draft_simulation.parametersSchema.properties`:
- `criteria: { type: 'object', properties: { nodeRefIds: { type: 'array', items: { type: 'string' } }, difficulties: { type: 'array', items: { type: 'string' } }, count: { type: 'integer' } }, required: ['nodeRefIds'] }`

Manter o schema estritamente em JSON Schema padrão sem qualquer tipo específico de Gemini/OpenAI/Anthropic.

- [ ] **Step 4: Rodar o teste e confirmar PASS**

Run: `cd app && pnpm test src/application/ai/__tests__/AiUseCases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/application/ai/__tests__/AiUseCases.test.ts
git commit -m "fix(ai): complete canonical tool JSON schemas for questions and criteria simulations (#26)"
```

---

### Task 2: Garantir Atomicidade Lógica em `resolveStagedOperation` (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:548-569`
- Test: `app/src/application/ai/__tests__/AiUseCases.test.ts`

**Interfaces:**
- Consumes: `IConversationRepository`, `OnApproveStagedOperationPort`, `IUnitOfWork` (proíbe transações aninhadas; `onApproveStagedOperation` abre sua própria `UnitOfWork` em `questionApp`/`simulationApp`).
- Produces: `AiApplicationService.resolveStagedOperation(conversationId: string, operationId: string, decision: 'approved' | 'rejected'): Promise<void>` preservando status `'pending_review'` caso `onApproveStagedOperation` falhe, além de validar que a operação ainda está `'pending_review'` antes de materializar (idempotência / guarda contra dupla aprovação).

- [ ] **Step 1: Escrever testes falhando em `app/src/application/ai/__tests__/AiUseCases.test.ts`**

```ts
it('keeps staged operation as pending_review when materialization callback fails (#26)', async () => {
  // Setup AiApplicationService with onApproveStagedOperation rejecting with Error('Disciplina inválida')
  // Create conversation + stage 'op-fail-1'
  await expect(
    aiApp.resolveStagedOperation('conv-fail', 'op-fail-1', 'approved'),
  ).rejects.toThrow('Disciplina inválida');

  const conv = await convRepo.findById('conv-fail');
  expect(conv?.stagedOperations[0].status).toBe('pending_review');
  expect(conv?.stagedOperations[0].resolvedAt).toBeNull();
});

it('throws AI-05 and skips onApproveStagedOperation when operation was already resolved (#26)', async () => {
  // Resolve once as 'approved' (spy called 1 time), then attempt second resolve -> rejects with /AI-05/ and spy stays at 1 call
});
```

- [ ] **Step 2: Rodar o teste para verificar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/AiUseCases.test.ts`
Expected: FAIL (`expected 'approved' to be 'pending_review'`).

- [ ] **Step 3: Refatorar `resolveStagedOperation` em `app/src/application/ai/AiUseCases.ts:548-569`**

Implementar em 3 passos sem aninhar transações `UnitOfWork`:
1. Ler a conversa (`await this.convRepo.findById(conversationId)`), lançar `InvariantViolationException('AI-01', ...)` se não existir, localizar `operationId` (lançando `AI-05` se ausente) e verificar `if (target.status !== 'pending_review') throw new InvariantViolationException('AI-05', ...)`.
2. Se `decision === 'approved' && this.onApproveStagedOperation`, chamar `await this.onApproveStagedOperation(target)` **fora** do `this.uow.execute` da conversa (porque o approver abre sua própria transação em `BC-01`/`BC-02`). Se lançar erro, propagar imediatamente sem alterar o status na conversa.
3. Executar `await this.uow.execute(async (txId) => ...)` para recarregar a conversa, chamar `conv.resolveStagedOperation(operationId, decision)` e salvar via `this.convRepo.save(conv, txId)`.

- [ ] **Step 4: Rodar os testes de IA e verificar PASS**

Run: `cd app && pnpm test src/application/ai/__tests__/AiUseCases.test.ts src/domain/ai/__tests__/ai-invariants.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/application/ai/__tests__/AiUseCases.test.ts
git commit -m "fix(ai): materialize staged operation before committing approved status (#26)"
```

---

### Task 3: Corrigir `askContextualTutor` em `createProductionCompositionRoot` & Validação Final

**Files:**
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:412-439,590-592`
- Test: `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`

**Interfaces:**
- Consumes: `AiApplicationService`, `IConversationRepository`, `IAttemptRepository`.
- Produces: Helper interno `attachContextualTutor(aiApp: AiApplicationService, convRepo: IConversationRepository, attemptRepo: IAttemptRepository)` usado tanto em `createStudyAppCompositionRoot` quanto em `createProductionCompositionRoot` para que produção grave em `SqliteConversationRepository` e leia `SqliteAttemptRepository`.

- [ ] **Step 1: Escrever teste falhando em `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`**

Adicionar teste usando `createProductionCompositionRoot` com `ISqliteConnection` fake/in-memory (ou mock de conexão) chamando `prodRoot.aiApp.askContextualTutor({ conversationId: 'conv-prod-1', userQuestion: 'Explique controle concentrado' })` e verificando que `prodRoot.repositories.conversation.findById('conv-prod-1')` retorna a conversa salva no repositório de produção (não no repositório em memória de `root.aiApp`) e respeita `AI-03` quando há tentativa ativa no `attemptRepo` de produção.

- [ ] **Step 2: Rodar o teste para verificar falha**

Run: `cd app && pnpm test src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`
Expected: FAIL (`prodRoot.repositories.conversation.findById('conv-prod-1')` retorna `null`).

- [ ] **Step 3: Extrair `attachContextualTutor` e aplicar em `CompositionRoot.ts:412-439,590-592`**

Extrair a função pura de composição `attachContextualTutor(rawAiApp, convRepo, attemptRepo)` e substituir `askContextualTutor: root.aiApp.askContextualTutor` na L591 por `attachContextualTutor(aiApp, convRepo, attemptRepo)` (note: também usar `attemptRepo` de produção L526).

- [ ] **Step 4: Rodar suíte completa (Vitest + Cargo) para fechar Issue #26**

Run:
- `cd app && pnpm test`
- `cd app/src-tauri && cargo test`
Expected: 100% PASS em ambos os runners; verificar `arch-purity.test.ts` passando.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/composition/CompositionRoot.ts app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts
git commit -m "fix(composition): wire production askContextualTutor to SQLite repositories (#26)"
```
