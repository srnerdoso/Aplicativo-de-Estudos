import { KnowledgeApplicationService } from '../../application/knowledge/KnowledgeApplicationService';
import { QuestionApplicationService } from '../../application/question/QuestionApplicationService';
import { SimulationApplicationService } from '../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../application/simulation/AttemptApplicationService';
import { AnalyticsApplicationService } from '../../application/analytics/AnalyticsApplicationService';
import { RagApplicationService } from '../../application/rag/RagUseCases';
import {
  AiApplicationService,
  AiToolExecutorPort,
  OnApproveStagedOperationPort,
} from '../../application/ai/AiUseCases';
import {
  ApproveStagedSimulationUseCase,
  StagedSimulationWithNewQuestionsPayload,
} from '../../application/ai/ApproveStagedSimulationUseCase';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { QuestionType } from '../../domain/question/QuestionSnapshot';
import { DifficultyLevelType } from '../../domain/shared/DifficultyLevel';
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
import { TauriLocalFolderSyncProvider, TauriMaterialFileCleanupAdapter } from '../sync/TauriLocalFolderSyncProvider';
import { IAiProviderPort, IConversationRepository } from '../../domain/ai/IAiRepositories';
import { IAttemptRepository } from '../../domain/simulation/IAttemptRepository';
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
import { SqliteKnowledgeRepository } from '../repositories/SqliteKnowledgeRepository';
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
import { InMemoryBackupStateAdapter } from '../lifecycle/InMemoryBackupStateAdapter';
import { SqliteBackupStateAdapter } from '../lifecycle/SqliteBackupStateAdapter';
import { TauriBackupArchiveAdapter } from '../lifecycle/TauriBackupArchiveAdapter';
import { SqliteSyncRepository } from '../repositories/sync/SqliteSyncRepository';
import { SqliteRecoveryTrackerRepository } from '../repositories/analytics/SqliteRecoveryTrackerRepository';
import { TauriLocalEmbeddingProvider } from '../rag/TauriLocalEmbeddingProvider';
import { SqliteSyncedSettingsRepository } from '../repositories/settings/SqliteSyncedSettingsRepository';
import { ISyncedSettingsRepository } from '../../domain/settings/ISyncedSettingsRepository';
import { createStagedOperationDispatcher } from '../../application/ai/StagedOperationHandlers';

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
  readonly syncedSettingsRepo?: ISyncedSettingsRepository;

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
  questionApp: QuestionApplicationService,
  knowledgeApp: KnowledgeApplicationService,
  approveStagedSimulation?: ApproveStagedSimulationUseCase,
): OnApproveStagedOperationPort {
  return createStagedOperationDispatcher({
    onCreateDraftSimulation: async (operation) => {
      const payload = JSON.parse(operation.payloadJson) as StagedSimulationWithNewQuestionsPayload;

      if (
        approveStagedSimulation &&
        Array.isArray(payload.newQuestions) &&
        payload.newQuestions.length > 0
      ) {
        await approveStagedSimulation.execute(payload);
        return;
      }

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
    },

    onCreateDraftQuestion: async (operation) => {
      const payload = JSON.parse(operation.payloadJson) as {
        id?: string;
        statement: string;
        kind?: QuestionType;
        difficulty?: DifficultyLevelType | string;
        disciplineId?: string;
        subjectId?: string | null;
        subtopicId?: string | null;
        explanation?: string;
        options?: Array<{ id: string; text: string; explanation?: string; pinned?: boolean }>;
        shuffleLocked?: boolean;
        correctOptionId?: string;
        correctOptionIds?: string[];
        trueFalseValue?: boolean;
        referenceAnswer?: string;
        expectedKeywords?: string[];
        tags?: string[];
        isDraft?: boolean;
      };

      let resolvedDisciplineId = payload.disciplineId;
      if (!resolvedDisciplineId) {
        const disciplines = await knowledgeApp.listDisciplines({ includeTrashed: false });
        if (disciplines.length > 0) {
          resolvedDisciplineId = disciplines[0].id;
        }
      }

      const classifications = resolvedDisciplineId
        ? [
            {
              disciplineId: resolvedDisciplineId,
              subjectId: payload.subjectId ?? null,
              subtopicId: payload.subtopicId ?? null,
              isPrimary: true,
            },
          ]
        : [];

      const isDraft = payload.isDraft ?? classifications.length === 0;
      const hasValidOptions = Array.isArray(payload.options) && payload.options.length >= 2;
      const resolvedKind: QuestionType =
        payload.kind ?? (hasValidOptions ? 'single_choice' : 'open_ended');
      const resolvedExpectedKeywords =
        resolvedKind === 'open_ended' && (!payload.expectedKeywords || payload.expectedKeywords.length === 0)
          ? ['conceito']
          : payload.expectedKeywords;
      const resolvedReferenceAnswer =
        resolvedKind === 'open_ended' && !payload.referenceAnswer
          ? payload.explanation || payload.statement
          : payload.referenceAnswer;

      await questionApp.createQuestion({
        id: payload.id,
        statement: payload.statement,
        kind: resolvedKind,
        difficulty: payload.difficulty ?? 'medium',
        explanation: payload.explanation,
        options: payload.options,
        shuffleLocked: payload.shuffleLocked,
        correctOptionId: payload.correctOptionId,
        correctOptionIds: payload.correctOptionIds,
        trueFalseValue: payload.trueFalseValue,
        referenceAnswer: resolvedReferenceAnswer,
        expectedKeywords: resolvedExpectedKeywords,
        classifications,
        originKind: 'ai_staged',
        tags: payload.tags,
        isDraft,
      });
    },

    onReorganizeKnowledgeTree: {
      execute: async (payload) => {
        for (const action of payload.actions) {
          if (action.action === 'create_discipline' && action.name) {
            await knowledgeApp.createDiscipline({ name: action.name });
          } else if (action.action === 'create_subject' && action.parentNodeId && action.name) {
            await knowledgeApp.createSubject({ disciplineId: action.parentNodeId, name: action.name });
          } else if (action.action === 'create_subtopic' && action.parentNodeId && action.name) {
            await knowledgeApp.createSubtopic({ subjectId: action.parentNodeId, name: action.name });
          }
        }
      },
    },

    onStudyPlanRecommendation: {
      execute: async () => {
        // Study plan recommendation validated and approved under AI-05 staging flow.
      },
    },
  });
}

function createAiToolExecutor(
  questionRepo: IQuestionRepository,
  analyticsApp: AnalyticsApplicationService,
  ragApp: RagApplicationService,
): AiToolExecutorPort {
  return async (toolName, args, context) => {
    if (toolName === 'search_questions') {
      if (context.spoilerProtectionActive) {
        return {
          blocked: true,
          reason: 'AI-03: anti-spoiler protection active during simulation attempt.',
        };
      }
      const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(args.limit, 20) : 10;
      const questions = await questionRepo.findByFilter({
        disciplineIds: Array.isArray(args.disciplineIds)
          ? args.disciplineIds.map(String)
          : undefined,
        subjectIds: Array.isArray(args.subjectIds) ? args.subjectIds.map(String) : undefined,
        difficulties: Array.isArray(args.difficulties)
          ? (args.difficulties.map(String) as DifficultyLevelType[])
          : undefined,
        limit,
      });
      return {
        count: questions.length,
        questions: questions.map((q) => ({
          id: q.id,
          statement: q.statement,
          kind: q.content.questionType,
          difficulty: q.difficulty.level,
          status: q.status,
        })),
      };
    }

    if (toolName === 'get_question') {
      const questionId = typeof args.questionId === 'string' ? args.questionId.trim() : '';
      if (!questionId) {
        return { found: false, message: 'questionId is required.' };
      }
      const question = await questionRepo.findById(questionId);
      if (!question) {
        return { found: false, questionId };
      }
      if (context.spoilerProtectionActive) {
        return {
          found: true,
          spoilerProtected: true,
          id: question.id,
          statement: question.statement,
          kind: question.content.questionType,
          difficulty: question.difficulty.level,
          status: question.status,
        };
      }
      return {
        found: true,
        spoilerProtected: false,
        id: question.id,
        statement: question.statement,
        kind: question.content.questionType,
        difficulty: question.difficulty.level,
        status: question.status,
        explanation: question.explanation,
      };
    }

    if (toolName === 'get_performance') {
      const periodDays =
        typeof args.periodDays === 'number' && args.periodDays > 0 ? args.periodDays : undefined;
      const [summary, weakPoints] = await Promise.all([
        analyticsApp.getDashboardSummary(periodDays),
        analyticsApp.listWeakPoints(),
      ]);
      return {
        globalAccuracyPercentage: summary.globalAccuracyPercentage,
        totalQuestionsAnswered: summary.totalQuestionsAnswered,
        weakPoints: weakPoints.slice(0, 10).map((wp) => ({
          nodeRefId: wp.nodeRefId,
          severityLevel: wp.severityLevel,
          severityScore: wp.severityScore,
          errorRate: wp.errorRate,
          sampleSize: wp.sampleSize,
        })),
      };
    }

    if (toolName === 'list_materials') {
      const query = typeof args.query === 'string' ? args.query : undefined;
      const format = typeof args.format === 'string' ? args.format : undefined;
      const limit = typeof args.limit === 'number' ? args.limit : undefined;
      const materials = await ragApp.listActiveMaterials({ query, format, limit });
      return {
        count: materials.length,
        materials,
      };
    }

    if (toolName === 'read_pdf') {
      const result = await ragApp.readMaterialContent({
        materialId: typeof args.materialId === 'string' ? args.materialId : undefined,
        titleQuery: typeof args.titleQuery === 'string' ? args.titleQuery : undefined,
        sectionPath: typeof args.sectionPath === 'string' ? args.sectionPath : undefined,
        chunkOffset: typeof args.chunkOffset === 'number' ? args.chunkOffset : undefined,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
      });
      return result as unknown as Record<string, unknown>;
    }

    if (toolName === 'search_documents') {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { count: 0, references: [] };
      }
      const topK = typeof args.topK === 'number' && args.topK > 0 ? Math.min(args.topK, 10) : 5;
      const references = await ragApp.searchHybridRag(query, topK);
      return {
        count: references.length,
        references: references.map((ref) => ({
          materialId: ref.materialId,
          materialTitle: ref.materialTitle,
          headingPath: ref.headingPath,
          excerpt: ref.excerpt,
          rrfScore: ref.rrfScore,
        })),
      };
    }

    return {
      status: 'unsupported',
      message: `Tool '${toolName}' has no registered executor.`,
    };
  };
}

export function isTauriRuntime(): boolean {
  return (
    (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) ||
    (typeof globalThis !== 'undefined' && '__TAURI_INTERNALS__' in globalThis)
  );
}

function attachContextualTutor(
  rawAiApp: AiApplicationService,
  convRepo: IConversationRepository,
  attemptRepo: IAttemptRepository,
) {
  return Object.assign(rawAiApp, {
    askContextualTutor: async (input: {
      conversationId: string;
      userQuestion: string;
      contextQuestionId?: string;
    }) => {
      const conv = await convRepo.findById(input.conversationId);
      if (!conv) {
        await rawAiApp.startConversation(input.conversationId);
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
  const approveStagedSimUseCase = new ApproveStagedSimulationUseCase(
    uow,
    questionRepo,
    simulationRepo,
    knowledgeRepo,
    clock,
  );
  const rawAiApp = new AiApplicationService(
    uow,
    skillRepo,
    conversationRepo,
    effectiveAiProvider,
    clock,
    createStagedOperationApprover(baseSimulationApp, rawQuestionApp, knowledgeApp, approveStagedSimUseCase),
    createAiToolExecutor(questionRepo, analyticsApp, ragApp),
  );

  const aiApp = attachContextualTutor(rawAiApp, conversationRepo, attemptRepo);

  const backupStatePort = new InMemoryBackupStateAdapter([
    knowledgeRepo,
    questionRepo,
    simulationRepo,
    attemptRepo,
    studyMaterialRepo,
    skillRepo,
    conversationRepo,
    syncRepo,
  ]);

  const tauriActive = isTauriRuntime;
  const tauriMaterialCleanup = tauriActive ? new TauriMaterialFileCleanupAdapter() : undefined;
  const lifecycleApp = new LifecycleApplicationService(uow, knowledgeRepo, questionRepo, clock, {
    simulationRepo,
    studyMaterialRepo,
    derivedRagIndexRepo,
    syncRepo,
    deviceId,
    backupStatePort,
    onAfterBackupRestore: async () => {
      await analyticsApp.rebuildDerivedWeakPoints();
    },
  });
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
  const knowledgeRepo = new SqliteKnowledgeRepository(discRepo, subjRepo, subtopicRepo);
  const questionRepo = new SqliteQuestionRepository(sqliteConn);
  const simRepo = new SqliteSimulationRepository(sqliteConn);
  const attemptRepo = new SqliteAttemptRepository(sqliteConn);
  const wpRepo = new SqliteDerivedWeakPointRepository(sqliteConn);
  const recoveryTrackerRepo = new SqliteRecoveryTrackerRepository(sqliteConn);
  const convRepo = new SqliteConversationRepository(sqliteConn);
  const skillRepo = new SqliteSkillRepository(sqliteConn);
  const syncRepo = new SqliteSyncRepository(sqliteConn);
  const syncedSettingsRepo = new SqliteSyncedSettingsRepository(sqliteConn);
  const aiProvider = options?.aiProvider ?? new TauriGeminiAiProvider();
  const studyMaterialRepo = new SqliteStudyMaterialRepository(sqliteConn);
  const embeddingProvider = new TauriLocalEmbeddingProvider();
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
  const simulationApp = new SimulationApplicationService(simRepo, questionRepo, uow, attemptRepo);
  const attemptApp = new AttemptApplicationService(attemptRepo, simRepo, questionRepo, uow);
  const analyticsApp = new AnalyticsApplicationService(attemptRepo, wpRepo, recoveryTrackerRepo, root.eventBus);
  const ragApp = new RagApplicationService(uow, studyMaterialRepo, ragIndexRepo, root.clock, embeddingProvider);
  const sqliteApproveStagedSimUseCase = new ApproveStagedSimulationUseCase(
    uow,
    questionRepo,
    simRepo,
    discRepo,
    root.clock,
  );
  const aiApp = new AiApplicationService(
    uow,
    skillRepo,
    convRepo,
    aiProvider,
    root.clock,
    createStagedOperationApprover(simulationApp, rawQuestionApp, knowledgeApp, sqliteApproveStagedSimUseCase),
    createAiToolExecutor(questionRepo, analyticsApp, ragApp),
  );
  const sqliteBackupStatePort = new SqliteBackupStateAdapter(sqliteConn, uow);
  const backupArchiveStorage = isTauriRuntime
    ? new TauriBackupArchiveAdapter(async (cmd, args) => {
        const { invoke } = await import('@tauri-apps/api/core');
        return invoke(cmd, args);
      })
    : undefined;

  const tauriActive = isTauriRuntime;
  const tauriMaterialCleanup = tauriActive ? new TauriMaterialFileCleanupAdapter() : undefined;
  const lifecycleApp = new LifecycleApplicationService(
    uow,
    knowledgeRepo,
    questionRepo,
    root.clock,
    {
      simulationRepo: simRepo,
      attemptRepo,
      studyMaterialRepo,
      derivedRagIndexRepo: ragIndexRepo,
      skillRepo,
      conversationRepo: convRepo,
      syncRepo,
      deviceId: options?.deviceId ?? 'dev-default',
      backupStatePort: sqliteBackupStatePort,
      backupArchiveStorage,
      materialFileCleanup: tauriMaterialCleanup,
      onAfterBackupRestore: async () => {
        await analyticsApp.rebuildDerivedWeakPoints();
      },
    },
  );
  const defaultSyncProvider: ICloudSyncProviderPort = tauriActive
    ? new TauriLocalFolderSyncProvider({
        getTargetFolder: () => {
          try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('studyapp.syncConnection') : null;
            if (!raw) return null;
            const parsed = JSON.parse(raw) as { providerId?: string; connected?: boolean; targetLabel?: string };
            return parsed.connected && parsed.providerId === 'local_folder' && parsed.targetLabel
              ? parsed.targetLabel
              : null;
          } catch {
            return null;
          }
        },
      })
    : new FakeCloudSyncProvider();
  const syncApp = new SyncApplicationService(
    uow,
    syncRepo,
    options?.cloudSyncProvider ?? defaultSyncProvider,
    root.clock,
    syncRepo,
    {
      materialFileCleanup: tauriMaterialCleanup,
      onMaterialDeleted: async (materialId) => {
        await ragIndexRepo.deleteChunksForMaterial(materialId);
      },
    },
  );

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
    aiApp: attachContextualTutor(aiApp, convRepo, attemptRepo),
    ragApp,
    lifecycleApp,
    syncApp,
    syncedSettingsRepo,
    repositories: {
      ...root.repositories,
      knowledge: knowledgeRepo as any,
      question: questionRepo as any,
      simulation: simRepo as any,
      attempt: attemptRepo as any,
      derivedWeakPoint: wpRepo as any,
      recoveryTracker: recoveryTrackerRepo as any,
      conversation: convRepo as any,
      skill: skillRepo as any,
      studyMaterial: studyMaterialRepo as any,
      derivedRagIndex: ragIndexRepo as any,
      sync: syncRepo as any,
    },
  };
}

export function createRuntimeCompositionRoot(deviceId = 'dev-default'): StudyAppCompositionRoot {
  if (isTauriRuntime()) {
    return createProductionCompositionRoot(new TauriSqliteConnection(), { deviceId });
  }
  return createStudyAppCompositionRoot(deviceId);
}
