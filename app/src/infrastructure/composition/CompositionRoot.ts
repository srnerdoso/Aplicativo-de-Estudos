import { KnowledgeApplicationService } from '../../application/knowledge/KnowledgeApplicationService';
import { QuestionApplicationService } from '../../application/question/QuestionApplicationService';
import { SimulationApplicationService } from '../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../application/simulation/AttemptApplicationService';
import { AnalyticsApplicationService } from '../../application/analytics/AnalyticsApplicationService';
import { RagApplicationService } from '../../application/rag/RagUseCases';
import { AiApplicationService, OnApproveStagedOperationPort } from '../../application/ai/AiUseCases';
import { LifecycleApplicationService } from '../../application/lifecycle/LifecycleUseCases';
import { SyncApplicationService } from '../../application/sync/SyncUseCases';

import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { InProcessEventBus } from '../events/InProcessEventBus';
import { InMemoryUnitOfWork } from '../db/InMemoryUnitOfWork';
import { SqliteUnitOfWork } from '../db/SqliteUnitOfWork';
import { TauriSqliteConnection } from '../db/TauriSqliteConnection';

import { InMemoryKnowledgeRepository } from '../repositories/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../repositories/simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../repositories/analytics/InMemoryRecoveryTrackerRepository';
import { InMemoryStudyMaterialRepository, InMemoryDerivedRagIndexRepository } from '../repositories/rag/InMemoryRagRepositories';
import { InMemorySkillRepository, InMemoryConversationRepository } from '../repositories/ai/InMemoryAiRepositories';
import { InMemorySyncRepository, FakeCloudSyncProvider } from '../repositories/sync/InMemorySyncRepository';
import { IAiProviderPort } from '../../domain/ai/IAiRepositories';
import { ICloudSyncProviderPort } from '../../domain/sync/ISyncRepositories';
import { ISecureCredentialVaultPort } from '../../domain/security';
import { InMemoryCredentialVault } from '../security/InMemoryCredentialVault';
import { TauriCredentialVault } from '../security/TauriCredentialVault';
import { IAiModelCatalogPort } from '../../domain/ai/IAiModelCatalogPort';
import { StaticAiModelCatalog } from '../ai/StaticAiModelCatalog';
import { ISqliteConnection } from '../repositories/ISqliteConnection';
import { SqliteDisciplineRepository } from '../repositories/SqliteDisciplineRepository';
import { SqliteSubjectRepository } from '../repositories/SqliteSubjectRepository';
import { SqliteSubtopicRepository } from '../repositories/SqliteSubtopicRepository';
import { SqliteQuestionRepository } from '../repositories/SqliteQuestionRepository';
import { SqliteSimulationRepository } from '../repositories/simulation/SqliteSimulationRepository';
import { SqliteAttemptRepository } from '../repositories/simulation/SqliteAttemptRepository';
import { SqliteDerivedWeakPointRepository } from '../repositories/analytics/SqliteDerivedWeakPointRepository';
import { SqliteConversationRepository, SqliteSkillRepository } from '../repositories/ai/SqliteAiRepositories';
import { TauriGeminiAiProvider } from '../ai/TauriGeminiAiProvider';
import {
  SqliteStudyMaterialRepository,
  SqliteDerivedRagIndexRepository,
} from '../repositories/rag/SqliteRagRepositories';

export class DefaultStubAiProvider implements IAiProviderPort {
  public lastPrompt = '';
  public lastSystemInstruction = '';

  async generateResponse(
    prompt: string,
    options?: { systemInstruction?: string; tools?: ReadonlyArray<string> },
  ): Promise<string> {
    this.lastPrompt = prompt;
    this.lastSystemInstruction = options?.systemInstruction || '';
    return 'Resposta pedagógica padrão offline.';
  }

  // Compatibility helper for test suites
  async generateCompletion(input: { systemInstruction: string; userPrompt: string }): Promise<string> {
    return this.generateResponse(input.userPrompt, { systemInstruction: input.systemInstruction });
  }
}

export interface StudyAppCompositionRoot {
  readonly clock: HybridLogicalClock;
  readonly eventBus: InProcessEventBus;
  readonly uow: IUnitOfWork;
  readonly credentialVault: ISecureCredentialVaultPort;
  readonly modelCatalog: IAiModelCatalogPort;

  // Application Services (BC-01 to BC-08)
  readonly knowledgeApp: KnowledgeApplicationService;
  readonly questionApp: QuestionApplicationService & {
    createPublishedQuestion?: (input: any) => Promise<any>;
  };
  readonly simulationApp: SimulationApplicationService & {
    startAttempt(input: { attemptId?: string; simulationId: string } | string, attemptId?: string): Promise<any>;
    submitAnswer(input: { attemptId: string; questionId: string; answer: any; deltaTimeSeconds?: number } | string, questionId?: string, answer?: any, deltaTimeSeconds?: number): Promise<any>;
    finishAttempt(input: { attemptId: string; elapsedSeconds?: number } | string, elapsedSeconds?: number): Promise<any>;
  };
  readonly attemptApp: AttemptApplicationService;
  readonly analyticsApp: AnalyticsApplicationService;
  readonly ragApp: RagApplicationService;
  readonly aiApp: AiApplicationService & {
    askContextualTutor(input: { conversationId: string; userQuestion: string; contextQuestionId?: string }): Promise<any>;
  };
  readonly lifecycleApp: LifecycleApplicationService;
  readonly syncApp: SyncApplicationService;

  // Repositories Registry (for direct test inspections & rebuild verifications)
  readonly repositories: {
    readonly knowledge: InMemoryKnowledgeRepository;
    readonly question: InMemoryQuestionRepository;
    readonly simulation: InMemorySimulationRepository;
    readonly attempt: InMemoryAttemptRepository;
    readonly derivedWeakPoint: InMemoryDerivedWeakPointRepository;
    readonly recoveryTracker: InMemoryRecoveryTrackerRepository;
    readonly studyMaterial: InMemoryStudyMaterialRepository;
    readonly derivedRagIndex: InMemoryDerivedRagIndexRepository;
    readonly skill: InMemorySkillRepository;
    readonly conversation: InMemoryConversationRepository;
    readonly sync: InMemorySyncRepository;
  };
}

function createStagedOperationApprover(
  simulationApp: SimulationApplicationService,
): OnApproveStagedOperationPort {
  return async (operation) => {
    if (operation.kind !== 'create_draft_simulation') {
      return;
    }

    const payload = JSON.parse(operation.payloadJson) as {
      id?: string;
      title: string;
      description?: string;
      mode?: 'manual' | 'criteria' | 'recovery';
      questionIds?: string[];
      criteria?: { nodeRefIds: string[]; difficulties?: string[]; count?: number };
      timeLimitSeconds?: number | null;
    };

    const mode =
      payload.mode ??
      (Array.isArray(payload.questionIds) && payload.questionIds.length > 0
        ? 'manual'
        : 'criteria');

    await simulationApp.createSimulation({
      id: payload.id,
      title: payload.title,
      description: payload.description,
      mode,
      questionIds: payload.questionIds,
      criteria: payload.criteria,
      timeLimitSeconds: payload.timeLimitSeconds,
    });
  };
}

export function isTauriRuntime(): boolean {
  return (
    (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) ||
    (typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis)
  );
}

export function createStudyAppCompositionRoot(
  deviceId = 'dev-default',
  aiProvider?: IAiProviderPort,
  cloudSyncProvider?: ICloudSyncProviderPort,
  overrides?: {
    credentialVault?: ISecureCredentialVaultPort;
    modelCatalog?: IAiModelCatalogPort;
  },
): StudyAppCompositionRoot {
  const clock = new HybridLogicalClock(deviceId);
  const eventBus = new InProcessEventBus();
  const effectiveAiProvider = aiProvider || new DefaultStubAiProvider();
  const effectiveCloudSync = cloudSyncProvider || new FakeCloudSyncProvider();

  // 1. In-Memory Repositories
  const knowledgeRepo = new InMemoryKnowledgeRepository();
  const questionRepo = new InMemoryQuestionRepository();
  const simulationRepo = new InMemorySimulationRepository();
  const attemptRepo = new InMemoryAttemptRepository();
  const derivedWeakPointRepo = new InMemoryDerivedWeakPointRepository();
  const recoveryTrackerRepo = new InMemoryRecoveryTrackerRepository();
  const studyMaterialRepo = new InMemoryStudyMaterialRepository();
  const derivedRagIndexRepo = new InMemoryDerivedRagIndexRepository();
  const skillRepo = new InMemorySkillRepository();
  const conversationRepo = new InMemoryConversationRepository();
  const syncRepo = new InMemorySyncRepository();

  // 2. UnitOfWork Registry with all snapshotable repositories
  const uow = new InMemoryUnitOfWork(eventBus, [
    knowledgeRepo,
    questionRepo,
    simulationRepo,
    attemptRepo,
    derivedWeakPointRepo,
    recoveryTrackerRepo,
    studyMaterialRepo,
    skillRepo,
    conversationRepo,
    syncRepo,
  ]);

  // 3. Application Services Wiring
  const knowledgeApp = new KnowledgeApplicationService(uow, knowledgeRepo, clock);
  const rawQuestionApp = new QuestionApplicationService(questionRepo, uow);

  const questionApp = Object.assign(rawQuestionApp, {
    createPublishedQuestion: async (input: any) => {
      return rawQuestionApp.createQuestion({
        ...input,
        isDraft: false,
      });
    },
  });

  const baseSimulationApp = new SimulationApplicationService(simulationRepo, questionRepo, uow);
  const attemptApp = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);

  // Ergonomic delegation connecting simulationApp and attemptApp
  const simulationApp = Object.assign(baseSimulationApp, {
    startAttempt: async (arg1: any, arg2?: string) => {
      if (typeof arg1 === 'object' && arg1 !== null) {
        return attemptApp.startAttempt(arg1.simulationId, arg1.attemptId);
      }
      return attemptApp.startAttempt(arg1, arg2);
    },
    submitAnswer: async (arg1: any, arg2?: string, arg3?: any, arg4?: number) => {
      if (typeof arg1 === 'object' && arg1 !== null) {
        return attemptApp.submitAnswer(arg1.attemptId, arg1.questionId, arg1.answer, arg1.deltaTimeSeconds ?? 0);
      }
      return attemptApp.submitAnswer(arg1, arg2!, arg3!, arg4 ?? 0);
    },
    finishAttempt: async (arg1: any, arg2?: number) => {
      if (typeof arg1 === 'object' && arg1 !== null) {
        return attemptApp.finishAttempt(arg1.attemptId, arg1.elapsedSeconds ?? 0);
      }
      return attemptApp.finishAttempt(arg1, arg2 ?? 0);
    },
  });

  // BC-03: Reactive event wiring (AttemptFinishedEvent -> rebuildDerivedWeakPoints)
  const analyticsApp = new AnalyticsApplicationService(
    attemptRepo,
    derivedWeakPointRepo,
    recoveryTrackerRepo,
    eventBus,
  );

  const ragApp = new RagApplicationService(uow, studyMaterialRepo, derivedRagIndexRepo, clock);
  const rawAiApp = new AiApplicationService(
    uow,
    skillRepo,
    conversationRepo,
    effectiveAiProvider,
    clock,
    createStagedOperationApprover(baseSimulationApp),
  );

  const aiApp = Object.assign(rawAiApp, {
    askContextualTutor: async (input: { conversationId: string; userQuestion: string; contextQuestionId?: string }) => {
      const conv = await conversationRepo.findById(input.conversationId);
      if (!conv) {
        await rawAiApp.startConversation(input.conversationId, 'Contextual Tutor Session');
      }

      const activeAttempt = await attemptRepo.findActiveAttempt();
      let attemptContext: any = undefined;

      if (activeAttempt) {
        const snapshot = activeAttempt.snapshots.find((s) => s.questionId === input.contextQuestionId);
        attemptContext = {
          hasActiveAttempt: true,
          activeAttemptQuestionIds: activeAttempt.snapshots.map((s) => s.questionId),
          requestedQuestionId: input.contextQuestionId ?? null,
          statement: snapshot?.statement || 'Simulado em andamento',
          officialAnswerExplanation: snapshot?.explanation ?? null,
        };
      }

      return rawAiApp.sendMessage({
        conversationId: input.conversationId,
        userMessage: input.userQuestion,
        attemptContext,
      });
    },
  });

  const lifecycleApp = new LifecycleApplicationService(uow, knowledgeRepo, questionRepo, clock);
  const syncApp = new SyncApplicationService(uow, syncRepo, effectiveCloudSync, clock);
  const desktopRuntime = isTauriRuntime();
  const credentialVault =
    overrides?.credentialVault ??
    (desktopRuntime ? new TauriCredentialVault() : new InMemoryCredentialVault());
  const modelCatalog = overrides?.modelCatalog ?? new StaticAiModelCatalog();

  return {
    clock,
    eventBus,
    uow,
    credentialVault,
    modelCatalog,
    knowledgeApp,
    questionApp,
    simulationApp,
    attemptApp,
    analyticsApp,
    ragApp,
    aiApp,
    lifecycleApp,
    syncApp,
    repositories: {
      knowledge: knowledgeRepo,
      question: questionRepo,
      simulation: simulationRepo,
      attempt: attemptRepo,
      derivedWeakPoint: derivedWeakPointRepo,
      recoveryTracker: recoveryTrackerRepo,
      studyMaterial: studyMaterialRepo,
      derivedRagIndex: derivedRagIndexRepo,
      skill: skillRepo,
      conversation: conversationRepo,
      sync: syncRepo,
    },
  };
}

export function createTestingCompositionRoot(options?: {
  deviceId?: string;
  aiProvider?: IAiProviderPort;
  cloudSyncProvider?: ICloudSyncProviderPort;
  credentialVault?: ISecureCredentialVaultPort;
  modelCatalog?: IAiModelCatalogPort;
}): StudyAppCompositionRoot {
  return createStudyAppCompositionRoot(
    options?.deviceId ?? 'test-device',
    options?.aiProvider,
    options?.cloudSyncProvider,
    {
      credentialVault: options?.credentialVault,
      modelCatalog: options?.modelCatalog,
    },
  );
}

export function createProductionCompositionRoot(
  sqliteConn: ISqliteConnection,
  options?: {
    deviceId?: string;
    aiProvider?: IAiProviderPort;
    cloudSyncProvider?: ICloudSyncProviderPort;
    credentialVault?: ISecureCredentialVaultPort;
    modelCatalog?: IAiModelCatalogPort;
    uow?: IUnitOfWork;
  },
): StudyAppCompositionRoot {
  const root = createStudyAppCompositionRoot(
    options?.deviceId,
    options?.aiProvider,
    options?.cloudSyncProvider,
    {
      credentialVault: options?.credentialVault,
      modelCatalog: options?.modelCatalog,
    },
  );

  const uow = options?.uow ?? new SqliteUnitOfWork(root.eventBus);

  const discRepo = new SqliteDisciplineRepository(sqliteConn);
  const subjRepo = new SqliteSubjectRepository(sqliteConn);
  const subtopicRepo = new SqliteSubtopicRepository(sqliteConn);
  const questionRepo = new SqliteQuestionRepository(sqliteConn);
  const simRepo = new SqliteSimulationRepository(sqliteConn);
  const attemptRepo = new SqliteAttemptRepository(sqliteConn);
  const wpRepo = new SqliteDerivedWeakPointRepository(sqliteConn);
  const convRepo = new SqliteConversationRepository(sqliteConn);
  const skillRepo = new SqliteSkillRepository(sqliteConn);
  const aiProvider = options?.aiProvider ?? new TauriGeminiAiProvider();
  const studyMaterialRepo = new SqliteStudyMaterialRepository(sqliteConn);
  const isTauriRuntime =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  const ragIndexRepo = new SqliteDerivedRagIndexRepository(
    sqliteConn,
    isTauriRuntime
      ? async (materialId, chunks) => {
          const { invoke } = await import('@tauri-apps/api/core');
          return invoke<number>('rag_replace_chunks_batch', { materialId, chunks });
        }
      : undefined,
  );

  const knowledgeApp = new KnowledgeApplicationService(discRepo, subjRepo, subtopicRepo, uow, root.clock);
  const rawQuestionApp = new QuestionApplicationService(questionRepo, uow);
  const questionApp = Object.assign(rawQuestionApp, {
    createPublishedQuestion: async (input: any) => {
      return rawQuestionApp.createQuestion({
        ...input,
        isDraft: false,
      });
    },
  });
  const simulationApp = new SimulationApplicationService(simRepo, questionRepo, uow);
  const attemptApp = new AttemptApplicationService(attemptRepo, simRepo, questionRepo, uow);
  const analyticsApp = new AnalyticsApplicationService(attemptRepo, wpRepo, root.repositories.recoveryTracker, root.eventBus);
  const aiApp = new AiApplicationService(
    uow,
    skillRepo,
    convRepo,
    aiProvider,
    root.clock,
    createStagedOperationApprover(simulationApp),
  );
  const ragApp = new RagApplicationService(uow, studyMaterialRepo, ragIndexRepo, root.clock);

  return {
    ...root,
    uow,
    knowledgeApp,
    questionApp,
    simulationApp: Object.assign(simulationApp, {
      startAttempt: async (arg1: any, arg2?: string) => {
        if (typeof arg1 === 'object' && arg1 !== null) return attemptApp.startAttempt(arg1.simulationId, arg1.attemptId);
        return attemptApp.startAttempt(arg1, arg2);
      },
      submitAnswer: async (arg1: any, arg2?: string, arg3?: any, arg4?: number) => {
        if (typeof arg1 === 'object' && arg1 !== null) return attemptApp.submitAnswer(arg1.attemptId, arg1.questionId, arg1.answer, arg1.deltaTimeSeconds ?? 0);
        return attemptApp.submitAnswer(arg1, arg2!, arg3!, arg4 ?? 0);
      },
      finishAttempt: async (arg1: any, arg2?: number) => {
        if (typeof arg1 === 'object' && arg1 !== null) return attemptApp.finishAttempt(arg1.attemptId, arg1.elapsedSeconds ?? 0);
        return attemptApp.finishAttempt(arg1, arg2 ?? 0);
      },
    }),
    attemptApp,
    analyticsApp,
    aiApp: Object.assign(aiApp, {
      askContextualTutor: root.aiApp.askContextualTutor,
    }),
    ragApp,
    repositories: {
      ...root.repositories,
      conversation: convRepo as any,
      skill: skillRepo as any,
      studyMaterial: studyMaterialRepo as any,
      derivedRagIndex: ragIndexRepo as any,
    },
  };
}

export function createRuntimeCompositionRoot(deviceId = 'dev-default'): StudyAppCompositionRoot {
  if (isTauriRuntime()) {
    return createProductionCompositionRoot(new TauriSqliteConnection(), { deviceId });
  }
  return createStudyAppCompositionRoot(deviceId);
}
