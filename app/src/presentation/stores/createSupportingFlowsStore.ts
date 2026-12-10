import { createStore } from 'zustand/vanilla';
import {
  DocumentChunk,
  RAGReference,
  StudyMaterial,
  StudyMaterialFormat,
} from '../../domain/rag/StudyMaterialModels';
import {
  IDocumentExtractorPort,
  TauriDocumentExtractor,
} from '../../infrastructure/rag/TauriDocumentExtractor';
import {
  ChatMessage,
  Conversation,
  isAiRequestCancelledError,
  Skill,
  SpecialistAgentRole,
  StagedOperation,
} from '../../domain/ai/AiDomainModels';
import { PromptReferenceParser } from '../../domain/ai/PromptReferenceParser';
import { AgentActivityStep } from '../../application/ai/AiUseCases';
import { BackupSnapshot, DuplicateCheckResult } from '../../domain/lifecycle/LifecycleDomainModels';
import { TrashedEntityType, TrashedItemDto } from '../../application/lifecycle/LifecycleUseCases';
import { SyncConflict, SyncItemDescriptor } from '../../domain/sync/SyncDomainModels';
import { PullReconcileResult } from '../../application/sync/SyncUseCases';
import {
  LocalDeviceSettings,
  AccessibilityPreferences,
  LocalAiProvider,
  OllamaRuntimeOptions,
  createDefaultOllamaRuntimeOptions,
} from '../../domain/settings/LocalDeviceSettings';
import {
  listOllamaModels,
  OllamaModelDescriptor,
} from '../../infrastructure/ai/TauriGeminiAiProvider';
import { CredentialVaultRef } from '../../domain/security/CredentialVaultRef';
import { InMemoryCredentialVault } from '../../infrastructure/security/InMemoryCredentialVault';
import { StudyAppCompositionRoot } from '../../infrastructure/composition/CompositionRoot';
import { AiModelDescriptor, DEFAULT_STATIC_AI_MODELS } from '../../domain/ai/AiModelDescriptor';
import {
  AiApiTier,
  DEFAULT_CURATED_GEMINI_MODEL_ID,
  getCuratedGeminiModelsForTier,
} from '../../domain/ai/curatedGeminiModels';
import { StaticAiModelCatalog } from '../../infrastructure/ai/StaticAiModelCatalog';
import {
  BrowserLocalDeviceSettingsStorage,
  LocalDeviceSettingsStoragePort,
} from '../../infrastructure/settings/LocalDeviceSettingsStorage';
import {
  BrowserSyncConnectionStorage,
  DISCONNECTED_SYNC_STATE,
  getSyncProviderDescriptor,
  isValidSyncTargetLabel,
  sanitizeSyncConnectionState,
  SyncConnectionState,
  SyncConnectionStoragePort,
  SyncProviderId,
} from '../../infrastructure/sync/SyncProviderRegistry';
import {
  ISyncTargetValidatorPort,
  TauriSyncTargetValidator,
} from '../../infrastructure/sync/TauriSyncTargetValidator';
import { toFriendlyAiError } from '../features/ai/toFriendlyAiError';

const AI_API_TIER_STORAGE_KEY = 'studyapp.aiApiTier';
const GLOBAL_AI_MODEL_STORAGE_KEY = 'studyapp.globalAiModel';

function loadPersistedAiApiTier(): AiApiTier {
  try {
    const raw = globalThis.localStorage?.getItem(AI_API_TIER_STORAGE_KEY);
    return raw === 'paid' ? 'paid' : 'free';
  } catch {
    return 'free';
  }
}

function savePersistedAiApiTier(tier: AiApiTier): void {
  try {
    globalThis.localStorage?.setItem(AI_API_TIER_STORAGE_KEY, tier);
  } catch {
    // ignore storage errors in non-browser or restricted environments
  }
}

function loadPersistedGlobalAiModel(availableModels: readonly AiModelDescriptor[]): string {
  try {
    const raw = globalThis.localStorage?.getItem(GLOBAL_AI_MODEL_STORAGE_KEY)?.trim();
    if (raw && availableModels.some((m) => m.id === raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CURATED_GEMINI_MODEL_ID;
}

function savePersistedGlobalAiModel(modelId: string): void {
  try {
    globalThis.localStorage?.setItem(GLOBAL_AI_MODEL_STORAGE_KEY, modelId);
  } catch {
    // ignore storage errors
  }
}

export type ModelCatalogStatus = 'idle' | 'loading' | 'ready' | 'stale' | 'error';

export type RagIndexingStage = 'idle' | 'extracting' | 'chunking' | 'saving' | 'done' | 'error';

export interface RagIndexingProgress {
  active: boolean;
  stage: RagIndexingStage;
  percent: number;
  materialTitle: string;
  message: string;
}

export interface SupportingFlowsState {
  // --- BC-04: RAG Local & Citações ---
  studyMaterials: StudyMaterial[];
  ragCitations: RAGReference[];
  isSearchingRag: boolean;
  isIndexingMaterial: boolean;
  ragIndexingProgress: RagIndexingProgress | null;
  ragSuccessMessage: string | null;
  ragError: string | null;
  dismissRagIndexingToast: () => void;
  loadStudyMaterials: () => Promise<void>;
  indexStudyMaterial: (input: {
    id: string;
    title: string;
    extractedText: string;
    format?: StudyMaterialFormat;
    filePath?: string;
    fileSizeBytes?: number;
  }) => Promise<void>;
  indexStudyMaterialFile: (file: File, customTitle?: string) => Promise<void>;
  searchMaterials: (query: string, topK?: number) => Promise<void>;
  clearCitations: () => void;
  inspectedMaterial: StudyMaterial | null;
  inspectedMaterialChunks: ReadonlyArray<DocumentChunk>;
  isLoadingMaterialChunks: boolean;
  inspectedChunksError: string | null;
  openMaterialChunksViewer: (materialId: string) => Promise<void>;
  closeMaterialChunksViewer: () => void;
  trashStudyMaterial: (materialId: string) => Promise<void>;

  // --- BC-05: IA Tutor, Anti-Spoiler & Staging ---
  conversations: Conversation[];
  isLoadingConversations: boolean;
  activeConversationId: string | null;
  chatMessages: ChatMessage[];
  stagedOperations: StagedOperation[];
  aiActivitySteps: ReadonlyArray<AgentActivityStep>;
  isAiProcessing: boolean;
  spoilerProtectionActive: boolean;
  aiError: string | null;
  skills: ReadonlyArray<Skill>;
  isLoadingSkills: boolean;
  skillsError: string | null;
  loadConversations: () => Promise<void>;
  selectConversation: (conversationId: string) => Promise<void>;
  startNewConversation: () => void;
  startAiConversation: (id?: string, title?: string) => Promise<string>;
  renameConversation: (conversationId: string, newTitle: string) => Promise<void>;
  sendAiMessage: (
    message: string,
    contextQuestionIdOrOptions?:
      | string
      | {
          contextQuestionId?: string;
          skillIds?: ReadonlyArray<string>;
          materialIds?: ReadonlyArray<string>;
        },
  ) => Promise<'sent' | 'cancelled'>;
  cancelAiMessage: () => string | null;
  editAndResendAiMessage: (
    messageId: string,
    nextContent: string,
    options?: {
      contextQuestionId?: string;
      skillIds?: ReadonlyArray<string>;
      materialIds?: ReadonlyArray<string>;
    },
  ) => Promise<'sent' | 'cancelled'>;
  generateQuestionDraft: (summary: string, questionDataJson: string) => Promise<StagedOperation>;
  resolveStagedOperation: (
    operationId: string,
    decision: 'approved' | 'rejected',
  ) => Promise<StagedOperation | null>;
  updateStagedOperationPayload: (
    operationId: string,
    nextPayloadJson: string,
  ) => Promise<void>;
  loadSkills: () => Promise<void>;
  toggleSkillEnabled: (skillId: string, enabled: boolean) => Promise<void>;
  registerSkill: (input: {
    name: string;
    slug: string;
    description: string;
    targetAgent: SpecialistAgentRole;
    systemPromptTemplate: string;
    allowedTools: ReadonlyArray<string>;
  }) => Promise<void>;

  // --- BC-06: Ciclo de Vida, Lixeira & Deduplicação ---
  activeTrashBatchId: string | null;
  trashedItems: TrashedItemDto[];
  backupSnapshots: BackupSnapshot[];
  duplicateCandidates: DuplicateCheckResult[];
  isProcessingLifecycle: boolean;
  lifecycleError: string | null;
  lifecycleSuccessMessage: string | null;
  loadTrashedItems: () => Promise<void>;
  moveDisciplineToTrashCascade: (disciplineId: string, trashBatchId?: string) => Promise<string>;
  restoreBatchFromTrash: (trashBatchId: string) => Promise<void>;
  restoreTrashedItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  permanentlyDeleteTrashedItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  loadBackupSnapshots: () => Promise<void>;
  createManualBackup: (label?: string) => Promise<BackupSnapshot>;
  restoreBackupSnapshot: (backupId: string) => Promise<void>;
  checkImportDuplicates: (statements: ReadonlyArray<string>) => Promise<DuplicateCheckResult[]>;

  // --- BC-07: Sincronização & Resolução de Conflitos ---
  syncConnection: SyncConnectionState;
  syncStatus: 'idle' | 'connecting' | 'syncing' | 'conflict_detected' | 'error';
  pendingConflicts: SyncConflict[];
  selectedConflict: SyncConflict | null;
  isSyncing: boolean;
  isConnectingSync: boolean;
  syncError: string | null;
  lastSyncMessage: string | null;
  connectSyncProvider: (providerId: SyncProviderId, targetLabel?: string) => Promise<void>;
  disconnectSyncProvider: () => void;
  pullAndReconcile: (deviceId: string, localItems?: Map<string, SyncItemDescriptor>) => Promise<PullReconcileResult>;
  selectConflict: (conflict: SyncConflict | null) => void;
  resolveSyncConflict: (conflictId: string, resolvedPayloadJson: string) => Promise<void>;

  // --- BC-08: Preferências de Acessibilidade, Tema & Credenciais de IA (BYOK) ---
  deviceSettings: LocalDeviceSettings;
  updateAccessibilityPreferences: (prefs: Partial<AccessibilityPreferences>) => void;
  activeAiProvider: string;
  aiApiTier: AiApiTier;
  globalAiModel: string;
  hasConfiguredAiKey: boolean;
  credentialError: string | null;
  availableAiModels: ReadonlyArray<AiModelDescriptor>;
  modelCatalogStatus: ModelCatalogStatus;
  modelCatalogFetchedAt: number | null;
  modelCatalogWarning: string | null;
  refreshAiModelCatalog: (forceRefresh?: boolean) => Promise<void>;
  hydrateCredentialStatus: (provider?: string) => Promise<boolean>;
  saveAiApiKey: (rawApiKey: string, provider?: string) => Promise<void>;
  removeAiApiKey: (provider?: string) => Promise<void>;
  setAiApiTier: (tier: AiApiTier) => void;
  setGlobalAiModel: (modelId: string) => void;
  ollamaModels: ReadonlyArray<OllamaModelDescriptor>;
  isLoadingOllamaModels: boolean;
  ollamaError: string | null;
  setAiProvider: (provider: LocalAiProvider) => void;
  setOllamaBaseUrl: (baseUrl: string) => void;
  setOllamaModel: (modelId: string) => void;
  setOllamaFallbackOnQuota: (enabled: boolean) => void;
  setOllamaOptions: (options: OllamaRuntimeOptions) => void;
  resetOllamaOptions: () => void;
  refreshOllamaModels: (options?: { silent?: boolean }) => Promise<void>;
}

function computeContentFingerprint(text: string): string {
  // Deterministic FNV-1a 64-bit-like hex fingerprint for synchronous content deduplication
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `sha256-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${text.length}`;
}

function stripFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

export function upsertAgentActivityStep(
  steps: ReadonlyArray<AgentActivityStep>,
  nextStep: AgentActivityStep,
): AgentActivityStep[] {
  const existingIndex = steps.findIndex((s) => s.id === nextStep.id);
  if (existingIndex === -1) {
    return [...steps, nextStep];
  }
  const updated = [...steps];
  updated[existingIndex] = nextStep;
  return updated;
}

function buildSyncDescriptorFromEntity(
  entityType: string,
  entity: unknown,
): SyncItemDescriptor | null {
  if (!entity || typeof entity !== 'object') return null;
  const record = entity as Record<string, unknown>;
  const entityId = typeof record.id === 'string' ? record.id : null;
  if (!entityId) return null;

  const syncMeta = (record.syncMetadata ?? record.sync ?? {}) as Record<string, unknown>;
  const syncRevision = String(syncMeta.revision ?? syncMeta.syncRevision ?? '1');
  const syncBaseRevision =
    syncMeta.baseRevision !== undefined && syncMeta.baseRevision !== null
      ? String(syncMeta.baseRevision)
      : syncMeta.syncBaseRevision !== undefined && syncMeta.syncBaseRevision !== null
        ? String(syncMeta.syncBaseRevision)
        : null;
  const payloadJson = JSON.stringify(record);
  const syncContentHash = String(
    syncMeta.contentHash ?? syncMeta.syncContentHash ?? computeContentFingerprint(payloadJson),
  );

  return {
    entityType,
    entityId,
    syncRevision,
    syncBaseRevision,
    syncContentHash,
    payloadJson,
  };
}

async function loadRealLocalSyncItems(
  root: StudyAppCompositionRoot,
): Promise<Map<string, SyncItemDescriptor>> {
  if (typeof root.syncApp.loadLocalItems === 'function') {
    const fromPort = await root.syncApp.loadLocalItems();
    if (fromPort.size > 0) {
      return fromPort;
    }
  }

  const items = new Map<string, SyncItemDescriptor>();
  const addList = (entityType: string, list: ReadonlyArray<unknown> | undefined) => {
    if (!Array.isArray(list)) return;
    for (const entity of list) {
      const desc = buildSyncDescriptorFromEntity(entityType, entity);
      if (desc) {
        items.set(`${entityType}:${desc.entityId}`, desc);
      }
    }
  };

  const repos = root.repositories as Record<string, any> | undefined;
  if (!repos) return items;

  const [disciplines, questions, simulations, attempts, studyMaterials, skills, conversations] =
    await Promise.all([
      typeof repos.knowledge?.listDisciplines === 'function'
        ? repos.knowledge.listDisciplines(true).catch(() => [])
        : Promise.resolve([]),
      typeof repos.question?.search === 'function'
        ? repos.question.search({ includeTrashed: true }).catch(() => [])
        : Promise.resolve([]),
      typeof repos.simulation?.listAll === 'function'
        ? repos.simulation.listAll(true).catch(() => [])
        : Promise.resolve([]),
      typeof repos.attempt?.listAll === 'function'
        ? repos.attempt.listAll().catch(() => [])
        : Promise.resolve([]),
      typeof repos.studyMaterial?.listAll === 'function'
        ? repos.studyMaterial.listAll(true).catch(() => [])
        : Promise.resolve([]),
      typeof repos.skill?.listAll === 'function'
        ? repos.skill.listAll().catch(() => [])
        : Promise.resolve([]),
      typeof repos.conversation?.listAll === 'function'
        ? repos.conversation.listAll().catch(() => [])
        : Promise.resolve([]),
    ]);

  addList('disciplines', disciplines);
  addList('questions', questions);
  addList('simulations', simulations);
  addList('attempts', attempts);
  addList('study_materials', studyMaterials);
  addList('skills', skills);
  addList('ai_conversations', conversations);

  const syncedSettingsRepo = (root as unknown as {
    syncedSettingsRepo?: { findById: (id: string) => Promise<unknown | null> };
  }).syncedSettingsRepo;
  if (typeof syncedSettingsRepo?.findById === 'function') {
    try {
      const settings = await syncedSettingsRepo.findById('synced_settings');
      if (settings) {
        addList('synced_settings', [settings]);
      }
    } catch {
      // ignore if synced_settings table is not yet initialized
    }
  }

  return items;
}

export interface TitleRefinementDispatchPlan {
  readonly provider: LocalAiProvider;
  readonly modelId: string;
  readonly ollamaBaseUrl: string;
  readonly fallbackToOllamaOnQuota: boolean;
  readonly ollamaFallbackModel?: string;
  readonly ollamaOptions?: OllamaRuntimeOptions;
}

export function resolveTitleRefinementDispatch(params: {
  readonly aiProvider: LocalAiProvider;
  readonly hasConfiguredAiKey: boolean;
  readonly globalAiModel: string;
  readonly ollamaModel: string;
  readonly fallbackOllamaModelId?: string;
  readonly ollamaBaseUrl: string;
  readonly ollamaFallbackOnQuota: boolean;
  readonly ollamaOptions?: OllamaRuntimeOptions;
}): TitleRefinementDispatchPlan | null {
  if (params.aiProvider === 'ollama') {
    const resolvedModel = (params.ollamaModel || params.fallbackOllamaModelId || '').trim();
    if (!resolvedModel) {
      return null;
    }
    return {
      provider: 'ollama',
      modelId: resolvedModel,
      ollamaBaseUrl: params.ollamaBaseUrl,
      fallbackToOllamaOnQuota: false,
      ollamaFallbackModel: undefined,
      ollamaOptions: params.ollamaOptions,
    };
  }

  if (!params.hasConfiguredAiKey) {
    return null;
  }

  const fallbackModel = (params.ollamaModel || params.fallbackOllamaModelId || '').trim() || undefined;

  return {
    provider: 'gemini',
    modelId: params.globalAiModel,
    ollamaBaseUrl: params.ollamaBaseUrl,
    fallbackToOllamaOnQuota: params.ollamaFallbackOnQuota,
    ollamaFallbackModel: fallbackModel,
    ollamaOptions: params.ollamaOptions,
  };
}

export function createSupportingFlowsStore(
  root: StudyAppCompositionRoot,
  settingsStorage: LocalDeviceSettingsStoragePort = new BrowserLocalDeviceSettingsStorage(),
  syncConnectionStorage: SyncConnectionStoragePort = new BrowserSyncConnectionStorage(),
  documentExtractor: IDocumentExtractorPort = new TauriDocumentExtractor(),
  syncTargetValidator: ISyncTargetValidatorPort = new TauriSyncTargetValidator(),
  listOllamaModelsFn: (baseUrl?: string) => Promise<OllamaModelDescriptor[]> = listOllamaModels,
) {
  let ollamaModelsRequestSeq = 0;
  let activeAiAbortController: AbortController | null = null;
  let activeAiOperationSeq = 0;
  let activeAiRollbackSnapshot: {
    promptToRestore: string | null;
    previousMessages: ChatMessage[];
    previousStagedOperations: StagedOperation[];
  } | null = null;

  const prepareTutorContext = async (params: {
    message: string;
    contextQuestionId?: string;
    skillIds?: ReadonlyArray<string>;
    materialIds?: ReadonlyArray<string>;
    isCurrentOp: () => boolean;
    set: (
      partial:
        | Partial<SupportingFlowsState>
        | ((state: SupportingFlowsState) => Partial<SupportingFlowsState>),
    ) => void;
    get: () => SupportingFlowsState;
  }) => {
    const { message, contextQuestionId, skillIds, materialIds, isCurrentOp, set, get } = params;

    if (get().skills.length === 0 && typeof root.aiApp.ensureBuiltinSkills === 'function') {
      try {
        const skills = await root.aiApp.ensureBuiltinSkills();
        if (!isCurrentOp()) return null;
        set({ skills });
      } catch {
        // ignore in partial mocks
      }
    }
    if (!isCurrentOp()) return null;

    const activeAttempt = await root.attemptApp.getActiveAttempt();
    if (!isCurrentOp()) return null;

    let attemptContext: any = undefined;
    if (activeAttempt) {
      const snapshot = activeAttempt.snapshots.find((s) => s.questionId === contextQuestionId);
      const orderedOpts = snapshot
        ? typeof snapshot.getOrderedOptions === 'function'
          ? snapshot.getOrderedOptions()
          : snapshot.options ?? []
        : [];
      const displayedOptions =
        orderedOpts.length > 0
          ? orderedOpts.map((opt, idx) => ({
              label: idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1),
              text: opt.text,
            }))
          : undefined;
      attemptContext = {
        hasActiveAttempt: true,
        activeAttemptQuestionIds: activeAttempt.snapshots.map((s) => s.questionId),
        requestedQuestionId: contextQuestionId ?? null,
        statement: snapshot?.statement || 'Simulado em andamento',
        officialAnswerExplanation: snapshot?.explanation ?? null,
        displayedOptions,
      };
    }

    const parsedRefs = PromptReferenceParser.parse(message, {
      skills: (get().skills ?? []).filter((s) => s.enabled),
      materials: (get().studyMaterials ?? []).map((m) => ({ id: m.id, title: m.title })),
    });
    const combinedSkillIds = Array.from(
      new Set([...(skillIds ?? []), ...parsedRefs.resolvedSkillIds]),
    );
    const combinedMaterialIds = Array.from(
      new Set([...(materialIds ?? []), ...parsedRefs.resolvedMaterialIds]),
    );

    let ragContext: Array<{ materialTitle: string; headingPath: string; excerpt: string }> = [];
    try {
      const ragQuery = parsedRefs.cleanedQuery || message;
      const citations =
        combinedMaterialIds.length > 0
          ? await root.ragApp.searchHybridRag(ragQuery, 6, combinedMaterialIds)
          : await root.ragApp.searchHybridRag(ragQuery, 4);
      if (!isCurrentOp()) return null;
      ragContext = citations.map((c) => ({
        materialTitle: c.materialTitle,
        headingPath: c.headingPath,
        excerpt: c.excerpt,
      }));
      set((state) => ({
        aiActivitySteps: upsertAgentActivityStep(state.aiActivitySteps, {
          id: 'rag-search',
          kind: 'rag_search',
          label:
            ragContext.length > 0
              ? `Busca RAG concluída (${ragContext.length} trecho${ragContext.length > 1 ? 's' : ''})`
              : 'Busca RAG concluída (sem trechos relevantes)',
          status: 'done',
          timestamp: new Date().toISOString(),
        }),
      }));
    } catch (err: unknown) {
      if (!isCurrentOp()) return null;
      logRagAutoSearchFailure(err);
      ragContext = [];
      set((state) => ({
        aiActivitySteps: upsertAgentActivityStep(state.aiActivitySteps, {
          id: 'rag-search',
          kind: 'rag_search',
          label: 'Busca RAG indisponível',
          status: 'error',
          timestamp: new Date().toISOString(),
        }),
      }));
    }

    return {
      attemptContext,
      combinedSkillIds,
      ragContext,
    };
  };
  const credentialVault = root.credentialVault ?? new InMemoryCredentialVault();
  const modelCatalog = root.modelCatalog ?? new StaticAiModelCatalog();
  const initialDeviceSettings = settingsStorage.load('device-local');
  const loadedSyncConnection = syncConnectionStorage.load();
  const sanitizedLoaded = sanitizeSyncConnectionState(loadedSyncConnection);
  const hadInvalidPersistedSync =
    sanitizedLoaded.hadInvalidPersistedConnection ||
    Boolean(syncConnectionStorage.hadInvalidPersistedConnection?.());
  if (sanitizedLoaded.hadInvalidPersistedConnection) {
    syncConnectionStorage.clear();
  }
  const initialSyncConnection: SyncConnectionState = sanitizedLoaded.state.connected
    ? sanitizedLoaded.state
    : { ...DISCONNECTED_SYNC_STATE };
  const initialSyncError: string | null = hadInvalidPersistedSync
    ? 'A configuração anterior de sincronização tinha um destino inválido e foi desconectada. Informe uma pasta válida e reconecte.'
    : null;
  const initialAiApiTier = loadPersistedAiApiTier();
  const initialAvailableAiModels = [...getCuratedGeminiModelsForTier(initialAiApiTier)];
  const initialGlobalAiModel = loadPersistedGlobalAiModel(initialAvailableAiModels);

  return createStore<SupportingFlowsState>((set, get) => ({
    // BC-04 State
    studyMaterials: [],
    ragCitations: [],
    isSearchingRag: false,
    isIndexingMaterial: false,
    ragIndexingProgress: null,
    ragSuccessMessage: null,
    ragError: null,

    dismissRagIndexingToast: () => set({ ragIndexingProgress: null }),

    loadStudyMaterials: async () => {
      try {
        const list = await root.repositories.studyMaterial.listAll(false);
        set({ studyMaterials: list });
      } catch (err: unknown) {
        set({ ragError: err instanceof Error ? err.message : String(err) });
      }
    },

    indexStudyMaterial: async (input) => {
      const trimmedTitle = input.title.trim();
      const displayTitle = trimmedTitle || 'Material';
      set({
        isIndexingMaterial: true,
        ragError: null,
        ragSuccessMessage: null,
        ragIndexingProgress: {
          active: true,
          stage: 'chunking',
          percent: 55,
          materialTitle: displayTitle,
          message: 'Segmentando conteúdo em chunks...',
        },
      });
      try {
        const trimmedText = input.extractedText.trim();
        if (!trimmedTitle) {
          throw new Error('Informe um título para o material antes de indexar.');
        }
        if (!trimmedText) {
          throw new Error('Informe o conteúdo textual ou selecione um arquivo válido.');
        }

        const contentSha256 = computeContentFingerprint(trimmedText);
        const saved = await root.ragApp.registerAndIndexMaterial({
          id: input.id,
          title: trimmedTitle,
          format: input.format || 'md',
          filePath: input.filePath || `materials/${input.id}.${input.format || 'md'}`,
          contentSha256,
          fileSizeBytes: input.fileSizeBytes ?? new TextEncoder().encode(trimmedText).byteLength,
          associations: [],
          extractedText: trimmedText,
        });

        set({
          ragIndexingProgress: {
            active: true,
            stage: 'saving',
            percent: 85,
            materialTitle: saved.title,
            message: 'Salvando índice e atualizando biblioteca...',
          },
        });

        const list = await root.repositories.studyMaterial.listAll(false);
        const wasDuplicate = saved.id !== input.id;
        const doneMessage = wasDuplicate
          ? `Material já estava indexado como "${saved.title}".`
          : `Material "${saved.title}" indexado com sucesso.`;
        set({
          studyMaterials: list,
          ragSuccessMessage: doneMessage,
          ragIndexingProgress: {
            active: false,
            stage: 'done',
            percent: 100,
            materialTitle: saved.title,
            message: doneMessage,
          },
        });
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        set({
          ragError: errorMsg,
          ragIndexingProgress: {
            active: false,
            stage: 'error',
            percent: 0,
            materialTitle: displayTitle,
            message: errorMsg,
          },
        });
        throw err;
      } finally {
        set({ isIndexingMaterial: false });
      }
    },

    indexStudyMaterialFile: async (file, customTitle) => {
      const title = (customTitle?.trim() || stripFileExtension(file.name)).trim() || file.name;
      set({
        isIndexingMaterial: true,
        ragError: null,
        ragSuccessMessage: null,
        ragIndexingProgress: {
          active: true,
          stage: 'extracting',
          percent: 25,
          materialTitle: title,
          message: 'Extraindo texto do arquivo...',
        },
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const extracted = await documentExtractor.extractFromFile({
          name: file.name,
          bytes,
        });

        await get().indexStudyMaterial({
          id: `mat-${Date.now()}`,
          title,
          format: extracted.format,
          filePath: `materials/${file.name}`,
          fileSizeBytes: bytes.byteLength || extracted.charCount,
          extractedText: extracted.extractedText,
        });
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        set({
          ragError: errorMsg,
          ragIndexingProgress: {
            active: false,
            stage: 'error',
            percent: 0,
            materialTitle: title,
            message: errorMsg,
          },
        });
        throw err;
      } finally {
        set({ isIndexingMaterial: false });
      }
    },

    searchMaterials: async (query, topK = 5) => {
      set({ isSearchingRag: true, ragError: null });
      try {
        const citations = await root.ragApp.searchHybridRag(query, topK);
        set({ ragCitations: citations });
      } catch (err: unknown) {
        set({ ragError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isSearchingRag: false });
      }
    },

    clearCitations: () => set({ ragCitations: [] }),

    inspectedMaterial: null,
    inspectedMaterialChunks: [],
    isLoadingMaterialChunks: false,
    inspectedChunksError: null,

    openMaterialChunksViewer: async (materialId) => {
      const materialFromState = get().studyMaterials.find((m) => m.id === materialId) ?? null;
      const material = materialFromState ?? (await root.repositories.studyMaterial.findById(materialId));

      if (!material) {
        set({
          inspectedMaterial: null,
          inspectedMaterialChunks: [],
          isLoadingMaterialChunks: false,
          inspectedChunksError: `Material "${materialId}" não encontrado.`,
        });
        return;
      }

      set({
        inspectedMaterial: material,
        inspectedMaterialChunks: [],
        isLoadingMaterialChunks: true,
        inspectedChunksError: null,
      });

      try {
        const chunks = await root.ragApp.listMaterialChunks(materialId);
        if (get().inspectedMaterial?.id !== materialId) {
          return;
        }
        set({
          inspectedMaterialChunks: chunks,
          isLoadingMaterialChunks: false,
          inspectedChunksError: null,
        });
      } catch (err: unknown) {
        if (get().inspectedMaterial?.id !== materialId) {
          return;
        }
        set({
          inspectedMaterialChunks: [],
          isLoadingMaterialChunks: false,
          inspectedChunksError: err instanceof Error ? err.message : String(err),
        });
      }
    },

    closeMaterialChunksViewer: () =>
      set({
        inspectedMaterial: null,
        inspectedMaterialChunks: [],
        isLoadingMaterialChunks: false,
        inspectedChunksError: null,
      }),

    trashStudyMaterial: async (materialId) => {
      const batch = `trash-mat-${Date.now()}`;
      set({ ragError: null });
      try {
        await root.ragApp.trashMaterial(materialId, batch);
        const list = await root.repositories.studyMaterial.listAll(false);
        const trashed =
          typeof root.lifecycleApp?.listTrashedItems === 'function'
            ? await root.lifecycleApp.listTrashedItems()
            : get().trashedItems;
        set({
          studyMaterials: list,
          trashedItems: trashed,
          ragSuccessMessage: 'Material movido para a lixeira e chunks removidos do índice.',
        });
      } catch (err: unknown) {
        set({ ragError: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    },

    // BC-05 State
    conversations: [],
    isLoadingConversations: false,
    activeConversationId: null,
    chatMessages: [],
    stagedOperations: [],
    aiActivitySteps: [],
    isAiProcessing: false,
    spoilerProtectionActive: false,
    aiError: null,

    loadConversations: async () => {
      set({ isLoadingConversations: true, aiError: null });
      try {
        if (typeof root.aiApp.migrateLegacyConversationTitles === 'function') {
          await root.aiApp.migrateLegacyConversationTitles();
        }
        const list = await root.aiApp.listConversations();
        const currentActiveId = get().activeConversationId;
        if (!currentActiveId && list.length > 0) {
          const latest = list[0];
          set({
            conversations: list,
            activeConversationId: latest.id,
            chatMessages: [...latest.messages],
            stagedOperations: [...latest.stagedOperations],
          });
        } else if (currentActiveId) {
          const active = list.find((c) => c.id === currentActiveId);
          set({
            conversations: list,
            ...(active
              ? {
                  chatMessages: [...active.messages],
                  stagedOperations: [...active.stagedOperations],
                }
              : {}),
          });
        } else {
          set({ conversations: list });
        }
      } catch (err: unknown) {
        set({ aiError: err instanceof Error ? err.message : String(err) });
      } finally {
        set({ isLoadingConversations: false });
      }
    },

    selectConversation: async (conversationId) => {
      get().cancelAiMessage();
      set({ aiError: null, aiActivitySteps: [] });
      try {
        const conv = await root.aiApp.getConversation(conversationId);
        if (!conv) {
          set({ aiError: `Conversa "${conversationId}" não encontrada.` });
          return;
        }
        set({
          activeConversationId: conv.id,
          chatMessages: [...conv.messages],
          stagedOperations: [...conv.stagedOperations],
          aiActivitySteps: [],
          spoilerProtectionActive: false,
        });
      } catch (err: unknown) {
        set({ aiError: err instanceof Error ? err.message : String(err) });
      }
    },

    startNewConversation: () => {
      get().cancelAiMessage();
      set({
        activeConversationId: null,
        chatMessages: [],
        stagedOperations: [],
        aiActivitySteps: [],
        spoilerProtectionActive: false,
        aiError: null,
      });
    },

    startAiConversation: async (id, title = 'Nova conversa') => {
      const convId = id || `conv-${Date.now()}`;
      set({ isAiProcessing: true, aiError: null });
      try {
        const conv = await root.aiApp.startConversation(convId, title);
        const list = await root.aiApp.listConversations();
        const nextConversations =
          list.length > 0
            ? list
            : [conv, ...get().conversations.filter((c) => c.id !== conv.id)];
        set({
          conversations: nextConversations,
          activeConversationId: conv.id,
          chatMessages: [...conv.messages],
          stagedOperations: [...conv.stagedOperations],
        });
        return conv.id;
      } catch (err: unknown) {
        set({ aiError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isAiProcessing: false });
      }
    },

    renameConversation: async (conversationId, newTitle) => {
      set({ aiError: null });
      try {
        await root.aiApp.renameConversation(conversationId, newTitle);
        const list = await root.aiApp.listConversations();
        set({ conversations: list });
      } catch (err: unknown) {
        set({ aiError: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    },

    cancelAiMessage: () => {
      if (!activeAiAbortController && !get().isAiProcessing) {
        return null;
      }
      const snapshot = activeAiRollbackSnapshot;
      activeAiRollbackSnapshot = null;
      activeAiOperationSeq += 1;
      const controller = activeAiAbortController;
      activeAiAbortController = null;
      if (controller && !controller.signal.aborted) {
        controller.abort();
      }
      set({
        ...(snapshot
          ? {
              chatMessages: snapshot.previousMessages,
              stagedOperations: snapshot.previousStagedOperations,
            }
          : {}),
        isAiProcessing: false,
        aiActivitySteps: [],
        aiError: null,
      });
      return snapshot?.promptToRestore ?? null;
    },

    sendAiMessage: async (message, contextQuestionIdOrOptions) => {
      const options =
        typeof contextQuestionIdOrOptions === 'string'
          ? { contextQuestionId: contextQuestionIdOrOptions }
          : contextQuestionIdOrOptions ?? {};
      const contextQuestionId = options.contextQuestionId;

      if (activeAiAbortController) {
        get().cancelAiMessage();
      }

      const opSeq = ++activeAiOperationSeq;
      const controller = new AbortController();
      activeAiAbortController = controller;
      const requestId =
        typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `req-${Date.now()}-${opSeq}`;
      const isCurrentOp = () => activeAiOperationSeq === opSeq && !controller.signal.aborted;

      let convId = get().activeConversationId;
      if (!convId) {
        convId = await get().startAiConversation();
        if (!isCurrentOp()) {
          return 'cancelled';
        }
      }

      const previousMessages = [...get().chatMessages];
      const previousStagedOperations = [...get().stagedOperations];
      activeAiRollbackSnapshot = {
        promptToRestore: message,
        previousMessages,
        previousStagedOperations,
      };
      const optimisticMessage: ChatMessage = {
        id: `optimistic-${Date.now()}`,
        role: 'user',
        content: message,
        timestamp: new Date().toISOString(),
      };
      const ragRunningStep: AgentActivityStep = {
        id: 'rag-search',
        kind: 'rag_search',
        label: 'Buscando nos materiais RAG...',
        status: 'running',
        timestamp: new Date().toISOString(),
      };

      set({
        isAiProcessing: true,
        aiError: null,
        chatMessages: [...previousMessages, optimisticMessage],
        aiActivitySteps: [ragRunningStep],
      });
      try {
        const prepared = await prepareTutorContext({
          message,
          contextQuestionId,
          skillIds: options.skillIds,
          materialIds: options.materialIds,
          isCurrentOp,
          set,
          get,
        });
        if (!prepared || !isCurrentOp()) {
          return 'cancelled';
        }
        const { attemptContext, combinedSkillIds, ragContext } = prepared;

        const currentSettings = get().deviceSettings;
        const selectedProvider = currentSettings.aiProvider;
        const selectedModelId =
          selectedProvider === 'ollama'
            ? currentSettings.ollamaModel || get().ollamaModels[0]?.id || ''
            : get().globalAiModel;

        const result = await root.aiApp.sendMessage({
          conversationId: convId,
          userMessage: message,
          modelId: selectedModelId,
          provider: selectedProvider,
          ollamaBaseUrl: currentSettings.ollamaBaseUrl,
          fallbackToOllamaOnQuota: currentSettings.ollamaFallbackOnQuota,
          ollamaOptions: currentSettings.ollamaOptions,
          ollamaFallbackModel: currentSettings.ollamaModel || get().ollamaModels[0]?.id || undefined,
          skillIds: combinedSkillIds.length > 0 ? combinedSkillIds : undefined,
          ragContext,
          attemptContext,
          signal: controller.signal,
          requestId,
          onStep: (step) => {
            if (!isCurrentOp()) return;
            set((state) => ({
              aiActivitySteps: upsertAgentActivityStep(state.aiActivitySteps, step),
            }));
          },
        });

        if (!isCurrentOp()) {
          return 'cancelled';
        }

        const conv = await root.repositories.conversation.findById(convId);
        if (!isCurrentOp()) return 'cancelled';
        const list = await root.aiApp.listConversations();
        if (!isCurrentOp()) return 'cancelled';
        const nextConversations =
          list.length > 0
            ? list
            : conv
              ? [conv, ...get().conversations.filter((c) => c.id !== conv.id)]
              : get().conversations;
        set({
          conversations: nextConversations,
          chatMessages: conv ? [...conv.messages] : [],
          stagedOperations: conv ? [...conv.stagedOperations] : get().stagedOperations,
          spoilerProtectionActive: result.spoilerProtectionActive,
        });

        const titleRefinementPlan = resolveTitleRefinementDispatch({
          aiProvider: get().deviceSettings.aiProvider,
          hasConfiguredAiKey: get().hasConfiguredAiKey,
          globalAiModel: get().globalAiModel,
          ollamaModel: get().deviceSettings.ollamaModel,
          fallbackOllamaModelId: get().ollamaModels[0]?.id,
          ollamaBaseUrl: get().deviceSettings.ollamaBaseUrl,
          ollamaFallbackOnQuota: get().deviceSettings.ollamaFallbackOnQuota,
          ollamaOptions: get().deviceSettings.ollamaOptions,
        });

        if (
          titleRefinementPlan &&
          conv &&
          conv.titleSource === 'auto' &&
          conv.messages.filter((m) => m.role === 'user').length === 1 &&
          !result.spoilerProtectionActive &&
          typeof root.aiApp.refineConversationTitleWithAi === 'function'
        ) {
          void root.aiApp
            .refineConversationTitleWithAi({
              conversationId: convId,
              firstUserMessage: message,
              assistantReply: result.assistantReply,
              modelId: titleRefinementPlan.modelId,
              provider: titleRefinementPlan.provider,
              ollamaBaseUrl: titleRefinementPlan.ollamaBaseUrl,
              fallbackToOllamaOnQuota: titleRefinementPlan.fallbackToOllamaOnQuota,
              ollamaFallbackModel: titleRefinementPlan.ollamaFallbackModel,
              ollamaOptions: titleRefinementPlan.ollamaOptions,
              spoilerProtectionActive: result.spoilerProtectionActive,
              signal: controller.signal,
            })
            .then(async (refined) => {
              if (refined && activeAiOperationSeq === opSeq) {
                const refreshed = await root.aiApp.listConversations();
                set({ conversations: refreshed });
              }
            })
            .catch(() => {
              // Best-effort refinement: keep provisional title without surfacing aiError
            });
        }
        return 'sent';
      } catch (err: unknown) {
        if (controller.signal.aborted || isAiRequestCancelledError(err) || !isCurrentOp()) {
          if (activeAiOperationSeq === opSeq) {
            set({
              chatMessages: previousMessages,
              aiActivitySteps: [],
              aiError: null,
            });
          }
          return 'cancelled';
        }
        set({
          chatMessages: previousMessages,
          aiActivitySteps: [],
          aiError: toFriendlyAiError(err),
        });
        throw err;
      } finally {
        if (activeAiOperationSeq === opSeq) {
          activeAiAbortController = null;
          activeAiRollbackSnapshot = null;
          set({ isAiProcessing: false, aiActivitySteps: [] });
        }
      }
    },

    editAndResendAiMessage: async (messageId, nextContent, options) => {
      const convId = get().activeConversationId;
      if (!convId) {
        throw new Error('Nenhuma conversa ativa para editar mensagem.');
      }

      if (activeAiAbortController) {
        get().cancelAiMessage();
      }

      const opSeq = ++activeAiOperationSeq;
      const controller = new AbortController();
      activeAiAbortController = controller;
      const requestId =
        typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `req-edit-${Date.now()}-${opSeq}`;
      const isCurrentOp = () => activeAiOperationSeq === opSeq && !controller.signal.aborted;

      const previousMessages = [...get().chatMessages];
      const previousStagedOperations = [...get().stagedOperations];
      activeAiRollbackSnapshot = {
        promptToRestore: null,
        previousMessages,
        previousStagedOperations,
      };
      const targetIdx = previousMessages.findIndex((m) => m.id === messageId);
      const optimisticMessages =
        targetIdx >= 0
          ? [
              ...previousMessages.slice(0, targetIdx),
              {
                ...previousMessages[targetIdx],
                content: nextContent.trim(),
                timestamp: new Date().toISOString(),
              },
            ]
          : previousMessages;

      set({
        isAiProcessing: true,
        aiError: null,
        chatMessages: optimisticMessages,
        aiActivitySteps: [
          {
            id: 'rag-search',
            kind: 'rag_search',
            label: 'Buscando nos materiais RAG...',
            status: 'running',
            timestamp: new Date().toISOString(),
          },
        ],
      });

      try {
        const prepared = await prepareTutorContext({
          message: nextContent,
          contextQuestionId: options?.contextQuestionId,
          skillIds: options?.skillIds,
          materialIds: options?.materialIds,
          isCurrentOp,
          set,
          get,
        });
        if (!prepared || !isCurrentOp()) {
          return 'cancelled';
        }
        const { attemptContext, combinedSkillIds, ragContext } = prepared;

        const currentSettings = get().deviceSettings;
        const selectedProvider = currentSettings.aiProvider;
        const selectedModelId =
          selectedProvider === 'ollama'
            ? currentSettings.ollamaModel || get().ollamaModels[0]?.id || ''
            : get().globalAiModel;

        const result = await root.aiApp.editMessageAndResend({
          conversationId: convId,
          messageId,
          nextContent,
          modelId: selectedModelId,
          provider: selectedProvider,
          ollamaBaseUrl: currentSettings.ollamaBaseUrl,
          fallbackToOllamaOnQuota: currentSettings.ollamaFallbackOnQuota,
          ollamaOptions: currentSettings.ollamaOptions,
          ollamaFallbackModel: currentSettings.ollamaModel || get().ollamaModels[0]?.id || undefined,
          skillIds: combinedSkillIds.length > 0 ? combinedSkillIds : undefined,
          ragContext,
          attemptContext,
          signal: controller.signal,
          requestId,
          onStep: (step) => {
            if (!isCurrentOp()) return;
            set((state) => ({
              aiActivitySteps: upsertAgentActivityStep(state.aiActivitySteps, step),
            }));
          },
        });

        if (!isCurrentOp()) {
          return 'cancelled';
        }

        const conv = await root.repositories.conversation.findById(convId);
        if (!isCurrentOp()) return 'cancelled';
        const list = await root.aiApp.listConversations();
        if (!isCurrentOp()) return 'cancelled';
        const nextConversations =
          list.length > 0
            ? list
            : conv
              ? [conv, ...get().conversations.filter((c) => c.id !== conv.id)]
              : get().conversations;
        set({
          conversations: nextConversations,
          chatMessages: conv ? [...conv.messages] : [],
          stagedOperations: conv ? [...conv.stagedOperations] : get().stagedOperations,
          spoilerProtectionActive: result.spoilerProtectionActive,
        });

        const titleRefinementPlan = resolveTitleRefinementDispatch({
          aiProvider: get().deviceSettings.aiProvider,
          hasConfiguredAiKey: get().hasConfiguredAiKey,
          globalAiModel: get().globalAiModel,
          ollamaModel: get().deviceSettings.ollamaModel,
          fallbackOllamaModelId: get().ollamaModels[0]?.id,
          ollamaBaseUrl: get().deviceSettings.ollamaBaseUrl,
          ollamaFallbackOnQuota: get().deviceSettings.ollamaFallbackOnQuota,
          ollamaOptions: get().deviceSettings.ollamaOptions,
        });

        if (
          titleRefinementPlan &&
          conv &&
          conv.titleSource === 'auto' &&
          conv.messages.filter((m) => m.role === 'user').length === 1 &&
          !result.spoilerProtectionActive &&
          typeof root.aiApp.refineConversationTitleWithAi === 'function'
        ) {
          void root.aiApp
            .refineConversationTitleWithAi({
              conversationId: convId,
              firstUserMessage: nextContent.trim(),
              assistantReply: result.assistantReply,
              modelId: titleRefinementPlan.modelId,
              provider: titleRefinementPlan.provider,
              ollamaBaseUrl: titleRefinementPlan.ollamaBaseUrl,
              fallbackToOllamaOnQuota: titleRefinementPlan.fallbackToOllamaOnQuota,
              ollamaFallbackModel: titleRefinementPlan.ollamaFallbackModel,
              ollamaOptions: titleRefinementPlan.ollamaOptions,
              spoilerProtectionActive: result.spoilerProtectionActive,
              signal: controller.signal,
            })
            .then(async (refined) => {
              if (refined && activeAiOperationSeq === opSeq) {
                const refreshed = await root.aiApp.listConversations();
                set({ conversations: refreshed });
              }
            })
            .catch(() => {});
        }
        return 'sent';
      } catch (err: unknown) {
        if (controller.signal.aborted || isAiRequestCancelledError(err) || !isCurrentOp()) {
          if (activeAiOperationSeq === opSeq) {
            set({
              chatMessages: previousMessages,
              stagedOperations: previousStagedOperations,
              aiActivitySteps: [],
              aiError: null,
            });
          }
          return 'cancelled';
        }
        set({
          chatMessages: previousMessages,
          stagedOperations: previousStagedOperations,
          aiActivitySteps: [],
          aiError: toFriendlyAiError(err),
        });
        throw err;
      } finally {
        if (activeAiOperationSeq === opSeq) {
          activeAiAbortController = null;
          activeAiRollbackSnapshot = null;
          set({ isAiProcessing: false, aiActivitySteps: [] });
        }
      }
    },

    generateQuestionDraft: async (summary, questionDataJson) => {
      let convId = get().activeConversationId;
      if (!convId) {
        convId = await get().startAiConversation();
      }

      set({ isAiProcessing: true, aiError: null });
      try {
        const opId = `op-staged-${Date.now()}`;
        const staged = await root.aiApp.generateQuestionDraft({
          conversationId: convId,
          operationId: opId,
          summary,
          questionDataJson,
        });

        const conv = await root.repositories.conversation.findById(convId);
        set({ stagedOperations: conv ? [...conv.stagedOperations] : [staged] });
        return staged;
      } catch (err: unknown) {
        set({ aiError: toFriendlyAiError(err) });
        throw err;
      } finally {
        set({ isAiProcessing: false });
      }
    },

    resolveStagedOperation: async (operationId, decision) => {
      const convId = get().activeConversationId;
      if (!convId) throw new Error('No active conversation to resolve staged operation');

      set({ isAiProcessing: true, aiError: null });
      try {
        const resolved = await root.aiApp.resolveStagedOperation(convId, operationId, decision);
        const conv = await root.repositories.conversation.findById(convId);
        const nextStaged = conv ? [...conv.stagedOperations] : [];
        set({ stagedOperations: nextStaged });
        return resolved ?? nextStaged.find((op) => op.operationId === operationId) ?? null;
      } catch (err: unknown) {
        set({ aiError: toFriendlyAiError(err) });
        throw err;
      } finally {
        set({ isAiProcessing: false });
      }
    },

    updateStagedOperationPayload: async (operationId, nextPayloadJson) => {
      const convId = get().activeConversationId;
      if (!convId) throw new Error('No active conversation to update staged operation');

      set({ isAiProcessing: true, aiError: null });
      try {
        await root.aiApp.updateStagedOperationPayload(convId, operationId, nextPayloadJson);
        const conv = await root.repositories.conversation.findById(convId);
        set({ stagedOperations: conv ? [...conv.stagedOperations] : get().stagedOperations });
      } catch (err: unknown) {
        set({ aiError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isAiProcessing: false });
      }
    },

    skills: [],
    isLoadingSkills: false,
    skillsError: null,

    loadSkills: async () => {
      set({ isLoadingSkills: true, skillsError: null });
      try {
        const list = await root.aiApp.ensureBuiltinSkills();
        set({ skills: list });
      } catch (err: unknown) {
        set({ skillsError: err instanceof Error ? err.message : String(err) });
      } finally {
        set({ isLoadingSkills: false });
      }
    },

    toggleSkillEnabled: async (skillId, enabled) => {
      set({ skillsError: null });
      try {
        await root.aiApp.toggleSkillEnabled(skillId, enabled);
        const list = await root.aiApp.listSkills();
        set({ skills: list });
      } catch (err: unknown) {
        set({ skillsError: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    },

    registerSkill: async (input) => {
      set({ skillsError: null });
      try {
        const id = `skill-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await root.aiApp.registerSkill({
          id,
          slug: input.slug,
          name: input.name,
          description: input.description,
          manifest: {
            version: '1.0.0',
            targetAgent: input.targetAgent,
            systemPromptTemplate: input.systemPromptTemplate,
            allowedTools: [...input.allowedTools],
          },
          isBuiltin: false,
        });
        const list = await root.aiApp.listSkills();
        set({ skills: list });
      } catch (err: unknown) {
        set({ skillsError: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    },

    // BC-06 State
    activeTrashBatchId: null,
    trashedItems: [],
    backupSnapshots: [],
    duplicateCandidates: [],
    isProcessingLifecycle: false,
    lifecycleError: null,
    lifecycleSuccessMessage: null,

    loadTrashedItems: async () => {
      try {
        if (typeof root.lifecycleApp?.listTrashedItems === 'function') {
          const items = await root.lifecycleApp.listTrashedItems();
          set({ trashedItems: items });
        }
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
      }
    },

    moveDisciplineToTrashCascade: async (disciplineId, trashBatchId) => {
      const batch = trashBatchId || `batch-${Date.now()}`;
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        await root.lifecycleApp.moveDisciplineCascadeToTrash(disciplineId, batch);
        const trashed =
          typeof root.lifecycleApp?.listTrashedItems === 'function'
            ? await root.lifecycleApp.listTrashedItems()
            : get().trashedItems;
        set({ activeTrashBatchId: batch, trashedItems: trashed });
        return batch;
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    restoreBatchFromTrash: async (trashBatchId) => {
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        await root.lifecycleApp.restoreBatchFromTrash(trashBatchId);
        const trashed =
          typeof root.lifecycleApp?.listTrashedItems === 'function'
            ? await root.lifecycleApp.listTrashedItems()
            : get().trashedItems;
        set({
          trashedItems: trashed,
          lifecycleSuccessMessage: `Lote "${trashBatchId}" restaurado com sucesso.`,
          ...(get().activeTrashBatchId === trashBatchId ? { activeTrashBatchId: null } : {}),
        });
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    restoreTrashedItem: async (entityType, id) => {
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        await root.lifecycleApp.restoreItem(entityType, id);
        const trashed = await root.lifecycleApp.listTrashedItems();
        if (entityType === 'study_material') {
          const materials = await root.repositories.studyMaterial.listAll(false);
          set({ studyMaterials: materials });
        }
        set({
          trashedItems: trashed,
          lifecycleSuccessMessage: 'Item restaurado da lixeira com sucesso.',
        });
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    permanentlyDeleteTrashedItem: async (entityType, id) => {
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        await root.lifecycleApp.permanentlyDeleteItem(entityType, id);
        const trashed = await root.lifecycleApp.listTrashedItems();
        set({
          trashedItems: trashed,
          lifecycleSuccessMessage: 'Item excluído permanentemente com registro de Tombstone.',
        });
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    loadBackupSnapshots: async () => {
      try {
        if (typeof root.lifecycleApp?.listBackupSnapshots === 'function') {
          const list = await root.lifecycleApp.listBackupSnapshots();
          set({ backupSnapshots: list });
        }
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
      }
    },

    createManualBackup: async (label) => {
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        const snap = await root.lifecycleApp.createManualBackupSnapshot(label);
        const list = await root.lifecycleApp.listBackupSnapshots();
        set({
          backupSnapshots: list,
          lifecycleSuccessMessage: `Backup manual criado (${snap.id}).`,
        });
        return snap;
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    restoreBackupSnapshot: async (backupId) => {
      set({ isProcessingLifecycle: true, lifecycleError: null, lifecycleSuccessMessage: null });
      try {
        const res = await root.lifecycleApp.restoreBackupSnapshot(backupId);
        await Promise.all([
          get().loadBackupSnapshots(),
          get().loadTrashedItems(),
          get().loadStudyMaterials(),
        ]);
        set({
          lifecycleSuccessMessage: `Backup "${res.restoredBackup.id}" restaurado com snapshot pré-restauração "${res.preRestoreSnapshot.id}".`,
        });
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    checkImportDuplicates: async (statements) => {
      set({ isProcessingLifecycle: true, lifecycleError: null });
      try {
        const results = await root.lifecycleApp.previewImportCandidates(statements);
        set({ duplicateCandidates: results });
        return results;
      } catch (err: unknown) {
        set({ lifecycleError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isProcessingLifecycle: false });
      }
    },

    // BC-07 State
    syncConnection: initialSyncConnection,
    syncStatus: initialSyncError ? 'error' : 'idle',
    pendingConflicts: [],
    selectedConflict: null,
    isSyncing: false,
    isConnectingSync: false,
    syncError: initialSyncError,
    lastSyncMessage: null,

    connectSyncProvider: async (providerId, targetLabel) => {
      const descriptor = getSyncProviderDescriptor(providerId);
      if (!descriptor) {
        const message = `Provedor de sincronização desconhecido: "${providerId}".`;
        set({ syncStatus: 'error', syncError: message, isConnectingSync: false });
        throw new Error(message);
      }
      if (!descriptor.available) {
        const message = `O provedor "${descriptor.label}" ainda não está disponível (em breve).`;
        set({ syncStatus: 'error', syncError: message, isConnectingSync: false });
        throw new Error(message);
      }
      const trimmedTarget = typeof targetLabel === 'string' ? targetLabel.trim() : '';
      if (trimmedTarget.length === 0) {
        const message = 'Informe a pasta ou conta de destino antes de conectar a sincronização.';
        set({ syncStatus: 'error', syncError: message, isConnectingSync: false });
        throw new Error(message);
      }

      set({ isConnectingSync: true, syncStatus: 'connecting', syncError: null });
      try {
        const validation = await syncTargetValidator.validate(providerId, trimmedTarget);
        if (!validation.valid) {
          const message =
            validation.reason?.trim() ||
            'O destino de sincronização informado não é válido.';
          set({ syncStatus: 'error', syncError: message, isConnectingSync: false });
          throw new Error(message);
        }

        const normalizedTarget = validation.normalizedTarget?.trim() || trimmedTarget;
        const nextConnection: SyncConnectionState = {
          providerId,
          connected: true,
          targetLabel: normalizedTarget,
          lastSyncedAt:
            get().syncConnection.providerId === providerId
              ? get().syncConnection.lastSyncedAt
              : null,
        };
        syncConnectionStorage.save(nextConnection);
        set({
          syncConnection: nextConnection,
          syncStatus: 'idle',
          isConnectingSync: false,
          syncError: null,
          lastSyncMessage: `Conectado a ${descriptor.label} (${normalizedTarget}).`,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        set({ syncStatus: 'error', syncError: message, isConnectingSync: false });
        throw err;
      }
    },

    disconnectSyncProvider: () => {
      syncConnectionStorage.clear();
      set({
        syncConnection: { ...DISCONNECTED_SYNC_STATE },
        syncStatus: 'idle',
        isConnectingSync: false,
        syncError: null,
        lastSyncMessage: 'Provedor desconectado. Você já pode selecionar outro provedor ou pasta.',
      });
    },

    pullAndReconcile: async (deviceId, localItems) => {
      const currentConnection = get().syncConnection;
      if (!currentConnection.connected || !currentConnection.providerId) {
        const message = 'Conecte um provedor de sincronização antes de sincronizar.';
        set({ syncStatus: 'error', syncError: message });
        throw new Error(message);
      }
      if (!isValidSyncTargetLabel(currentConnection.providerId, currentConnection.targetLabel)) {
        const message =
          'O destino de sincronização configurado é inválido. Reconecte informando uma pasta ou conta válida.';
        set({ syncStatus: 'error', syncError: message });
        throw new Error(message);
      }
      const descriptor = getSyncProviderDescriptor(currentConnection.providerId);
      if (!descriptor || !descriptor.available) {
        const message = 'O provedor de sincronização configurado não está ativo. Reconecte um provedor disponível.';
        set({ syncStatus: 'error', syncError: message });
        throw new Error(message);
      }

      set({ isSyncing: true, syncStatus: 'syncing', syncError: null });
      try {
        const effectiveLocalItems = localItems ?? (await loadRealLocalSyncItems(root));
        const syncAppWithBidi = root.syncApp as unknown as {
          syncBidirectional?: typeof root.syncApp.syncBidirectional;
        };
        const result =
          typeof syncAppWithBidi.syncBidirectional === 'function'
            ? await syncAppWithBidi.syncBidirectional(deviceId, effectiveLocalItems)
            : await root.syncApp.pullAndReconcile(deviceId, effectiveLocalItems);
        const conflicts = await root.repositories.sync.listPendingConflicts();
        const syncedAt = new Date().toISOString();
        const updatedConnection: SyncConnectionState = {
          ...currentConnection,
          lastSyncedAt: syncedAt,
        };
        syncConnectionStorage.save(updatedConnection);
        const summary =
          conflicts.length > 0
            ? `Sincronização concluída com ${result.appliedCount} item(ns) aplicado(s) e ${conflicts.length} conflito(s) pendente(s).`
            : `Sincronização concluída: ${result.appliedCount} item(ns) aplicado(s), nenhum conflito.`;
        set({
          syncConnection: updatedConnection,
          pendingConflicts: conflicts,
          syncStatus: conflicts.length > 0 ? 'conflict_detected' : 'idle',
          lastSyncMessage: summary,
        });
        return result;
      } catch (err: unknown) {
        set({ syncStatus: 'error', syncError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isSyncing: false });
      }
    },

    selectConflict: (conflict) => set({ selectedConflict: conflict }),

    resolveSyncConflict: async (conflictId, resolvedPayloadJson) => {
      set({ isSyncing: true, syncError: null });
      try {
        await root.syncApp.resolveConflict(conflictId, resolvedPayloadJson);
        const remaining = await root.repositories.sync.listPendingConflicts();
        set({
          pendingConflicts: remaining,
          selectedConflict: null,
          syncStatus: remaining.length > 0 ? 'conflict_detected' : 'idle',
        });
      } catch (err: unknown) {
        set({ syncError: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        set({ isSyncing: false });
      }
    },

    // BC-08 State
    deviceSettings: initialDeviceSettings,
    activeAiProvider: initialDeviceSettings.aiProvider,
    aiApiTier: initialAiApiTier,
    globalAiModel: initialGlobalAiModel,
    hasConfiguredAiKey: false,
    credentialError: null,
    availableAiModels: initialAvailableAiModels,
    modelCatalogStatus: 'idle',
    modelCatalogFetchedAt: null,
    modelCatalogWarning: null,

    refreshAiModelCatalog: async (forceRefresh = false) => {
      if (get().modelCatalogStatus === 'loading') return;
      set({ modelCatalogStatus: 'loading', modelCatalogWarning: null });
      try {
        const result = await modelCatalog.getCatalog(forceRefresh);
        const models = result.models.length > 0 ? [...result.models] : [...DEFAULT_STATIC_AI_MODELS];
        let warning = result.warning ?? null;
        const currentGlobalModel = get().globalAiModel;
        if (result.models.length > 0 && !result.models.some((m) => m.id === currentGlobalModel)) {
          const suggested =
            result.models.find((m) => m.id === DEFAULT_CURATED_GEMINI_MODEL_ID)?.id ?? result.models[0].id;
          const advisory = `O modelo selecionado ("${currentGlobalModel}") não está disponível para esta chave. Mantendo seleção atual; sugestão: "${suggested}".`;
          warning = warning ? `${warning} | ${advisory}` : advisory;
        }
        set({
          availableAiModels: models,
          modelCatalogFetchedAt: result.fetchedAtEpochSecs,
          modelCatalogStatus: result.stale ? 'stale' : 'ready',
          modelCatalogWarning: warning,
        });
      } catch (err: unknown) {
        set({
          modelCatalogStatus: 'error',
          modelCatalogWarning: err instanceof Error ? err.message : String(err),
        });
      }
    },

    updateAccessibilityPreferences: (prefs) => {
      const current = get().deviceSettings;
      current.updatePreferences(prefs);
      settingsStorage.save(current);
      set({ deviceSettings: current });
    },

    hydrateCredentialStatus: async (provider = 'gemini') => {
      try {
        const vaultRef =
          provider === 'gemini'
            ? CredentialVaultRef.forGemini()
            : CredentialVaultRef.create(provider, `keychain://studyapp/${provider}-api-key`);
        const hasKey = await credentialVault.hasConfiguredCredential(vaultRef);
        const configuredProvider = get().deviceSettings.aiProvider;
        set({
          hasConfiguredAiKey: hasKey,
          activeAiProvider: configuredProvider === 'ollama' ? 'ollama' : provider,
          credentialError: null,
        });
        return hasKey;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        set({ credentialError: message });
        return false;
      }
    },

    saveAiApiKey: async (rawApiKey, provider = 'gemini') => {
      set({ credentialError: null });
      try {
        const vaultRef =
          provider === 'gemini'
            ? CredentialVaultRef.forGemini()
            : CredentialVaultRef.create(provider, `keychain://studyapp/${provider}-api-key`);
        await credentialVault.saveCredential(vaultRef, rawApiKey);
        const hasKey = await credentialVault.hasConfiguredCredential(vaultRef);
        const curatedModels = [...getCuratedGeminiModelsForTier(get().aiApiTier)];
        const currentModel = get().globalAiModel;
        const safeModel = curatedModels.some((m) => m.id === currentModel)
          ? currentModel
          : DEFAULT_CURATED_GEMINI_MODEL_ID;
        set({
          hasConfiguredAiKey: hasKey,
          activeAiProvider: get().deviceSettings.aiProvider === 'ollama' ? 'ollama' : provider,
          credentialError: null,
          availableAiModels: curatedModels,
          globalAiModel: safeModel,
          modelCatalogStatus: 'ready',
          modelCatalogWarning: null,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        set({ credentialError: message });
        throw err;
      }
    },

    removeAiApiKey: async (provider = 'gemini') => {
      set({ credentialError: null });
      try {
        const vaultRef =
          provider === 'gemini'
            ? CredentialVaultRef.forGemini()
            : CredentialVaultRef.create(provider, `keychain://studyapp/${provider}-api-key`);
        await credentialVault.deleteCredential(vaultRef);
        await modelCatalog.clearCatalogCache();
        const hasKey = await credentialVault.hasConfiguredCredential(vaultRef);
        set({
          hasConfiguredAiKey: hasKey,
          credentialError: null,
          availableAiModels: [...getCuratedGeminiModelsForTier(get().aiApiTier)],
          modelCatalogStatus: 'idle',
          modelCatalogFetchedAt: null,
          modelCatalogWarning: null,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        set({ credentialError: message });
        throw err;
      }
    },

    setAiApiTier: (tier) => {
      const normalizedTier: AiApiTier = tier === 'paid' ? 'paid' : 'free';
      savePersistedAiApiTier(normalizedTier);
      const curatedModels = [...getCuratedGeminiModelsForTier(normalizedTier)];
      const currentModel = get().globalAiModel;
      const nextModel = curatedModels.some((m) => m.id === currentModel)
        ? currentModel
        : DEFAULT_CURATED_GEMINI_MODEL_ID;
      if (nextModel !== currentModel) {
        savePersistedGlobalAiModel(nextModel);
      }
      set({
        aiApiTier: normalizedTier,
        availableAiModels: curatedModels,
        globalAiModel: nextModel,
        modelCatalogWarning: null,
      });
    },

    setGlobalAiModel: (modelId) => {
      if (!modelId || modelId.trim().length === 0) return;
      const trimmed = modelId.trim();
      savePersistedGlobalAiModel(trimmed);
      const isAvailable = get().availableAiModels.some((m) => m.id === trimmed);
      set({
        globalAiModel: trimmed,
        ...(get().modelCatalogStatus === 'ready' && isAvailable ? { modelCatalogWarning: null } : {}),
      });
      const syncedRepo = (root as unknown as {
        syncedSettingsRepo?: {
          findById: (id: string) => Promise<{ updateSettings: (p: { globalAiModelId: string }, rev: string, hash: string) => void } | null>;
          save: (s: unknown, txId?: string | null) => Promise<void>;
        };
      }).syncedSettingsRepo;
      if (syncedRepo) {
        void root.uow.execute(async (txId) => {
          const existing = await syncedRepo.findById('synced_settings');
          if (existing) {
            const nextRev = root.clock.now().toString();
            existing.updateSettings({ globalAiModelId: trimmed }, nextRev, `hash-${nextRev}`);
            await syncedRepo.save(existing, txId);
          }
        }).catch(() => {});
      }
    },

    ollamaModels: [],
    isLoadingOllamaModels: false,
    ollamaError: null,

    setAiProvider: (provider) => {
      const normalized: LocalAiProvider = provider === 'ollama' ? 'ollama' : 'gemini';
      const current = get().deviceSettings;
      const nextSettings = new LocalDeviceSettings(current.deviceId, {
        fontScalePercent: current.fontScalePercent,
        themeMode: current.themeMode,
        layoutDensity: current.layoutDensity,
        readingFontFamily: current.readingFontFamily,
        backupIntervalMinutes: current.backupIntervalMinutes,
        pinLockEnabled: current.pinLockEnabled,
        aiProvider: normalized,
        ollamaBaseUrl: current.ollamaBaseUrl,
        ollamaModel: current.ollamaModel,
        ollamaFallbackOnQuota: current.ollamaFallbackOnQuota,
        ollamaOptions: current.ollamaOptions,
      });
      settingsStorage.save(nextSettings);
      set({
        deviceSettings: nextSettings,
        activeAiProvider: normalized,
      });
    },

    setOllamaBaseUrl: (baseUrl) => {
      const current = get().deviceSettings;
      const nextSettings = new LocalDeviceSettings(current.deviceId, {
        fontScalePercent: current.fontScalePercent,
        themeMode: current.themeMode,
        layoutDensity: current.layoutDensity,
        readingFontFamily: current.readingFontFamily,
        backupIntervalMinutes: current.backupIntervalMinutes,
        pinLockEnabled: current.pinLockEnabled,
        aiProvider: current.aiProvider,
        ollamaBaseUrl: baseUrl,
        ollamaModel: current.ollamaModel,
        ollamaFallbackOnQuota: current.ollamaFallbackOnQuota,
        ollamaOptions: current.ollamaOptions,
      });
      settingsStorage.save(nextSettings);
      const urlChanged = nextSettings.ollamaBaseUrl !== current.ollamaBaseUrl;
      if (urlChanged) {
        ollamaModelsRequestSeq += 1;
      }
      set((state) => ({
        deviceSettings: nextSettings,
        ollamaError: null,
        ollamaModels: urlChanged ? [] : state.ollamaModels,
      }));
    },

    setOllamaModel: (modelId) => {
      const current = get().deviceSettings;
      const nextSettings = new LocalDeviceSettings(current.deviceId, {
        fontScalePercent: current.fontScalePercent,
        themeMode: current.themeMode,
        layoutDensity: current.layoutDensity,
        readingFontFamily: current.readingFontFamily,
        backupIntervalMinutes: current.backupIntervalMinutes,
        pinLockEnabled: current.pinLockEnabled,
        aiProvider: current.aiProvider,
        ollamaBaseUrl: current.ollamaBaseUrl,
        ollamaModel: modelId,
        ollamaFallbackOnQuota: current.ollamaFallbackOnQuota,
        ollamaOptions: current.ollamaOptions,
      });
      settingsStorage.save(nextSettings);
      set({ deviceSettings: nextSettings });
    },

    setOllamaFallbackOnQuota: (enabled) => {
      const current = get().deviceSettings;
      const nextSettings = new LocalDeviceSettings(current.deviceId, {
        fontScalePercent: current.fontScalePercent,
        themeMode: current.themeMode,
        layoutDensity: current.layoutDensity,
        readingFontFamily: current.readingFontFamily,
        backupIntervalMinutes: current.backupIntervalMinutes,
        pinLockEnabled: current.pinLockEnabled,
        aiProvider: current.aiProvider,
        ollamaBaseUrl: current.ollamaBaseUrl,
        ollamaModel: current.ollamaModel,
        ollamaFallbackOnQuota: enabled,
        ollamaOptions: current.ollamaOptions,
      });
      settingsStorage.save(nextSettings);
      set({ deviceSettings: nextSettings });
    },

    setOllamaOptions: (options) => {
      const current = get().deviceSettings;
      try {
        const nextSettings = new LocalDeviceSettings(current.deviceId, {
          fontScalePercent: current.fontScalePercent,
          themeMode: current.themeMode,
          layoutDensity: current.layoutDensity,
          readingFontFamily: current.readingFontFamily,
          backupIntervalMinutes: current.backupIntervalMinutes,
          pinLockEnabled: current.pinLockEnabled,
          aiProvider: current.aiProvider,
          ollamaBaseUrl: current.ollamaBaseUrl,
          ollamaModel: current.ollamaModel,
          ollamaFallbackOnQuota: current.ollamaFallbackOnQuota,
          ollamaOptions: { ...current.ollamaOptions, ...options },
        });
        settingsStorage.save(nextSettings);
        set({ deviceSettings: nextSettings, ollamaError: null });
      } catch (err) {
        set({
          ollamaError: err instanceof Error ? err.message : 'Configuração inválida do Ollama.',
        });
      }
    },

    resetOllamaOptions: () => {
      const current = get().deviceSettings;
      const nextSettings = new LocalDeviceSettings(current.deviceId, {
        fontScalePercent: current.fontScalePercent,
        themeMode: current.themeMode,
        layoutDensity: current.layoutDensity,
        readingFontFamily: current.readingFontFamily,
        backupIntervalMinutes: current.backupIntervalMinutes,
        pinLockEnabled: current.pinLockEnabled,
        aiProvider: current.aiProvider,
        ollamaBaseUrl: current.ollamaBaseUrl,
        ollamaModel: current.ollamaModel,
        ollamaFallbackOnQuota: current.ollamaFallbackOnQuota,
        ollamaOptions: createDefaultOllamaRuntimeOptions(),
      });
      settingsStorage.save(nextSettings);
      set({ deviceSettings: nextSettings, ollamaError: null });
    },

    refreshOllamaModels: async (options) => {
      const reqSeq = ++ollamaModelsRequestSeq;
      const silent = Boolean(options?.silent);
      if (silent) {
        set({ isLoadingOllamaModels: true });
      } else {
        set({ isLoadingOllamaModels: true, ollamaError: null });
      }
      try {
        const models = await listOllamaModelsFn(get().deviceSettings.ollamaBaseUrl);
        if (reqSeq !== ollamaModelsRequestSeq) return;
        const currentModel = get().deviceSettings.ollamaModel;
        set({
          ollamaModels: models,
          ollamaError: null,
        });
        if (!silent && !currentModel && models.length > 0) {
          get().setOllamaModel(models[0].id);
        }
      } catch (err: unknown) {
        if (reqSeq !== ollamaModelsRequestSeq) return;
        if (!silent) {
          set({
            ollamaModels: [],
            ollamaError: toFriendlyAiError(err),
          });
        }
      } finally {
        if (reqSeq === ollamaModelsRequestSeq) {
          set({ isLoadingOllamaModels: false });
        }
      }
    },
  }));
}

export function logRagAutoSearchFailure(err: unknown): void {
  const errorType = err instanceof Error ? err.name : typeof err;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const sanitizedMessage = rawMessage
    .replace(/AIza[0-9A-Za-z\-_]+/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/ya29\.[0-9A-Za-z\-._]+/g, '[REDACTED_OAUTH_TOKEN]')
    .replace(/sk-[0-9A-Za-z\-_]+/g, '[REDACTED_KEY]')
    .slice(0, 160);

  console.warn('[StudyApp][RAG] Auto searchHybridRag failed; continuing without RAG context.', {
    code: 'RAG_AUTO_SEARCH_FAILED',
    errorType,
    message: sanitizedMessage,
  });
}
