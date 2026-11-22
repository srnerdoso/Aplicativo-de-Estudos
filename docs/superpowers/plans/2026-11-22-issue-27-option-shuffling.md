# Issue #27 — Embaralhamento Padrão das Alternativas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Embaralhar por padrão e de forma determinística as alternativas de questões de múltipla escolha (`single_choice` e `multiple_choice`) em toda tentativa de simulado e prática avulsa, mantendo alternativas `pinned` fixas, correção 100% por ID e imutabilidade no `QuestionSnapshot` congelado.

**Architecture:** Hoje não existe nenhum PRNG determinístico em `app/src` (`QuestionSelectionService.ts:89-95` usa `Math.random()` apesar do comentário) e `arch-purity.test.ts` proíbe `node:*`/`crypto` no domínio. Criaremos um PRNG puro (`SeededPrng.ts` com `cyrb128` + `mulberry32`) e o serviço `OptionShuffler.ts` em `app/src/domain/`. Ao iniciar uma tentativa (`AttemptApplicationService.startAttempt`), o `attemptId` será gerado antes do snapshotting para derivar `seed = `${attemptId}:${questionId}``, congelando `optionOrder` e `options` já na ordem exibida dentro de `QuestionSnapshot` (`Guardrail 4`), e a UI passará a derivar rótulos `A, B, C...` pela posição exibida (nunca por `opt.id`, pois `KnowledgeQuestionsPanel` usa `'A'..'D'` como IDs).

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Vitest (`renderToStaticMarkup`), SQLite (`JSON` em `content_json` e `question_snapshot_json`, sem DDL breaking).

**Spec:** GitHub Issue #27 (`[FEATURE]: Embaralhamento padrão das alternativas em simulados e questões avulsas`), `AGENTS.md` (Guardrails 1, 2, 4, 5), `docs/StudyApp/decisions/decisoes-simulados-tentativas.md`, `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md`, `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md`.

## Global Constraints

- `app/src/domain/` é TypeScript puro sem imports de `node:*`, `crypto`, `react`, `zustand`, `tauri` ou SQLite (`arch-purity.test.ts`, Guardrail 1).
- `QuestionSnapshot` é imutável (`deepFreeze`, Guardrail 4): `optionOrder` congelado na criação da tentativa não muda na retomada, revisão ou após edições futuras em `BC-01`.
- Correção é 100% por `optionId` (`ObjectiveAnswerEvaluator` / `SingleChoiceContent.evaluate` / `MultipleChoiceContent.evaluate`) — letras `A, B, C...` nunca são persistidas nem usadas para correção.
- Em simulados com `AntiSpoilerPolicy` (`AI-03`) ativo, a IA nunca recebe `correctOptionId`/`correctOptionIds` e, caso receba alternativas, recebe apenas rótulos alinhados à ordem exibida.
- `verify-docs.ps1` valida contagem exata de decisões formais (`expectedDecisionRanges`) e invariantes (`91`): atualizar o script auditor junto com `DS-07` em `decisoes-simulados-tentativas.md`.

## Review Focus

1. **Alternativas criadas com `opt.id = 'A' | 'B' | 'C' | 'D'` (`KnowledgeQuestionsPanel.tsx:27`):** Após embaralhar, exibir `opt.id` na UI mostraria letras fora de ordem (`C)`, `A)`, `D)`, `B)`); rótulos visuais e envio ao contexto da IA DEVEM usar a posição exibida (`String.fromCharCode(65 + idx)`), mantendo `opt.id` apenas para envio e avaliação da resposta. (Testado na Task 3.)
2. **Snapshots legados sem `optionOrder` persistido no SQLite:** Tentativas antigas gravadas antes da mudança não têm `optionOrder` em `question_snapshot_json`; `QuestionSnapshot.getOrderedOptions()` e `SqliteAttemptRepository` DEVEM preservar `snapshot.options` originais sem erro nem reembaralhamento. (Testado na Task 2.)
3. **Questões `true_false`, `assertion_reasoning`, `open_ended` e questões marcadas `shuffleLocked: true`:** Nunca podem ser embaralhadas; `shuffleOptions` / `toSnapshot({ optionSeed })` devem manter a ordem original intacta. (Testado nas Tasks 1 e 2.)
4. **Alternativas `pinned` (ex.: "Todas as anteriores", "Nenhuma das anteriores"):** Cada item `pinned: true` deve permanecer exatamente no seu índice original enquanto apenas os slots não-`pinned` permutam via Fisher-Yates determinístico sem viés. (Testado na Task 1.)
5. **Serialização SQLite manual em `SqliteAttemptRepository.ts:227-245`:** `SqliteAttemptRepository.save` reconstrói `QuestionSnapshotProps` campo a campo antes de `JSON.stringify` — se `optionOrder`/`shuffleLocked` forem omitidos ali, serão perdidos ao fechar o app. (Testado na Task 2.)

---

### Task 1: Criar PRNG Determinístico Puro e Serviço `OptionShuffler` (TDD)

**Files:**
- Create: `app/src/domain/shared/SeededPrng.ts`
- Create: `app/src/domain/question/OptionShuffler.ts`
- Modify: `app/src/domain/simulation/QuestionSelectionService.ts:87-96`
- Modify: `app/src/domain/shared/index.ts`, `app/src/domain/question/index.ts`
- Test: `app/src/domain/question/__tests__/OptionShuffler.test.ts` (Create)

**Interfaces:**
- Consumes: nenhum módulo externo (`arch-purity.test.ts`).
- Produces:
  - `SeededPrng.ts`:
    - `export function cyrb128(seed: string): [number, number, number, number]`
    - `export function createSeededRandom(seed: string): () => number` (retorna PRNG Mulberry32 determinístico no intervalo `[0, 1)`)
  - `OptionShuffler.ts`:
    - `export function buildAttemptOptionSeed(attemptId: string, questionId: string): string` (`${attemptId}:${questionId}`)
    - `export function shuffleOptions(optionIds: ReadonlyArray<string>, pinned: ReadonlySet<string>, seed: string): string[]` (Fisher-Yates apenas sobre índices não-`pinned`, mantendo `pinned` nos índices originais; retorna cópia intacta se `<= 1` item não-`pinned` ou `optionIds.length <= 1`)
    - `export function orderOptionsByIds<T extends { readonly id: string }>(options: ReadonlyArray<T>, orderedIds?: ReadonlyArray<string>): T[]` (aplica `orderedIds` com fallback seguro para `options` originais caso `orderedIds` seja ausente/inválida/incompleta)
    - `export function createStandaloneOptionOrder(optionIds: ReadonlyArray<string>, pinned: ReadonlySet<string>, sessionSeed: string): string[]`

- [ ] **Step 1: Escrever testes falhando em `app/src/domain/question/__tests__/OptionShuffler.test.ts`**

Cobrir:
1. `shuffleOptions(['A','B','C','D'], new Set(), 'att-1:q-1')` retorna permutação exata (mesmo tamanho, mesmos IDs, zero duplicatas).
2. Determinismo: mesma seed -> mesma ordem em chamadas repetidas; seeds diferentes (`'att-1:q-1'` vs `'att-2:q-1'`) produzem ordens diferentes.
3. Teste estatístico sem viés de posição: executar `N = 400` seeds distintas sobre `['A','B','C','D']` e verificar que cada alternativa aparece na posição `0` entre `60` e `140` vezes (esperado: ~100).
4. `pinned`: `shuffleOptions(['A','B','C','D'], new Set(['D']), seed)` garante `result[3] === 'D'` em 50 seeds distintas (e múltiplos `pinned`, ex.: `0` e `3`, ficam nos índices `0` e `3`).
5. Casos de borda: `[]`, `['A']`, e todas alternativas `pinned` retornam cópia na ordem original.
6. `QuestionSelectionService.selectEligibleQuestions` com `randomize: true` e `seed: 'sim-seed-42'` produz exatamente a mesma ordem em duas execuções independentes.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/domain/question/__tests__/OptionShuffler.test.ts`
Expected: FAIL (`Cannot find module '../OptionShuffler'`).

- [ ] **Step 3: Implementar `SeededPrng.ts`, `OptionShuffler.ts` e atualizar `QuestionSelectionService.ts:87-96`**

- Em `SeededPrng.ts`: implementar `cyrb128(seed)` e `mulberry32(a)` em TypeScript puro (`Math.imul`, operadores bitwise de 32 bits).
- Em `OptionShuffler.ts`: coletar índices `movableIndices` onde `!pinned.has(optionIds[i])`, extrair `movableIds`, aplicar Fisher-Yates descendente usando `createSeededRandom(seed)`, e reinserir nos `movableIndices` preservando as posições originais de itens `pinned`.
- Em `QuestionSelectionService.ts:89-95`: usar `const rng = criteria.seed ? createSeededRandom(criteria.seed) : Math.random;` no loop Fisher-Yates existente.

- [ ] **Step 4: Rodar testes de domínio e pureza arquitetural**

Run: `cd app && pnpm test src/domain/question/__tests__/OptionShuffler.test.ts src/tests/arch-purity.test.ts src/domain/simulation/__tests__/simulation-and-attempt.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/shared/SeededPrng.ts app/src/domain/shared/index.ts app/src/domain/question/OptionShuffler.ts app/src/domain/question/index.ts app/src/domain/simulation/QuestionSelectionService.ts app/src/domain/question/__tests__/OptionShuffler.test.ts
git commit -m "feat(domain): add pure deterministic PRNG and OptionShuffler (#27)"
```

---

### Task 2: `pinned`, `shuffleLocked`, `optionOrder` no `QuestionSnapshot`, `Attempt.start` e Repositórios SQLite (TDD)

**Files:**
- Modify: `app/src/domain/question/QuestionContent.ts:4-8,70-267`
- Modify: `app/src/domain/question/QuestionSnapshot.ts:12-126`
- Modify: `app/src/domain/question/Question.ts:558-620`
- Modify: `app/src/domain/simulation/Attempt.ts:24-146`
- Modify: `app/src/application/simulation/AttemptApplicationService.ts:146-195`
- Modify: `app/src/infrastructure/repositories/SqliteQuestionRepository.ts` (round-trip `pinned` e `shuffleLocked` no `content_json`)
- Modify: `app/src/infrastructure/repositories/simulation/SqliteAttemptRepository.ts:227-245`
- Test: `app/src/domain/question/__tests__/QuestionSnapshotShuffling.test.ts` (Create)
- Test: `app/src/infrastructure/repositories/__tests__/sqlite-repositories.test.ts` (Extend)

**Interfaces:**
- Consumes: `shuffleOptions`, `buildAttemptOptionSeed`, `orderOptionsByIds` (Task 1).
- Produces:
  - `QuestionOption`: adiciona `readonly pinned?: boolean` (`QuestionContent.ts:4-8`).
  - `SingleChoiceContent` & `MultipleChoiceContent`: aceitam `shuffleLocked?: boolean` opcional (default `false`), preservam `pinned` e `shuffleLocked` em `toSnapshotData()`.
  - `QuestionSnapshotProps` & `QuestionSnapshot`:
    - `readonly optionOrder?: ReadonlyArray<string>`
    - `readonly shuffleLocked?: boolean`
    - `public getOrderedOptions(): ReadonlyArray<QuestionSnapshotOption>` (retorna `orderOptionsByIds(this.options, this.optionOrder)`, fallback seguro quando `optionOrder` ausente).
  - `Question.toSnapshot(options?: { readonly optionSeed?: string }): QuestionSnapshot`:
    - Quando `optionSeed` é passado e `questionType` é `'single_choice' | 'multiple_choice'` e `!this._content.shuffleLocked`: calcula `optionOrder = shuffleOptions(...)` e grava tanto `optionOrder` quanto `options` na ordem embaralhada em `QuestionSnapshot.create(...)`.
  - `AttemptApplicationService.startAttempt`: gera `id` **antes** do loop de snapshotting e passa `{ optionSeed: buildAttemptOptionSeed(id, q.id) }` para `q.toSnapshot(...)`.
  - `SqliteAttemptRepository.save`: inclui `optionOrder: r.snapshot.optionOrder` e `shuffleLocked: r.snapshot.shuffleLocked` em `snapProps`.

- [ ] **Step 1: Escrever testes falhando em `QuestionSnapshotShuffling.test.ts` e `sqlite-repositories.test.ts`**

Cobrir:
1. `Question.toSnapshot({ optionSeed: 'att-1:q-1' })` gera `optionOrder` permutado mantendo `pinned` no índice original, enquanto `true_false` e questões com `shuffleLocked: true` mantêm ordem original sem alterar `options`.
2. Invariância de avaliação: responder por `correctOptionId` (e `correctOptionIds` em `multiple_choice`) em `Attempt` embaralhada produz exato mesmo `scorePercentage` e `isCorrect: true` independente de `optionOrder`.
3. Retomada vs nova tentativa: dois `AttemptApplicationService.startAttempt` com `attemptId`s distintos produzem ordens independentes; `getAttempt(attemptId)` após recarga retorna exatamente a mesma `optionOrder`.
4. Snapshot legado: `QuestionSnapshot.create({ ..., options: [A, B, C], optionOrder: undefined })` retorna `[A, B, C]` em `getOrderedOptions()` sem erro.
5. Round-trip SQLite: `SqliteQuestionRepository` persiste `pinned` e `shuffleLocked`; `SqliteAttemptRepository` persiste `optionOrder` e `shuffleLocked` dentro de `question_snapshot_json`.

- [ ] **Step 2: Rodar os testes para confirmar falha**

Run: `cd app && pnpm test src/domain/question/__tests__/QuestionSnapshotShuffling.test.ts src/infrastructure/repositories/__tests__/sqlite-repositories.test.ts`
Expected: FAIL (`getOrderedOptions` e `optionOrder` inexistentes).

- [ ] **Step 3: Implementar alterações de domínio, aplicação e persistência**

- `QuestionContent.ts`: preservar `...(o.pinned ? { pinned: true } : {})` nos construtores e `toSnapshotData()` de `SingleChoiceContent` e `MultipleChoiceContent`, além de `readonly shuffleLocked: boolean = false`.
- `QuestionSnapshot.ts`: adicionar `optionOrder?: ReadonlyArray<string>`, `shuffleLocked?: boolean`, método `getOrderedOptions()`, mantendo `deepFreeze(this)`.
- `Question.ts`: estender `toSnapshot(options?: { readonly optionSeed?: string })`.
- `Attempt.ts` (`Attempt.start`) & `AttemptApplicationService.ts`: gerar `id` antes de snapshottar e chamar `q.toSnapshot({ optionSeed: buildAttemptOptionSeed(id, q.id) })` (e em `Attempt.start`, se receber `Question` bruto ao invés de `QuestionSnapshot`, chamar `q.toSnapshot({ optionSeed: buildAttemptOptionSeed(props.id, q.id) })`).
- `SqliteQuestionRepository.ts` & `SqliteAttemptRepository.ts`: mapear `shuffleLocked`, `pinned` e `optionOrder` na leitura e gravação JSON.

- [ ] **Step 4: Rodar suíte de domínio, aplicação e SQLite**

Run: `cd app && pnpm test src/domain/question/__tests__/QuestionSnapshotShuffling.test.ts src/infrastructure/repositories/__tests__/sqlite-repositories.test.ts src/application/simulation/__tests__/simulation-and-attempt-usecases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/question/QuestionContent.ts app/src/domain/question/QuestionSnapshot.ts app/src/domain/question/Question.ts app/src/domain/simulation/Attempt.ts app/src/application/simulation/AttemptApplicationService.ts app/src/infrastructure/repositories/SqliteQuestionRepository.ts app/src/infrastructure/repositories/simulation/SqliteAttemptRepository.ts app/src/domain/question/__tests__/QuestionSnapshotShuffling.test.ts app/src/infrastructure/repositories/__tests__/sqlite-repositories.test.ts
git commit -m "feat(simulation): freeze deterministic shuffled optionOrder in QuestionSnapshot (#27)"
```

---

### Task 3: UI com Letras Posicionais, Suporte a `pinned`/`shuffleLocked`, Importação/IA e Prática Avulsa (TDD)

**Files:**
- Modify: `app/src/App.tsx:557-596` (exibir letra posicional `A, B, C...` baseada no índice de `snapshot.getOrderedOptions()`, mantendo `opt.id` apenas no `submitAnswer`)
- Modify: `app/src/presentation/components/KnowledgeQuestionsPanel.tsx` (controles `pinned` por alternativa, `shuffleLocked` na criação e painel inline opcional de "Praticar questão" com seed efêmera via `createStandaloneOptionOrder`)
- Modify: `app/src/application/question/QuestionApplicationService.ts:33-83,133-195,250-350` (`pinned` em `QuestionOptionInput`, `shuffleLocked` em `QuestionCreationInput`/`QuestionDto`)
- Modify: `app/src/application/ai/AiUseCases.ts:88-121`, `app/src/infrastructure/composition/CompositionRoot.ts:152-221` (aceitar `pinned` e `shuffleLocked` em rascunhos de questão)
- Modify: `app/src/domain/lifecycle/LifecycleDomainModels.ts` (adicionar parser/validador puro `parseQuestionImportRecord` preservando `pinned` e `shuffleLocked` em importação JSON/CSV)
- Modify: `app/src/domain/ai/AiDomainModels.ts:43-74`, `app/src/presentation/stores/createSupportingFlowsStore.ts:567-579` (passar `displayedOptions` já ordenadas com letra posicional `A, B, C...` sem expor gabarito quando `spoilerProtectionActive`)
- Test: `app/src/presentation/components/__tests__/OptionShuffleUiAndAiContext.test.ts` (Create)

**Interfaces:**
- Consumes: `QuestionSnapshot.getOrderedOptions()`, `createStandaloneOptionOrder`, `AntiSpoilerPolicy.buildSafePromptContext`.
- Produces:
  - `formatOptionDisplayLetter(index: number): string` (`String.fromCharCode(65 + index)` para `0..25`).
  - `AntiSpoilerPolicy.buildSafePromptContext` aceita `displayedOptions?: ReadonlyArray<{ label: string; text: string }>` opcional, formatando alternativas no prompt usando `label` (`A`, `B`, ...) da ordem exibida e omitindo qualquer indicação de gabarito quando ativo (`AI-03`).
  - `parseQuestionImportRecord(raw: Record<string, unknown>)` em `LifecycleDomainModels.ts` mapeando `pinned` e `shuffleLocked`.

- [ ] **Step 1: Escrever testes falhando em `OptionShuffleUiAndAiContext.test.ts`**

Cobrir:
1. Renderização em simulado (`App.tsx` / helper): questão com opções `[id:'A' texto:'Primeiro', id:'B' texto:'Segundo']` embaralhadas para ordem `['B', 'A']` exibe `[1 / A] Segundo` primeiro e `[2 / B] Primeiro` segundo (nunca `B)` no primeiro item).
2. Prática avulsa em `KnowledgeQuestionsPanel`: abrir prática para duas sessões com seeds distintas embaralha as opções preservando `pinned` e avalia por `opt.id` sem vazar gabarito antes de responder.
3. Contexto de IA (`AntiSpoilerPolicy.buildSafePromptContext`): com `displayedOptions` embaralhadas, o contexto de prompt contém a letra `A` associada ao texto exibido em primeiro lugar, sem vazar `officialAnswerExplanation` durante tentativa ativa.
4. Importação (`parseQuestionImportRecord`) e staging de IA (`createStagedOperationApprover`): preservam `pinned: true` e `shuffleLocked: true`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/OptionShuffleUiAndAiContext.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar atualizações de UI, Aplicação, Importação e Contexto de IA**

Aplicar mudanças pontuais nos 6 arquivos listados mantendo retrocompatibilidade com testes existentes (`KnowledgeQuestionsPanel.test.ts` e `ai-invariants.test.ts`).

- [ ] **Step 4: Rodar testes de UI, AI e Lifecycle**

Run: `cd app && pnpm test src/presentation/components/__tests__/OptionShuffleUiAndAiContext.test.ts src/presentation/components/__tests__/KnowledgeQuestionsPanel.test.ts src/domain/ai/__tests__/ai-invariants.test.ts src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/App.tsx app/src/presentation/components/KnowledgeQuestionsPanel.tsx app/src/application/question/QuestionApplicationService.ts app/src/application/ai/AiUseCases.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/domain/lifecycle/LifecycleDomainModels.ts app/src/domain/ai/AiDomainModels.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/components/__tests__/OptionShuffleUiAndAiContext.test.ts
git commit -m "feat(ui,ai,lifecycle): render positional option letters, pinned/lock controls and shuffled AI context (#27)"
```

---

### Task 4: Registrar Decisão Formal `DS-07` e Validar Auditoria de Documentação

**Files:**
- Modify: `docs/StudyApp/decisions/decisoes-simulados-tentativas.md` (adicionar `### DS-07 — Embaralhamento Padrão e Imutável de Alternativas`)
- Modify: `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md` (documentar `optionOrder` e `shuffleLocked` em `QuestionSnapshot`)
- Modify: `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md` (documentar `pinned` em `ChoiceOption` e `shuffleLocked`)
- Modify: `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1:176-201` (atualizar contagem `'DS' = 7` e total `41`)
- Modify: `AGENTS.md` (atualizar resumo de contagem `41 Decisões Formais`)

- [ ] **Step 1: Verificar baseline atual de `verify-docs.ps1`**

Run: `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
Expected: PASS com `40` decisões antes da edição.

- [ ] **Step 2: Atualizar especificações e contagens**

Registrar `DS-07` em `decisoes-simulados-tentativas.md` (sem reutilizar `DS-01`..`DS-06`), atualizar `modelo-dominio-simulados.md` e `modelo-dominio-questoes.md` (escapando qualquer `|` dentro de wikilinks em tabelas), e atualizar `verify-docs.ps1` (`'DS' = 7`, total `41`) e `AGENTS.md`.

- [ ] **Step 3: Validar auditoria de docs e suítes completas**

Run:
- `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
- `cd app && pnpm test`
- `cd app/src-tauri && cargo test`
Expected: `AUDITORIA CONCLUIDA COM SUCESSO! (0 erros encontrados)` e todos os testes PASS.

- [ ] **Step 4: Commit**

```bash
git add docs/StudyApp/decisions/decisoes-simulados-tentativas.md docs/StudyApp/modeling/domain/modelo-dominio-simulados.md docs/StudyApp/modeling/domain/modelo-dominio-questoes.md .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1 AGENTS.md
git commit -m "docs(bc-02): record DS-07 option shuffling decision and update docs auditor (#27)"
```
