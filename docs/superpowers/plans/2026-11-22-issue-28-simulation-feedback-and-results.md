# Issue #28 — Feedback Visual da Alternativa Selecionada e Tela de Resultado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir os dois defeitos do executor de simulados: destacar visualmente e com semântica acessível (`aria-checked` / `aria-pressed`) a alternativa selecionada pelo aluno durante a prova, e exibir uma tela completa de resultado e revisão pós-prova ao clicar em "Finalizar Prova" usando o `AttemptDto` retornado por `finishAttempt`.

**Architecture:** `AttemptDto` já carrega `responses.get(qId).submittedAnswer` durante a tentativa e `finishAttempt` já retorna `AttemptDto` completo com `scorePercentage`, `correctCount`, `totalQuestions` e `responses[].isCorrect`. Em `createCoreStudyStore.ts`, vamos remover o `try/catch` de fallback objeto->posicional (que engolia erros reais em `submitAnswer`/`finishAttempt`) e armazenar o retorno de `finishAttempt` em `lastFinishedAttempt` mantendo `activeAttempt: null` (exigido pelo teste existente `core-study-ui.test.ts:313`). Na apresentação, extrairemos dois componentes focados e compatíveis com os 3 temas (`light`, `dark`, `high_contrast`) e WCAG 1.4.1: `SimulationQuestionOptions.tsx` e `AttemptResultView.tsx`.

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Tailwind CSS + `tokens.css`, `SemanticStatusBadge`, Vitest (`renderToStaticMarkup`).

**Spec:** GitHub Issue #28 (`[BUG]: Simulado sem feedback visual da alternativa selecionada e sem tela de resultado ao finalizar`), `AGENTS.md` (Guardrails 4, 5), `docs/StudyApp/decisions/decisoes-simulados-tentativas.md` (`DS-02`, `DS-04`), `docs/StudyApp/modeling/domain/modelo-dominio-simulados.md`.

## Global Constraints

- `activeAttempt` DEVE ser definido como `null` após `finishAttempt()` (`core-study-ui.test.ts:313`).
- Imutabilidade histórica (Guardrail 4): `AttemptResultView` lê enunciado, alternativas, gabarito e explicação exclusivamente do `QuestionSnapshot` congelado em `lastFinishedAttempt.snapshots` / `responses`, nunca do banco vivo `BC-01`.
- Anti-spoiler (`AI-03`, `DS-04`): enquanto `correctionTiming === 'on_finish'` e `status !== 'finished'`, a UI de execução NÃO pode exibir qual opção é a correta nem badge de certo/errado.
- Acessibilidade WCAG 1.4.1 e temas: toda seleção usa `role="radiogroup"`/`role="radio"`/`aria-checked` (ou `aria-pressed` no modo `multiple_choice` e revisão) + indicador visual não dependente apenas de cor (ícone/etiqueta "Selecionada") com tokens CSS (`--accent-primary`, `--accent-primary-fg`, `--bg-elevated`).
- Testes usam `renderToStaticMarkup` no Vitest Node sem novas dependências.

## Review Focus

1. **Finalizar simulado sem nenhuma resposta marcada (0 respondidas):** `lastFinishedAttempt` tem `correctCount = 0`, `scorePercentage = 0` e todas respostas `null`; `AttemptResultView` não pode lançar `NaN`/`undefined` e deve exibir `0%` e "Não respondida". (Testado na Task 3.)
2. **`activeAttempt.responses` como `Map` vs objeto plano (deserialização JSON/mocks):** O helper de leitura de resposta deve suportar `responses instanceof Map` e acesso por chave de objeto sem falhar nem perder destaque ao navegar entre questões. (Testado nas Tasks 2 e 3.)
3. **Erro real em `submitAnswer` ou `finishAttempt` (ex.: tentativa já finalizada `A-08` ou erro SQLite):** Com o antigo fallback `try { runner(obj) } catch { runner(posicional) }`, erros reais eram mascarados; removendo o fallback, a exceção original deve propagar limpa. (Testado na Task 1.)
4. **Vazamento de gabarito com `correctionTiming === 'on_finish'` durante prova ativa:** Mesmo quando `response.isCorrect` já foi calculado no domínio, a tela de execução em modo `on_finish` NÃO pode renderizar `Correta`/`Incorreta` nem destacar gabarito antes da finalização. (Testado na Task 2.)
5. **Compatibilidade de `SqliteSimulationRepository.ts:82` (`correctionTiming` hardcoded `'on_finish'` no desktop SQLite):** A tela de execução e a de resultado devem tratar `correctionTiming` ausente com fallback seguro `'on_finish'`, nunca quebrando nem revelando gabarito antecipadamente. (Testado nas Tasks 2 e 3.)

---

### Task 1: Capturar `lastFinishedAttempt` e Remover Fallback Engolidor de Erros em `createCoreStudyStore` (TDD)

**Files:**
- Modify: `app/src/presentation/stores/createCoreStudyStore.ts:63-91,118-130,241-291,344-365,427-470`
- Test: `app/src/presentation/stores/__tests__/CoreStudySimulationFeedbackStore.test.ts` (Create)

**Interfaces:**
- Consumes: `AttemptApplicationService.finishAttempt` / wrapper `simulationApp.finishAttempt` (`CompositionRoot.ts:379-384,574-587`), `AttemptDto`.
- Produces on `CoreStudyState`:
  - `lastFinishedAttempt: AttemptDto | null`
  - `clearLastFinishedAttempt: () => void`
  - Helper exportado `resolveSubmittedAnswer(attempt: AttemptDto | null, questionId: string): SubmittedAnswer | null` e `resolveAttemptResponse(attempt: AttemptDto | null, questionId: string): QuestionResponseDto | null` (suportando `Map` ou `Record`).

- [ ] **Step 1: Escrever testes falhando em `CoreStudySimulationFeedbackStore.test.ts`**

Cobrir:
1. `submitAnswer` reflete imediatamente `submittedAnswer` dentro de `activeAttempt.responses.get(qId)` (tanto `single_choice` quanto `true_false`).
2. `finishAttempt` guarda o `AttemptDto` retornado em `lastFinishedAttempt` (com `status: 'finished'`, `scorePercentage`, `correctCount`), mantém `activeAttempt === null`, e atualiza `dashboardSummary` quando `analyticsApp.getDashboardSummary` estiver disponível.
3. `startAttempt` limpa `lastFinishedAttempt` para `null`.
4. `clearLastFinishedAttempt()` zera `lastFinishedAttempt`.
5. Remoção do fallback objeto->posicional: se `attemptApp.submitAnswer` ou `attemptApp.finishAttempt` rejeitar com `new Error('DB locked')`, a chamada ocorre **apenas 1 vez** (sem segunda chamada duplicada) e o erro `'DB locked'` é propagado intacto.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/stores/__tests__/CoreStudySimulationFeedbackStore.test.ts`
Expected: FAIL (`lastFinishedAttempt` e `clearLastFinishedAttempt` inexistentes; `submitAnswer` chamado 2x no erro).

- [ ] **Step 3: Atualizar `app/src/presentation/stores/createCoreStudyStore.ts`**

- Adicionar `lastFinishedAttempt: null` e `clearLastFinishedAttempt: () => set({ lastFinishedAttempt: null })`.
- Em `startAttempt`: resetar `lastFinishedAttempt: null` ao iniciar nova tentativa.
- Em `submitAnswer` e `finishAttempt`: chamar `runner.submitAnswer(active.id, questionId, answer, deltaSeconds)` e `const finished = await runner.finishAttempt(active.id, seconds)` **diretamente** sem o `try/catch` de chamada por objeto (o wrapper `CompositionRoot.ts:379-386,579-586` aceita assinatura posicional diretamente).
- Em `finishAttempt`: guardar `lastFinishedAttempt: finished ?? null` (ou buscar `runner.getAttempt(active.id)` caso mock retorne `void`), manter `activeAttempt: null`, e atualizar `weakPoints` + `dashboardSummary` (se `typeof deps.analyticsApp.getDashboardSummary === 'function'`).
- Exportar `resolveAttemptResponse` para uso nos componentes de UI.

- [ ] **Step 4: Rodar novos testes e testes existentes do CoreStudyStore**

Run: `cd app && pnpm test src/presentation/stores/__tests__/CoreStudySimulationFeedbackStore.test.ts src/presentation/features/simulations/__tests__/core-study-ui.test.ts src/presentation/features/simulations/__tests__/simultaneous-simulations.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/stores/createCoreStudyStore.ts app/src/presentation/stores/__tests__/CoreStudySimulationFeedbackStore.test.ts
git commit -m "fix(store): persist lastFinishedAttempt and propagate real attempt runner errors (#28)"
```

---

### Task 2: Destaque Visual e Acessível da Alternativa Selecionada (`SimulationQuestionOptions`) (TDD)

**Files:**
- Create: `app/src/presentation/components/SimulationQuestionOptions.tsx`
- Modify: `app/src/App.tsx:270-299,557-626`
- Test: `app/src/presentation/components/__tests__/SimulationQuestionOptions.test.ts` (Create)

**Interfaces:**
- Consumes: `QuestionSnapshot`, `QuestionResponseDto` (`submittedAnswer`), `CorrectionTiming` (`'on_finish' | 'after_each_question'`).
- Produces:
  ```ts
  export interface SimulationQuestionOptionsProps {
    readonly snapshot: QuestionSnapshot;
    readonly response: QuestionResponseDto | null;
    readonly correctionTiming?: CorrectionTiming;
    readonly disabled?: boolean;
    readonly onSubmitAnswer: (answer: SubmittedAnswer) => void | Promise<void>;
  }
  export const SimulationQuestionOptions: React.FC<SimulationQuestionOptionsProps>;
  ```

- [ ] **Step 1: Escrever testes falhando em `SimulationQuestionOptions.test.ts`**

Usando `renderToStaticMarkup`:
1. `single_choice`: quando `response.submittedAnswer = { kind: 'single_choice', selectedOptionId: 'opt-2' }`, o botão da opção 2 contém `role="radio"`, `aria-checked="true"`, texto/etiqueta `"Selecionada"` e estilo com `--accent-primary`; os demais têm `aria-checked="false"`. O container tem `role="radiogroup"`.
2. `true_false`: com `{ kind: 'true_false', value: false }`, "Errado (Falso)" tem `aria-checked="true"` e `"Selecionada"`; "Certo (Verdadeiro)" tem `aria-checked="false"`.
3. `multiple_choice`: com `{ kind: 'multiple_choice', selectedOptionIds: ['opt-1', 'opt-3'] }`, botões 1 e 3 têm `aria-pressed="true"` e `"Selecionada"`, e opção 2 tem `aria-pressed="false"`.
4. Anti-spoiler (`AI-03`, `DS-04`): com `correctionTiming="on_finish"` e `response.isCorrect === false`, o HTML **NÃO** contém `"Correta"`, `"Incorreta"`, `snapshot.correctOptionId` nem explicação do gabarito.
5. Feedback imediato (`correctionTiming="after_each_question"`): após resposta submetida, exibe `<SemanticStatusBadge kind={response.isCorrect ? 'correct' : 'incorrect'} />` e `snapshot.explanation` (quando existir).

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/SimulationQuestionOptions.test.ts`
Expected: FAIL (`Cannot find module '../SimulationQuestionOptions'`).

- [ ] **Step 3: Implementar `SimulationQuestionOptions.tsx` e integrar em `App.tsx`**

- Implementar `SimulationQuestionOptions.tsx` usando exclusivamente variáveis CSS de `tokens.css`, rótulos acessíveis e triple-coding (borda/fundo `--accent-primary` + badge `"Selecionada"` + `aria-checked`/`aria-pressed`).
- No `multiple_choice`, ao clicar em uma opção, fazer toggle no array `selectedOptionIds` preservando os demais selecionados e enviando `{ kind: 'multiple_choice', selectedOptionIds }`.
- Em `App.tsx`:
  - Em `case 'simulations':`, derivar `const activeSimulation = simulations.find((s) => s.id === activeAttempt?.simulationId);` e `const currentResponse = currentSnapshot ? resolveAttemptResponse(activeAttempt, currentSnapshot.questionId) : null;`.
  - L557-596: substituir os botões estáticos por `<SimulationQuestionOptions snapshot={currentSnapshot} response={currentResponse} correctionTiming={activeSimulation?.correctionTiming} disabled={activeAttempt.status !== 'in_progress'} onSubmitAnswer={(ans) => coreStore.getState().submitAnswer(currentSnapshot.questionId, ans)} />`.
  - L618-625: adicionar `aria-pressed={currentIsFlagged}` e destaque visual no botão `"Marcar Revisão (M)"`.
  - L285-290 (`handleSimulationKeyAction`): se `snap.questionType === 'multiple_choice'`, fazer toggle do ID em `selectedOptionIds` em vez de enviar `single_choice`.

- [ ] **Step 4: Rodar testes**

Run: `cd app && pnpm test src/presentation/components/__tests__/SimulationQuestionOptions.test.ts src/presentation/features/simulations/__tests__/core-study-ui.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/SimulationQuestionOptions.tsx app/src/App.tsx app/src/presentation/components/__tests__/SimulationQuestionOptions.test.ts
git commit -m "fix(ui): show accessible selected option highlight and active review flag in simulations (#28)"
```

---

### Task 3: Tela de Resultado Pós-Simulado (`AttemptResultView`) e Integração no `App.tsx` (TDD)

**Files:**
- Create: `app/src/presentation/components/AttemptResultView.tsx`
- Modify: `app/src/App.tsx:501-652`
- Test: `app/src/presentation/components/__tests__/AttemptResultView.test.ts` (Create)

**Interfaces:**
- Consumes: `AttemptDto`, `QuestionSnapshot`, `SemanticStatusBadge`, `resolveAttemptResponse`.
- Produces:
  ```ts
  export interface AttemptResultViewProps {
    readonly attempt: AttemptDto;
    readonly simulationTitle?: string;
    readonly onBackToSimulations: () => void;
    readonly onViewAnalytics: () => void;
    readonly onRetrySimulation: (simulationId: string) => void | Promise<void>;
  }
  export const AttemptResultView: React.FC<AttemptResultViewProps>;
  ```

- [ ] **Step 1: Escrever testes falhando em `AttemptResultView.test.ts`**

Usando `renderToStaticMarkup`:
1. Exibe resumo do resultado: nota percentual (`66.7%` ou `scorePercentage.toFixed(1)%`), acertos/total (`2 / 3`), contagem de erros e não respondidas, e tempo decorrido formatado com `.tabular-clock`.
2. Renderiza revisão questão a questão usando exclusivamente o `QuestionSnapshot` congelado (Guardrail 4): mostra enunciado, alternativa marcada pelo aluno, gabarito oficial com rótulo posicional da ordem do snapshot, `<SemanticStatusBadge kind="correct" | "incorrect" />` (ou badge neutro para não respondida), e `snapshot.explanation` quando presente.
3. Caso de borda (0 respostas submetidas): `scorePercentage: 0`, `correctCount: 0`, `totalQuestions: 2`, `responses` vazio -> renderiza `0.0%`, `0 / 2` e `"Não respondida"` sem `NaN` nem crash.
4. Renderiza os 3 botões de ação: `"Voltar aos simulados"`, `"Ver pontos fracos"` e `"Refazer simulado"`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/AttemptResultView.test.ts`
Expected: FAIL (`Cannot find module '../AttemptResultView'`).

- [ ] **Step 3: Implementar `AttemptResultView.tsx` e conectar em `App.tsx:501-652`**

- Implementar `AttemptResultView.tsx` com região acessível (`<section aria-labelledby="attempt-result-heading">`), cards de métricas usando `--bg-surface` / `--border-subtle`, revisão detalhada por `attempt.snapshots` lendo `resolveAttemptResponse(attempt, snap.questionId)` e botões para as 3 ações.
- Em `App.tsx:647-652`: quando `!activeAttempt && lastFinishedAttempt`, renderizar `<AttemptResultView attempt={lastFinishedAttempt} simulationTitle={...} onBackToSimulations={() => coreStore.getState().clearLastFinishedAttempt()} onViewAnalytics={() => setActiveSection('analytics')} onRetrySimulation={(simId) => coreStore.getState().startAttempt(simId)} />`; caso ambos sejam `null`, manter o estado vazio atual `"Nenhum simulado em andamento no momento."`.

- [ ] **Step 4: Rodar testes de resultado, store e suíte completa**

Run:
- `cd app && pnpm test src/presentation/components/__tests__/AttemptResultView.test.ts src/presentation/components/__tests__/SimulationQuestionOptions.test.ts src/presentation/stores/__tests__/CoreStudySimulationFeedbackStore.test.ts`
- `cd app && pnpm test`
Expected: PASS em toda a suíte.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/AttemptResultView.tsx app/src/App.tsx app/src/presentation/components/__tests__/AttemptResultView.test.ts
git commit -m "feat(ui): render frozen-snapshot AttemptResultView after finishing simulation (#28)"
```
