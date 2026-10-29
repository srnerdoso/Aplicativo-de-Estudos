# Plan 11: UI Core Study Flows (BC-01 Knowledge/Questions, BC-02 Focus-Mode Simulation Runner & BC-03 Accessible Analytics) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar as stores Zustand desacopladas e os controladores de interface para os 3 contextos Core: Árvore Temática DAG & Banco de Questões (`BC-01`), Runner de Simulados em *Focus Mode* com atalhos de teclado (`BC-02`) e Painel Analítico *Data-Dense* de Pontos Fracos com tabela acessível WCAG (`BC-03`).

**Architecture:** As stores Zustand em `app/src/presentation/stores/` consomem exclusivamente os Casos de Uso da camada de Aplicação, sem nunca mutar entidades de domínio diretamente. O Runner de Simulados provê mapeamento determinístico de atalhos de teclado (`1`–`5`, `ArrowLeft`, `ArrowRight`, `P`, `M`), e o painel de `BC-03` expõe tanto séries visuais quanto tabelas semânticas acessíveis para leitores de tela.

**Tech Stack:** React 19, TypeScript 5.8, Zustand 5.0, Tailwind CSS v4, Vitest 5.0.

**Global Constraints:**
- **Desacoplamento Apresentação → Aplicação:** Componentes e stores nunca instanciam repositórios diretamente; invocam métodos dos Application Services.
- **Acessibilidade de Gráficos (`ui-ux-pro-max`):** Toda visualização de pontos fracos e evolução temporal deve produzir linhas estruturadas para tabela HTML acessível (`AccessibleAnalyticsTableRow`).

---

## File Structure

- **Create:** `app/src/presentation/features/simulations/SimulationKeyboardController.ts` — Mapeador determinístico de atalhos de teclado do Runner de Simulados (`1`..`5`, `A`..`E`, `ArrowLeft`, `ArrowRight`, `P`, `M`).
- **Create:** `app/src/presentation/features/analytics/AccessibleAnalyticsPresenter.ts` — Transformador de `WeakPointRecord` em modelos de gráfico e tabela acessível com diagnóstico dos 5 fatores.
- **Create:** `app/src/presentation/stores/createCoreStudyStore.ts` — Factory de store Zustand conectada aos serviços de `BC-01`, `BC-02` e `BC-03`.
- **Create:** `app/src/presentation/features/simulations/__tests__/core-study-ui.test.ts` — Testes unitários do controlador de teclado, presenter analítico acessível e store Zustand Core.

---

### Task 1: Focus-Mode Simulation Keyboard Controller, Accessible Analytics Presenter & Core Study Store

**Files:**
- Create: `app/src/presentation/features/simulations/SimulationKeyboardController.ts`
- Create: `app/src/presentation/features/analytics/AccessibleAnalyticsPresenter.ts`
- Create: `app/src/presentation/stores/createCoreStudyStore.ts`
- Test: `app/src/presentation/features/simulations/__tests__/core-study-ui.test.ts`

**Interfaces:**
- Consumes: `KnowledgeApplicationService`, `QuestionApplicationService`, `SimulationApplicationService`, `AnalyticsApplicationService`.
- Produces: `resolveSimulationKeyAction`, `AccessibleAnalyticsPresenter`, `createCoreStudyStore`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/presentation/features/simulations/__tests__/core-study-ui.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { QuestionContent } from '../../../../domain/question/QuestionContent';
import { HybridLogicalClock } from '../../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../../domain/shared/KnowledgeNodeRef';
import { InMemoryDerivedWeakPointRepository } from '../../../../infrastructure/persistence/in-memory/InMemoryDerivedWeakPointRepository';
import { InMemoryKnowledgeRepository } from '../../../../infrastructure/persistence/in-memory/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import {
  InMemoryAttemptRepository,
  InMemorySimulationRepository,
} from '../../../../infrastructure/persistence/in-memory/InMemorySimulationRepositories';
import { AnalyticsApplicationService } from '../../../../application/analytics/AnalyticsUseCases';
import { InMemoryUnitOfWork } from '../../../../application/common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../../application/common/InProcessEventBus';
import { KnowledgeApplicationService } from '../../../../application/knowledge/KnowledgeUseCases';
import { QuestionApplicationService } from '../../../../application/question/QuestionUseCases';
import { SimulationApplicationService } from '../../../../application/simulation/SimulationUseCases';
import { AccessibleAnalyticsPresenter } from '../../analytics/AccessibleAnalyticsPresenter';
import { resolveSimulationKeyAction } from '../SimulationKeyboardController';
import { createCoreStudyStore } from '../../../stores/createCoreStudyStore';

describe('Plan 11: Core Study UI Flows (Keyboard Runner, Accessible Analytics & Zustand Store)', () => {
  it('maps keyboard shortcuts (1..5, A..E, ArrowLeft, ArrowRight, P, M) in Focus-Mode Simulation Runner', () => {
    expect(resolveSimulationKeyAction('1', 4)).toEqual({
      kind: 'select_option_index',
      optionIndex: 0,
    });
    expect(resolveSimulationKeyAction('c', 4)).toEqual({
      kind: 'select_option_index',
      optionIndex: 2,
    });
    expect(resolveSimulationKeyAction('ArrowRight', 4)).toEqual({
      kind: 'next_question',
    });
    expect(resolveSimulationKeyAction('p', 4)).toEqual({
      kind: 'toggle_pause',
    });
  });

  it(' coordinates BC-01 -> BC-02 -> BC-03 reactive flow through createCoreStudyStore and formats accessible analytics rows', async () => {
    const bus = new InProcessEventBus();
    const kRepo = new InMemoryKnowledgeRepository();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo, simRepo, attRepo]);
    const clock = new HybridLogicalClock('dev-ui');

    const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
    const qApp = new QuestionApplicationService(uow, qRepo, clock);
    const simApp = new SimulationApplicationService(uow, simRepo, attRepo, qRepo, clock);
    const analyticsApp = new AnalyticsApplicationService(attRepo, wpRepo, bus);
    analyticsApp.registerEventHandlers();

    const store = createCoreStudyStore({
      knowledgeApp: kApp,
      questionApp: qApp,
      simulationApp: simApp,
      analyticsApp,
    });

    await store.getState().createDiscipline('d-const', 'Direito Constitucional', '');
    for (let i = 1; i <= 3; i++) {
      await qApp.createPublishedQuestion({
        id: `q-${i}`,
        difficulty: 'easy',
        content: QuestionContent.trueFalse(`Enunciado ${i}`, 'Explicação', true),
        classifications: [KnowledgeNodeRef.create('discipline', 'd-const')],
      });
    }

    await simApp.createManualSimulation({
      id: 'sim-1',
      title: 'Prova Constitucional',
      description: '',
      fixedQuestionIds: ['q-1', 'q-2', 'q-3'],
      timeLimitSeconds: 900,
    });

    await store.getState().startAndFinishQuickAttempt('att-ui-1', 'sim-1', [
      { questionId: 'q-1', answer: { kind: 'true_false', value: false } },
      { questionId: 'q-2', answer: { kind: 'true_false', value: false } },
      { questionId: 'q-3', answer: { kind: 'true_false', value: false } },
    ]);

    const weakPoints = store.getState().weakPoints;
    expect(weakPoints).toHaveLength(1);

    const rows = AccessibleAnalyticsPresenter.toAccessibleTableRows(weakPoints);
    expect(rows[0].severityLabel).toBe('Ponto Fraco Crítico');
    expect(rows[0].dominantFactorLabel).toContain('Taxa de Erro');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/presentation/features/simulations/__tests__/core-study-ui.test.ts`  
Expected: FAIL com `Cannot find module '../SimulationKeyboardController'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/presentation/features/simulations/SimulationKeyboardController.ts`:

```typescript
export type SimulationKeyAction =
  | { readonly kind: 'select_option_index'; readonly optionIndex: number }
  | { readonly kind: 'next_question' }
  | { readonly kind: 'previous_question' }
  | { readonly kind: 'toggle_pause' }
  | { readonly kind: 'toggle_flag_review' }
  | { readonly kind: 'none' };

const LETTER_INDEX: Record<string, number> = {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
};

export function resolveSimulationKeyAction(
  key: string,
  optionCount: number,
): SimulationKeyAction {
  if (key === 'ArrowRight') return { kind: 'next_question' };
  if (key === 'ArrowLeft') return { kind: 'previous_question' };

  const lower = key.toLocaleLowerCase();
  if (lower === 'p') return { kind: 'toggle_pause' };
  if (lower === 'm') return { kind: 'toggle_flag_review' };

  if (/^[1-5]$/.test(key)) {
    const idx = Number.parseInt(key, 10) - 1;
    if (idx < optionCount) {
      return { kind: 'select_option_index', optionIndex: idx };
    }
  }

  if (lower in LETTER_INDEX) {
    const idx = LETTER_INDEX[lower];
    if (idx < optionCount) {
      return { kind: 'select_option_index', optionIndex: idx };
    }
  }

  return { kind: 'none' };
}
```

Criar `app/src/presentation/features/analytics/AccessibleAnalyticsPresenter.ts`:

```typescript
import { WeakPointRecord } from '../../../domain/analytics/WeakPointModels';

export interface AccessibleAnalyticsTableRow {
  readonly id: string;
  readonly nodeKey: string;
  readonly severityScoreFormatted: string;
  readonly severityLabel: string;
  readonly recoveryLabel: string;
  readonly dominantFactorLabel: string;
  readonly sampleSize: number;
}

const SEVERITY_LABELS: Record<WeakPointRecord['severityLevel'], string> = {
  normal: 'Estável',
  attention: 'Atenção Inicial',
  moderate: 'Ponto de Atenção Moderado',
  critical: 'Ponto Fraco Crítico',
};

const RECOVERY_LABELS: Record<WeakPointRecord['recoveryStatus'], string> = {
  active: 'Ativo (Pendente de Recuperação)',
  in_recovery: 'Em Recuperação Progressiva',
  recovered: 'Dominado (3+ acertos e >= 3.0 pts)',
};

export class AccessibleAnalyticsPresenter {
  public static toAccessibleTableRows(
    records: ReadonlyArray<WeakPointRecord>,
  ): AccessibleAnalyticsTableRow[] {
    return records.map((rec) => {
      const fb = rec.factorsBreakdown;
      const candidates: Array<{ label: string; value: number }> = [
        { label: 'Taxa de Erro (Acurácia)', value: fb.accuracyFactor },
        { label: 'Frequência de Erros', value: fb.errorFrequencyFactor },
        { label: 'Recência dos Erros', value: fb.recencyFactor },
        { label: 'Penalidade por Dificuldade', value: fb.difficultyFactor },
        { label: 'Pressão de Tempo', value: fb.timePressureFactor },
      ];
      candidates.sort((a, b) => b.value - a.value);

      return {
        id: rec.id,
        nodeKey: rec.nodeRef.toKey(),
        severityScoreFormatted: `${Math.round(rec.severityScore * 100)}%`,
        severityLabel: SEVERITY_LABELS[rec.severityLevel],
        recoveryLabel: RECOVERY_LABELS[rec.recoveryStatus],
        dominantFactorLabel: candidates[0].label,
        sampleSize: rec.sampleSize,
      };
    });
  }
}
```

Criar `app/src/presentation/stores/createCoreStudyStore.ts`:

```typescript
import { createStore } from 'zustand/vanilla';
import { AnalyticsApplicationService } from '../../application/analytics/AnalyticsUseCases';
import { KnowledgeApplicationService } from '../../application/knowledge/KnowledgeUseCases';
import { QuestionApplicationService } from '../../application/question/QuestionUseCases';
import { SimulationApplicationService } from '../../application/simulation/SimulationUseCases';
import { WeakPointRecord } from '../../domain/analytics/WeakPointModels';
import { Discipline } from '../../domain/knowledge/KnowledgeNodes';
import { Attempt, SubmittedAnswer } from '../../domain/simulation/Attempt';

export interface CoreStudyState {
  disciplines: Discipline[];
  activeAttempt: Attempt | null;
  weakPoints: WeakPointRecord[];
  createDiscipline: (id: string, name: string, description: string) => Promise<void>;
  startAndFinishQuickAttempt: (
    attemptId: string,
    simulationId: string,
    answers: ReadonlyArray<{ questionId: string; answer: SubmittedAnswer }>,
  ) => Promise<void>;
}

export function createCoreStudyStore(deps: {
  knowledgeApp: KnowledgeApplicationService;
  questionApp: QuestionApplicationService;
  simulationApp: SimulationApplicationService;
  analyticsApp: AnalyticsApplicationService;
}) {
  return createStore<CoreStudyState>((set) => ({
    disciplines: [],
    activeAttempt: null,
    weakPoints: [],

    createDiscipline: async (id, name, description) => {
      const created = await deps.knowledgeApp.createDiscipline({ id, name, description });
      set((state) => ({ disciplines: [...state.disciplines, created] }));
    },

    startAndFinishQuickAttempt: async (attemptId, simulationId, answers) => {
      const attempt = await deps.simulationApp.startAttempt({ attemptId, simulationId });
      set({ activeAttempt: attempt });

      for (const item of answers) {
        await deps.simulationApp.submitAnswer({
          attemptId,
          questionId: item.questionId,
          answer: item.answer,
          deltaTimeSeconds: 30,
        });
      }

      await deps.simulationApp.finishAttempt({
        attemptId,
        elapsedSeconds: answers.length * 30,
      });

      const updatedWeakPoints = await deps.analyticsApp.listWeakPoints();
      set({ activeAttempt: null, weakPoints: updatedWeakPoints });
    },
  }));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/presentation/features/simulations/__tests__/core-study-ui.test.ts`  
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/features/ app/src/presentation/stores/
git commit -m "feat(ui-core): implement SimulationKeyboardController, AccessibleAnalyticsPresenter and CoreStudyStore"
```

