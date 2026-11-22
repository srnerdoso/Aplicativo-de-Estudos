# Issue #29 — Composição de Múltiplas Skills Ativas no Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o Tutor Pedagógico IA compor dinamicamente os prompts e o conjunto unido de ferramentas de todas as skills habilitadas (`enabled: true`) a cada turno — mantendo responsabilidade única entre `gerador-simulados` e `gerador-questoes` — e permitindo propor e aprovar simulado + questões inéditas em uma única `StagedOperation` e única transação `UnitOfWork`.

**Architecture:** `AiApplicationService.sendMessage` (`AiUseCases.ts:284`) hoje usa um prompt fixo e ignora `skillRepo`. Introduziremos uma política pura de domínio `SkillCompositionPolicy` (`AiDomainModels.ts`) para compor `systemInstruction` e `effectiveAllowedTools = (união dos allowedTools das skills ativas) ∩ ALLOWED_TOOLS \ SPOILER_RESTRICTED_TOOLS`. Quando ambas `gerador-simulados` e `gerador-questoes` estiverem ativas, `create_draft_simulation` aceitará `newQuestions?: DraftQuestionPayload[]` em `StagedOperation`, cujo aprovador (`ApproveStagedSimulationUseCase`) executará criação publicada/classificada das questões (`BC-01`) + criação do simulado (`BC-02`) em **um único `UnitOfWork`** (pois `InMemoryUnitOfWork` e `SqliteUnitOfWork` rejeitam transações aninhadas).

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Vitest (`renderToStaticMarkup`), SQLite.

**Spec:** GitHub Issue #29 (`[FEATURE]: Composição de múltiplas skills ativas no Tutor IA`), `AGENTS.md` (Guardrails 1, 2, 5), `docs/StudyApp/architecture/arquitetura-ia-skills.md`, `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`, `docs/StudyApp/modeling/usecases/ia-agentes-skills.md`.

## Global Constraints

- Pureza de domínio (`app/src/domain/`): `SkillCompositionPolicy` tem zero dependências externas (Guardrail 1).
- Transação única obrigatória (`Guardrail 2`): `InMemoryUnitOfWork.begin()` e `SqliteUnitOfWork.begin()` lançam erro em transações aninhadas; a aprovação de `create_draft_simulation` com `newQuestions` DEVE usar apenas um `uow.execute(async (txId) => ...)` operando repositórios diretamente com `txId` e coletando eventos em `uow.collectEventsFrom(...)` antes de `commit()`.
- `gerador-simulados` (`['search_questions', 'get_performance', 'create_draft_simulation']`) e `gerador-questoes` (`['search_documents', 'search_questions', 'create_draft_question']`) mantêm responsabilidade única nos manifestos.
- `AntiSpoilerPolicy` (`AI-03`) tem precedência absoluta sobre qualquer `systemPromptTemplate` ou `allowedTools` de skill; `StagedOperation` (`AI-05`) impede mutação direta sem aprovação explícita.
- `verify-docs.ps1` exige exatamente 6 decisões `DA` (`DA-01..DA-06`) e 62 UCs — atualizar `DA-01`/`DA-03` e `UC-41`/`UC-46` **no lugar**, sem criar `DA-07` nem `UC-63`.

## Review Focus

1. **Todas as skills desabilitadas (`enabled: false`) ou catálogo vazio em testes legados:** Quando há skills cadastradas no repositório mas todas estão `enabled: false`, o tutor NÃO deve expor ferramentas de criação/mutação (`effectiveAllowedTools` vazio ou apenas contexto base sem tools de skill); quando o repositório está completamente vazio (caso de testes unitários antigos sem `ensureBuiltinSkills()`), manter fallback compatível somente se `skillIds` não tiver sido explicitado. (Testado nas Tasks 1 e 2.)
2. **Skill desabilitada tentando vazar `newQuestions` em `create_draft_simulation`:** Se `gerador-simulados` estiver ativa e `gerador-questoes` desativada (`create_draft_question` fora de `effectiveAllowedTools`), o modelo chamar `create_draft_simulation` com `newQuestions` não-vazio DEVE ser rejeitado com `InvariantViolationException('AI-06', ...)`. (Testado na Task 2.)
3. **Falha parcial na 2ª questão ou na criação do simulado durante aprovação atômica:** Se a 1ª questão for criada válida e a 2ª questão (ou a criação do simulado) falhar por invariante (`Q-09`, `Q-11`, `S-01`), o `UnitOfWork` DEVE fazer rollback total — nenhuma questão nova nem o simulado podem permanecer salvos, e zero eventos de domínio podem ser despachados. (Testado na Task 3.)
4. **Questão gerada sem `disciplineId` ou em lote dentro de `newQuestions`:** Uma questão publicada exigida pelo simulado (`A-03`, `Q-11`) precisa de classificação válida; se `disciplineId` não vier no item e não existir disciplina cadastrada, a aprovação deve falhar explicitamente (sem criar rascunho órfão que quebraria `A-03`). (Testado na Task 3.)
5. **Edição/remoção de questões novas no `StagedOperationsPanel` antes da aprovação:** O usuário deve poder remover uma questão indesejada ou corrigir o enunciado de uma questão proposta dentro do card de simulado em staging mantendo os demais campos intactos e acessibilidade WCAG. (Testado na Task 4.)

---

### Task 1: Política Pura `SkillCompositionPolicy` no Domínio (TDD)

**Files:**
- Modify: `app/src/domain/ai/AiDomainModels.ts:13-74,95-221`
- Test: `app/src/domain/ai/__tests__/SkillCompositionPolicy.test.ts` (Create)

**Interfaces:**
- Consumes: `Skill`, `ToolExecutionGuard.ALLOWED_TOOLS`.
- Produces in `app/src/domain/ai/AiDomainModels.ts`:
  ```ts
  export interface ComposedSkillContext {
    readonly activeSkills: ReadonlyArray<{ id: string; slug: string; name: string }>;
    readonly composedSystemInstruction: string;
    readonly effectiveAllowedTools: ReadonlyArray<string>;
  }

  export class SkillCompositionPolicy {
    public static compose(input: {
      baseSystemInstruction: string;
      skills: ReadonlyArray<Skill>;
      requestedSkillIds?: ReadonlyArray<string>;
      spoilerProtectionActive: boolean;
      spoilerRestrictedTools: ReadonlySet<string>;
      antiSpoilerInstruction?: string;
    }): ComposedSkillContext;

    public static assertSimulationPayloadAllowed(
      args: Record<string, unknown>,
      effectiveAllowedTools: ReadonlySet<string>,
    ): void;
  }
  ```

- [ ] **Step 1: Escrever testes falhando em `SkillCompositionPolicy.test.ts`**

Cobrir:
1. Composição de 2 skills ativas (`gerador-simulados` + `gerador-questoes`): `effectiveAllowedTools` é a união sem duplicatas (`['search_questions', 'get_performance', 'create_draft_simulation', 'search_documents', 'create_draft_question']`), `composedSystemInstruction` inclui cabeçalhos identificando cada skill ativa por nome/slug.
2. Skill com `enabled: false` é ignorada (nem seu prompt nem suas tools entram).
3. `requestedSkillIds` contendo skill desabilitada ou inexistente lança `InvariantViolationException('AI-07', ...)`.
4. Todas as skills desabilitadas (`skills` não vazio, todas `enabled: false`) -> `effectiveAllowedTools` é `[]`.
5. `spoilerProtectionActive: true` remove `spoilerRestrictedTools` (`search_questions`, `get_question`) da união e coloca `antiSpoilerInstruction` com precedência no topo de `composedSystemInstruction` (`AI-03`).
6. `assertSimulationPayloadAllowed`: rejeita com `InvariantViolationException('AI-06', ...)` quando `args.newQuestions` tem itens e `'create_draft_question'` NÃO está em `effectiveAllowedTools`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/domain/ai/__tests__/SkillCompositionPolicy.test.ts`
Expected: FAIL (`SkillCompositionPolicy` não exportada).

- [ ] **Step 3: Implementar `SkillCompositionPolicy` em `app/src/domain/ai/AiDomainModels.ts`**

Validar todas as tools de cada skill ativa contra `ToolExecutionGuard.ALLOWED_TOOLS` (`AI-06`), filtrar por `spoilerRestrictedTools` quando `spoilerProtectionActive`, e montar o prompt composto com `antiSpoilerInstruction` antes dos templates das skills quando proteção anti-spoiler estiver ativa.

- [ ] **Step 4: Rodar testes de domínio e pureza**

Run: `cd app && pnpm test src/domain/ai/__tests__/SkillCompositionPolicy.test.ts src/domain/ai/__tests__/ai-invariants.test.ts src/tests/arch-purity.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/AiDomainModels.ts app/src/domain/ai/__tests__/SkillCompositionPolicy.test.ts
git commit -m "feat(ai/domain): add SkillCompositionPolicy for composing active skills and tool unions (#29)"
```

---

### Task 2: Integrar Composição de Skills e `newQuestions` em `AiApplicationService` e Store (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:23-35,122-139,169-240,284-482`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:558-621`
- Test: `app/src/application/ai/__tests__/MultiSkillComposition.test.ts` (Create)

**Interfaces:**
- Consumes: `SkillCompositionPolicy` (Task 1), `ISkillRepository.listAll()`.
- Produces:
  - `SendMessageInput`: adiciona `skillIds?: ReadonlyArray<string>` opcional.
  - `DraftQuestionPayload` interface exportada em `AiUseCases.ts` compartilhada no schema `newQuestions` de `create_draft_simulation` (sem duplicar propriedades).
  - `AiApplicationService.sendMessage`: carrega skills do `skillRepo`, aplica `SkillCompositionPolicy.compose(...)` (mantendo fallback de `ALLOWED_TOOLS` **apenas** quando `allSkills.length === 0 && !input.skillIds` para preservar retrocompatibilidade com testes que não populam `skillRepo`), filtra `toolDeclarations` por `effectiveAllowedTools`, valida cada `toolCall` contra `effectiveAllowedTools` (`AI-06`) e chama `SkillCompositionPolicy.assertSimulationPayloadAllowed` em `create_draft_simulation`.
  - `createSupportingFlowsStore.sendAiMessage`: garante `ensureBuiltinSkills()` se `get().skills.length === 0` antes de chamar `sendMessage`.

- [ ] **Step 1: Escrever testes falhando em `MultiSkillComposition.test.ts`**

Cobrir:
1. Após `ensureBuiltinSkills()`, apenas `gerador-simulados` habilitada (`gerador-questoes` com `enabled: false`): `generateWithTools` recebe apenas `['search_questions', 'get_performance', 'create_draft_simulation']` em `toolDeclarations` e `systemInstruction` contém o template de `gerador-simulados` e não o de `gerador-questoes`.
2. Se o modelo invocar `create_draft_question` ou `create_draft_simulation` contendo `newQuestions` quando `gerador-questoes` está `enabled: false`, `sendMessage` lança `InvariantViolationException('AI-06', ...)`.
3. Com `gerador-simulados` + `gerador-questoes` ambas ativas, `toolDeclarations` inclui a união de ambas e `create_draft_simulation` com `newQuestions` cria uma única `StagedOperation` `pending_review` contendo `newQuestions`.
4. `gerador-simulados` e `gerador-questoes` em `BUILTIN_SKILLS_SEED` preservam responsabilidade única (`allowedTools` originais inalterados).
5. `AntiSpoilerPolicy` ativa bloqueia `search_questions` mesmo quando ambas as skills estão ativas.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/MultiSkillComposition.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar composição em `AiUseCases.ts` e hidratação de skills em `createSupportingFlowsStore.ts`**

- Extrair `DRAFT_QUESTION_SCHEMA_PROPERTIES` compartilhado entre `create_draft_question` e `create_draft_simulation.parametersSchema.properties.newQuestions.items`.
- Em `sendMessage`, compor skills via `SkillCompositionPolicy` e validar chamadas contra `effectiveAllowedSet` (`AI-06`).
- Em `createSupportingFlowsStore.sendAiMessage`, se `get().skills.length === 0`, executar `const skills = await root.aiApp.ensureBuiltinSkills(); set({ skills });` antes de `sendMessage` (silencioso caso repo não suporte/vazio em mocks parciais).

- [ ] **Step 4: Rodar testes de composição e testes existentes de AI**

Run: `cd app && pnpm test src/application/ai/__tests__/MultiSkillComposition.test.ts src/application/ai/__tests__/AiUseCases.test.ts src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/application/ai/__tests__/MultiSkillComposition.test.ts
git commit -m "feat(ai): compose enabled skills prompts and allowedTools union per chat turn (#29)"
```

---

### Task 3: Aprovação Atômica de Simulado + Questões Inéditas em Único `UnitOfWork` (TDD)

**Files:**
- Create: `app/src/application/ai/ApproveStagedSimulationUseCase.ts`
- Modify: `app/src/application/simulation/SimulationApplicationService.ts:87-103` (passar `txId` em `questionRepo.findById(qId, txId)`)
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:117-151,402-411,559-568`
- Test: `app/src/application/ai/__tests__/AtomicSimulationStagingApproval.test.ts` (Create)

**Interfaces:**
- Consumes: `IUnitOfWork`, `IQuestionRepository`, `ISimulationRepository`, `KnowledgeApplicationService.listDisciplines` (somente leitura, sem abrir UoW), `HybridLogicalClock`, `Question.create`, `Simulation.createManual`, `QuestionApplicationService.buildContentFromInput`.
- Produces:
  ```ts
  export interface StagedSimulationWithNewQuestionsPayload {
    id?: string;
    title: string;
    description?: string;
    mode?: 'manual' | 'criteria' | 'recovery';
    questionIds?: string[];
    newQuestions?: Array<Omit<QuestionCreationInput, 'isDraft'>>;
    criteria?: { nodeRefIds: string[]; difficulties?: string[]; count?: number };
    timeLimitSeconds?: number | null;
  }

  export class ApproveStagedSimulationUseCase {
    constructor(
      private readonly uow: IUnitOfWork,
      private readonly questionRepo: IQuestionRepository,
      private readonly simulationRepo: ISimulationRepository,
      private readonly listActiveDisciplineIds: () => Promise<ReadonlyArray<string>>,
      private readonly clock: HybridLogicalClock,
    ) {}
    public async execute(payload: StagedSimulationWithNewQuestionsPayload): Promise<{
      simulationId: string;
      createdQuestionIds: string[];
    }>;
  }
  ```

- [ ] **Step 1: Escrever testes falhando em `AtomicSimulationStagingApproval.test.ts`**

Cobrir:
1. Aprovar payload com `questionIds: ['q-existing']` + 2 `newQuestions`: em um **único `uow.execute`**, salva as 2 questões novas com `status === 'ACTIVE'` (`isDraft === false`), `originKind === 'ai_staged'` e classificação válida, e cria o simulado com `fixedQuestionIds: ['q-existing', newId1, newId2]`, despachando eventos no `EventBus` apenas após `commit()`.
2. Rollback total em erro: se a 2ª questão em `newQuestions` for inválida (`Q-09`: `correctOptionId` inexistente) ou `title` do simulado for vazio (`S-01`), **nem a 1ª questão nem o simulado** são salvos no repositório, e `eventBus` recebe 0 eventos.
3. Fallback seguro sem disciplina: se `newQuestions` omitir `disciplineId` e não houver nenhuma disciplina no banco, falha com `InvariantViolationException('Q-11', ...)` sem criar rascunho órfão.
4. Rejeitar a operação (`resolveStagedOperation(..., 'rejected')`) não persiste questões nem simulado (`AI-05`).

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/AtomicSimulationStagingApproval.test.ts`
Expected: FAIL (`Cannot find module '../ApproveStagedSimulationUseCase'`).

- [ ] **Step 3: Implementar `ApproveStagedSimulationUseCase.ts`, ajustar `SimulationApplicationService.ts:89` e conectar em `CompositionRoot.ts`**

- Em `ApproveStagedSimulationUseCase.execute`: resolver disciplinas ativas via `await this.listActiveDisciplineIds()` antes de abrir a transação (leitura pura sem UoW) caso alguma `newQuestion` omita `disciplineId`; depois executar toda a criação e persistência dentro de um **único** `this.uow.execute(async (txId) => ...)` — sem chamar `questionApp.createQuestion` ou `simulationApp.createManualSimulation` (evitando transações aninhadas). Criar cada `Question` publicada (`isDraft: false`, `originKind: 'ai_staged'`), verificar todas as `questionIds` existentes com `this.questionRepo.findById(qId, txId)` (`A-03`), salvar questões e criar `Simulation.createManual(...)` salvando com `txId` e chamando `this.uow.collectEventsFrom(...)` para todas as entidades.
- Em `CompositionRoot.ts`: passar `() => knowledgeApp.listDisciplines({ includeTrashed: false }).then((list) => list.map((d) => d.id))`, `questionRepo`, `simulationRepo` e `uow` para `ApproveStagedSimulationUseCase`; quando `create_draft_simulation` tiver `Array.isArray(payload.newQuestions) && payload.newQuestions.length > 0`, delegar para `ApproveStagedSimulationUseCase.execute(payload)`.

- [ ] **Step 4: Rodar testes atômicos e de composição**

Run: `cd app && pnpm test src/application/ai/__tests__/AtomicSimulationStagingApproval.test.ts src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/ApproveStagedSimulationUseCase.ts app/src/application/simulation/SimulationApplicationService.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/application/ai/__tests__/AtomicSimulationStagingApproval.test.ts
git commit -m "feat(ai): atomically materialize staged simulation and new questions in single UnitOfWork (#29)"
```

---

### Task 4: Revisão/Edição de Questões Novas no `StagedOperationsPanel` e Atualização da Spec BC-05 (TDD)

**Files:**
- Modify: `app/src/presentation/components/StagedOperationsPanel.tsx:4-38,270-314`
- Modify: `app/src/application/ai/AiUseCases.ts` + `app/src/domain/ai/AiDomainModels.ts` (`updateStagedOperationPayload` opcional caso usuário edite/remova questão nova antes de aprovar)
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts` + `app/src/App.tsx:1107-1134`
- Modify: `docs/StudyApp/architecture/arquitetura-ia-skills.md`
- Modify: `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`
- Modify: `docs/StudyApp/modeling/usecases/ia-agentes-skills.md`
- Test: `app/src/presentation/components/__tests__/StagedOperationsPanel.test.ts` (Extend)

**Interfaces:**
- Consumes: `StagedOperation` com `newQuestions` em `payloadJson`.
- Produces:
  - `StagedOperationsPanelProps`: adiciona `onUpdatePayload?: (operationId: string, nextPayloadJson: string) => void | Promise<void>` opcional.
  - Em `renderSimulationPreview`: renderiza lista de `newQuestions` com enunciado, dificuldade, botões acessíveis para editar enunciado inline / remover item da lista antes de aprovar (habilitados quando `status === 'pending_review'` e `onUpdatePayload` fornecido).

- [ ] **Step 1: Escrever testes falhando em `StagedOperationsPanel.test.ts`**

Cobrir:
1. Renderização de `create_draft_simulation` com `newQuestions`: exibe a contagem (`+ 2 questão(ões) inédita(s)`), enunciado e dificuldade de cada questão nova e botões acessíveis `"Remover questão 1"` / controle de edição quando `onUpdatePayload` está presente.
2. Função helper pura `removeNewQuestionFromSimulationPayload(payloadJson, index)` e `updateNewQuestionStatementInSimulationPayload(payloadJson, index, nextStatement)` atualizam apenas o item desejado preservando `title`, `questionIds` e demais questões.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/StagedOperationsPanel.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar UI de revisão em `StagedOperationsPanel.tsx`, método de atualização em `AiUseCases`/`Store` e atualizar docs BC-05**

- Em `docs/StudyApp/` (`arquitetura-ia-skills.md`, `decisoes-ia-agentes-skills.md`, `ia-agentes-skills.md`): atualizar `DA-01`/`DA-03` e `UC-41`/`UC-46` **no lugar** documentando composição multi-skill e aprovação atômica de simulado + questões inéditas (sem criar `DA-07` nem `UC-63`, mantendo 40 decisões e 62 UCs — ou 41 se Task 4 da #27 já tiver adicionado `DS-07`).

- [ ] **Step 4: Validar testes e auditoria de documentação**

Run:
- `cd app && pnpm test src/presentation/components/__tests__/StagedOperationsPanel.test.ts src/presentation/components/__tests__/TutorChatPanel.test.tsx`
- `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
- `cd app && pnpm test`
Expected: PASS em ambos.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/StagedOperationsPanel.tsx app/src/domain/ai/AiDomainModels.ts app/src/application/ai/AiUseCases.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/App.tsx app/src/presentation/components/__tests__/StagedOperationsPanel.test.ts docs/StudyApp/architecture/arquitetura-ia-skills.md docs/StudyApp/decisions/decisoes-ia-agentes-skills.md docs/StudyApp/modeling/usecases/ia-agentes-skills.md
git commit -m "feat(ai/ui): allow reviewing staged simulation newQuestions and document multi-skill composition (#29)"
```
