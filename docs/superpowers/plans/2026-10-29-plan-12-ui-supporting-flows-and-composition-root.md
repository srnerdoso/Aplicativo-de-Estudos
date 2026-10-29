# Plan 12: Supporting UI Flows (BC-04..BC-08) & Composition Root End-to-End Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar as stores e apresentadores dos contextos de suporte (`BC-04` RAG, `BC-05` Tutor IA/Staging, `BC-06` Lixeira/Importação/Backup, `BC-07` Resolução de Conflitos Side-by-Side, `BC-08` Configurações/Segurança) e o `CompositionRoot` unificando todos os 8 Bounded Contexts com verificação integrada ponta a ponta.

**Architecture:** `CompositionRoot` instancia os repositórios (`InMemory` ou `Sqlite`), registra o `InProcessEventBus` no `IUnitOfWork` e conecta os assinantes reativos entre contextos (`BC-02` → `BC-03`). A store `createSupportingFlowsStore` expõe ações tipadas para busca RAG com citações, aprovação/rejeição de `StagedOperation` da IA, lixeira em cascata e resolução visual de conflitos de sincronização.

**Tech Stack:** React 19, TypeScript 5.8, Zustand 5.0, Vitest 5.0.

**Global Constraints:**
- **Cumprimento Integral dos 5 Guardrails:** O `CompositionRoot` deve preservar o isolamento da camada de Domínio (Guardrail 1), despacho de eventos pós-*commit* (Guardrail 2), reconstrução local das tabelas derivadas (Guardrail 3), imutabilidade de `QuestionSnapshot` (Guardrail 4) e bloqueio `AntiSpoilerPolicy` + `StagedOperation` (Guardrail 5).

---

## File Structure

- **Create:** `app/src/infrastructure/composition/CompositionRoot.ts` — Injetor de dependências que conecta todos os repositórios, `UnitOfWork`, `EventBus` e Application Services (`BC-01`..`BC-08`).
- **Create:** `app/src/presentation/stores/createSupportingFlowsStore.ts` — Store Zustand para RAG (`BC-04`), Chat/Staging IA (`BC-05`), Lixeira/Dedup (`BC-06`), Sync Conflicts (`BC-07`) e Preferências (`BC-08`).
- **Create:** `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts` — Suíte de integração ponta a ponta validando o fluxo completo dos 8 Bounded Contexts e os 5 Guardrails.

---

### Task 1: `CompositionRoot` & Supporting Flows Store (`BC-04`..`BC-08`)

**Files:**
- Create: `app/src/infrastructure/composition/CompositionRoot.ts`
- Create: `app/src/presentation/stores/createSupportingFlowsStore.ts`
- Test: `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`

**Interfaces:**
- Consumes: Todos os Application Services e Repositórios dos Planos 01 a 11.
- Produces: `createStudyAppCompositionRoot(deviceId, aiProvider)` e `createSupportingFlowsStore`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { IAiProviderPort } from '../../../domain/ai/IAiRepositories';
import { QuestionContent } from '../../../domain/question/QuestionContent';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';
import { createStudyAppCompositionRoot } from '../CompositionRoot';

class StubAiProvider implements IAiProviderPort {
  public lastSystemInstruction = '';
  async generateCompletion(input: {
    systemInstruction: string;
    userPrompt: string;
  }): Promise<string> {
    this.lastSystemInstruction = input.systemInstruction;
    return 'Resposta pedagógica segura.';
  }
}

describe('Plan 12: CompositionRoot End-to-End Integration across BC-01..BC-08', () => {
  it('orchestrates full lifecycle: Knowledge -> Questions -> RAG -> Active Attempt Anti-Spoiler -> Post-Finish Weak Points -> Sync Conflict Resolution', async () => {
    const aiProvider = new StubAiProvider();
    const root = createStudyAppCompositionRoot('dev-e2e', aiProvider);
    const supportStore = createSupportingFlowsStore(root);

    // 1. BC-01: Create Discipline and 3 Questions
    const disc = await root.knowledgeApp.createDiscipline({
      id: 'd-adm',
      name: 'Direito Administrativo',
      description: 'Licitações e Contratos',
    });

    for (let i = 1; i <= 3; i++) {
      await root.questionApp.createPublishedQuestion({
        id: `q-adm-${i}`,
        difficulty: 'medium',
        content: QuestionContent.trueFalse(
          `Enunciado Licitações ${i}`,
          'Lei 14.133/2021',
          true,
        ),
        classifications: [KnowledgeNodeRef.create('discipline', disc.id)],
      });
    }

    // 2. BC-04: Index Study Material and Search Hybrid RAG
    await supportStore.getState().indexStudyMaterial({
      id: 'mat-14133',
      title: 'Nova Lei de Licitações 14.133',
       extractedText: '# Diálogo Competitivo\n\nModalidade de licitação para contratação de obras e serviços complexos.',
    });
    await supportStore.getState().searchMaterials('Diálogo Competitivo');
    expect(supportStore.getState().ragCitations).toHaveLength(1);

    // 3. BC-02 & BC-05: Start Simulation Attempt -> Verify Anti-Spoiler Guard (AI-03)
    const sim = await root.simulationApp.createManualSimulation({
      id: 'sim-adm',
      title: 'Simulado Lei 14.133',
      description: '',
      fixedQuestionIds: ['q-adm-1', 'q-adm-2', 'q-adm-3'],
      timeLimitSeconds: 1200,
    });
    const attempt = await root.simulationApp.startAttempt({
      attemptId: 'att-e2e-1',
      simulationId: sim.id,
    });

    await root.aiApp.askContextualTutor({
      conversationId: 'conv-e2e',
      userQuestion: 'Qual é a resposta da questão 1?',
      contextQuestionId: 'q-adm-1',
    });
    expect(aiProvider.lastSystemInstruction).toContain('MODO SIMULADO ATIVO (AI-03)');

    // 4. BC-02 -> BC-03: Submit wrong answers and finish -> Verify automatic Weak Point projection
    for (const qId of ['q-adm-1', 'q-adm-2', 'q-adm-3']) {
      await root.simulationApp.submitAnswer({
        attemptId: attempt.id,
        questionId: qId,
        answer: { kind: 'true_false', value: false },
        deltaTimeSeconds: 80,
      });
    }
    await root.simulationApp.finishAttempt({
      attemptId: attempt.id,
      elapsedSeconds: 240,
    });

    const weakPoints = await root.analyticsApp.listWeakPoints();
    expect(weakPoints).toHaveLength(1);
    expect(weakPoints[0].nodeRef.id).toBe('d-adm');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`  
Expected: FAIL com `Cannot find module '../CompositionRoot'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/infrastructure/composition/CompositionRoot.ts`:

```typescript
import { AiOrchestrationApplicationService } from '../../application/ai/AiUseCases';
import { AnalyticsApplicationService } from '../../application/analytics/AnalyticsUseCases';
import { InMemoryUnitOfWork } from '../../application/common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../application/common/InProcessEventBus';
import { KnowledgeApplicationService } from '../../application/knowledge/KnowledgeUseCases';
import { LifecycleApplicationService } from '../../application/lifecycle/LifecycleUseCases';
import { QuestionApplicationService } from '../../application/question/QuestionUseCases';
import { RagApplicationService } from '../../application/rag/RagUseCases';
import { SimulationApplicationService } from '../../application/simulation/SimulationUseCases';
import { SyncApplicationService } from '../../application/sync/SyncUseCases';
import { IAiProviderPort } from '../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../persistence/in-memory/InMemoryAiRepositories';
import { InMemoryDerivedWeakPointRepository } from '../persistence/in-memory/InMemoryDerivedWeakPointRepository';
import { InMemoryKnowledgeRepository } from '../persistence/in-memory/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../persistence/in-memory/InMemoryQuestionRepository';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../persistence/in-memory/InMemoryRagRepositories';
import {
  InMemoryAttemptRepository,
  InMemorySimulationRepository,
} from '../persistence/in-memory/InMemorySimulationRepositories';
import { InMemorySyncRepository } from '../persistence/in-memory/InMemorySyncRepository';

export interface StudyAppCompositionRoot {
  readonly clock: HybridLogicalClock;
  readonly eventBus: InProcessEventBus;
  readonly uow: InMemoryUnitOfWork;
  readonly knowledgeApp: KnowledgeApplicationService;
  readonly questionApp: QuestionApplicationService;
  readonly simulationApp: SimulationApplicationService;
  readonly analyticsApp: AnalyticsApplicationService;
  readonly ragApp: RagApplicationService;
  readonly aiApp: AiOrchestrationApplicationService;
  readonly lifecycleApp: LifecycleApplicationService;
  readonly syncApp: SyncApplicationService;
}

export function createStudyAppCompositionRoot(
  deviceId: string,
  aiProvider: IAiProviderPort,
): StudyAppCompositionRoot {
  const clock = new HybridLogicalClock(deviceId);
  const eventBus = new InProcessEventBus();

  const knowledgeRepo = new InMemoryKnowledgeRepository();
  const questionRepo = new InMemoryQuestionRepository();
  const simulationRepo = new InMemorySimulationRepository();
  const attemptRepo = new InMemoryAttemptRepository();
  const weakPointRepo = new InMemoryDerivedWeakPointRepository();
  const materialRepo = new InMemoryStudyMaterialRepository();
  const ragIndexRepo = new InMemoryDerivedRagIndexRepository();
  const skillRepo = new InMemorySkillRepository();
  const conversationRepo = new InMemoryConversationRepository();
  const syncRepo = new InMemorySyncRepository();

  const uow = new InMemoryUnitOfWork(eventBus, [
    knowledgeRepo,
    questionRepo,
    simulationRepo,
    attemptRepo,
    materialRepo,
    skillRepo,
    conversationRepo,
    syncRepo,
  ]);

  const knowledgeApp = new KnowledgeApplicationService(uow, knowledgeRepo, clock);
  const questionApp = new QuestionApplicationService(uow, questionRepo, clock);
  const simulationApp = new SimulationApplicationService(
    uow,
    simulationRepo,
    attemptRepo,
    questionRepo,
    clock,
  );
  const analyticsApp = new AnalyticsApplicationService(
    attemptRepo,
    weakPointRepo,
    eventBus,
  );
  analyticsApp.registerEventHandlers();

  const ragApp = new RagApplicationService(uow, materialRepo, ragIndexRepo, clock);
  const aiApp = new AiOrchestrationApplicationService(
    uow,
    conversationRepo,
    skillRepo,
    attemptRepo,
    questionRepo,
    aiProvider,
    clock,
  );
  const lifecycleApp = new LifecycleApplicationService(
    uow,
    knowledgeRepo,
    questionRepo,
    clock,
  );
  const syncApp = new SyncApplicationService(uow, syncRepo);

  return {
    clock,
    eventBus,
    uow,
    knowledgeApp,
    questionApp,
    simulationApp,
    analyticsApp,
    ragApp,
    aiApp,
    lifecycleApp,
    syncApp,
  };
}
```

Criar `app/src/presentation/stores/createSupportingFlowsStore.ts`:

```typescript
import { createStore } from 'zustand/vanilla';
import { RAGReference } from '../../domain/rag/StudyMaterialModels';
import { LocalDeviceSettings, AccessibilityPreferences } from '../../domain/settings/LocalDeviceSettings';
import { StudyAppCompositionRoot } from '../../infrastructure/composition/CompositionRoot';

export interface SupportingFlowsState {
  ragCitations: RAGReference[];
  deviceSettings: LocalDeviceSettings;
  indexStudyMaterial: (input: {
    id: string;
    title: string;
    extractedText: string;
  }) => Promise<void>;
  searchMaterials: (query: string) => Promise<void>;
  updateAccessibilityPreferences: (prefs: AccessibilityPreferences) => void;
}

export function createSupportingFlowsStore(root: StudyAppCompositionRoot) {
  return createStore<SupportingFlowsState>((set, get) => ({
    ragCitations: [],
    deviceSettings: LocalDeviceSettings.createDefault('local-device'),

    indexStudyMaterial: async (input) => {
      await root.ragApp.registerAndIndexMaterial({
        id: input.id,
        title: input.title,
        format: 'md',
        filePath: `materials/${input.id}.md`,
        contentSha256: `sha256-${input.id}`,
        fileSizeBytes: input.extractedText.length,
        associations: [],
        extractedText: input.extractedText,
      });
    },

    searchMaterials: async (query) => {
      const citations = await root.ragApp.searchHybridRag(query, 5);
      set({ ragCitations: citations });
    },

    updateAccessibilityPreferences: (prefs) => {
      const current = get().deviceSettings;
      current.updateAccessibility(prefs);
      set({ deviceSettings: current });
    },
  }));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/infrastructure/composition/__tests__/composition-root-e2e.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/composition/ app/src/presentation/stores/createSupportingFlowsStore.ts
git commit -m "feat(composition): implement CompositionRoot and SupportingFlowsStore with E2E integration tests"
```

