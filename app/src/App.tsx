import { useState, useEffect, useMemo, useCallback, FormEvent } from 'react';
import { useStore } from 'zustand';

// Design System & Shell
import './presentation/design-system/tokens.css';
import { AppShell, PRIMARY_NAV_ITEMS } from './presentation/shell/AppShell';
import { ThemeEngine, AccessibilityPreferences } from './presentation/design-system/ThemeEngine';
import { SemanticStatusBadge } from './presentation/design-system/SemanticStatusBadge';
import { RagChunksViewerModal } from './presentation/components/RagChunksViewerModal';
import { RagIndexingToast } from './presentation/components/RagIndexingToast';
import { MarkdownMessage } from './presentation/components/MarkdownMessage';
import { TutorSkillsPanel } from './presentation/components/TutorSkillsPanel';
import { SimulationsPanel } from './presentation/components/SimulationsPanel';

// Composition Root & Stores
import {
  StudyAppCompositionRoot,
  createRuntimeCompositionRoot,
} from './infrastructure/composition/CompositionRoot';
import { createCoreStudyStore, CoreStudyState } from './presentation/stores/createCoreStudyStore';
import {
  createSupportingFlowsStore,
  SupportingFlowsState,
} from './presentation/stores/createSupportingFlowsStore';
import {
  getSyncProviderDescriptor,
  SYNC_PROVIDERS,
  SyncProviderId,
} from './infrastructure/sync/SyncProviderRegistry';
import {
  IFolderPickerPort,
  TauriFolderPicker,
} from './infrastructure/sync/TauriFolderPicker';

// Presenters & Controllers
import { AccessibleAnalyticsPresenter } from './presentation/features/analytics/AccessibleAnalyticsPresenter';
import {
  attachSimulationKeyboardListener,
  SimulationKeyAction,
} from './presentation/features/simulations/SimulationKeyboardController';

export async function pickSyncFolderPath(
  picker: IFolderPickerPort,
  currentPath: string,
): Promise<string> {
  const picked = await picker.pickDirectory({
    title: 'Selecionar pasta de sincronização do StudyApp',
    defaultPath: currentPath.trim() || undefined,
  });
  if (typeof picked === 'string' && picked.trim().length > 0) {
    return picked;
  }
  return currentPath;
}

export interface SyncTargetFieldProps {
  readonly providerId: SyncProviderId;
  readonly value: string;
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly isNativePickerSupported: boolean;
  readonly onChange: (value: string) => void;
  readonly onPickFolder: () => void;
}

export function SyncTargetField({
  providerId,
  value,
  placeholder,
  disabled,
  isNativePickerSupported,
  onChange,
  onPickFolder,
}: SyncTargetFieldProps) {
  if (providerId === 'local_folder') {
    const canPickNatively = !disabled && isNativePickerSupported;
    return (
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <input
            id="sync-target-input"
            type="text"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onClick={() => {
              if (canPickNatively && !value.trim()) {
                onPickFolder();
              }
            }}
            placeholder={placeholder}
            className="flex-1 px-3 py-2 rounded-md border text-sm bg-transparent"
            style={{ borderColor: 'var(--border-subtle)' }}
          />
          <button
            type="button"
            onClick={onPickFolder}
            disabled={!canPickNatively}
            className="px-3 py-2 rounded-md text-sm font-semibold border whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Selecionar Pasta
          </button>
        </div>
        {!isNativePickerSupported && (
          <p className="text-xs opacity-70">
            Seletor nativo disponível no aplicativo desktop. Informe o caminho manualmente neste navegador.
          </p>
        )}
      </div>
    );
  }

  return (
    <input
      id="sync-target-input"
      type="text"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
      style={{ borderColor: 'var(--border-subtle)' }}
    />
  );
}

export interface AppProps {
  readonly compositionRoot?: StudyAppCompositionRoot;
  readonly initialSection?: string;
  readonly folderPicker?: IFolderPickerPort;
}

export function App({ compositionRoot, initialSection = 'dashboard', folderPicker }: AppProps = {}) {
  // 1. Root & Stores Dependency Injection
  const root = useMemo(
    () => compositionRoot || createRuntimeCompositionRoot('app-runtime-device'),
    [compositionRoot]
  );
  const resolvedFolderPicker = useMemo(
    () => folderPicker ?? new TauriFolderPicker(),
    [folderPicker]
  );
  const coreStore = useMemo(() => createCoreStudyStore(root), [root]);
  const supportingStore = useMemo(() => createSupportingFlowsStore(root), [root]);

  // 2. Navigation State
  const [activeSection, setActiveSection] = useState<string>(initialSection);
  const [tutorTab, setTutorTab] = useState<'chat' | 'skills'>('chat');

  // 3. Selective Subscriptions to Avoid In-Place Mutation Trap
  const themeMode = useStore(supportingStore, (s: SupportingFlowsState) => s.deviceSettings.themeMode);
  const fontScalePercent = useStore(supportingStore, (s: SupportingFlowsState) => s.deviceSettings.fontScalePercent);
  const layoutDensity = useStore(supportingStore, (s: SupportingFlowsState) => s.deviceSettings.layoutDensity);
  const readingFontFamily = useStore(supportingStore, (s: SupportingFlowsState) => s.deviceSettings.readingFontFamily);

  const activeAttempt = useStore(coreStore, (s: CoreStudyState) => s.activeAttempt);
  const activeAttempts = useStore(coreStore, (s: CoreStudyState) => s.activeAttempts);
  const currentQuestionIndex = useStore(coreStore, (s: CoreStudyState) => s.currentQuestionIndex);
  const simulations = useStore(coreStore, (s: CoreStudyState) => s.simulations);
  const disciplines = useStore(coreStore, (s: CoreStudyState) => s.disciplines);
  const questions = useStore(coreStore, (s: CoreStudyState) => s.questions);
  const weakPoints = useStore(coreStore, (s: CoreStudyState) => s.weakPoints);
  const dashboardSummary = useStore(coreStore, (s: CoreStudyState) => s.dashboardSummary);

  const studyMaterials = useStore(supportingStore, (s: SupportingFlowsState) => s.studyMaterials);
  const ragCitations = useStore(supportingStore, (s: SupportingFlowsState) => s.ragCitations);
  const isSearchingRag = useStore(supportingStore, (s: SupportingFlowsState) => s.isSearchingRag);
  const isIndexingMaterial = useStore(supportingStore, (s: SupportingFlowsState) => s.isIndexingMaterial);
  const ragIndexingProgress = useStore(supportingStore, (s: SupportingFlowsState) => s.ragIndexingProgress);
  const ragSuccessMessage = useStore(supportingStore, (s: SupportingFlowsState) => s.ragSuccessMessage);
  const ragError = useStore(supportingStore, (s: SupportingFlowsState) => s.ragError);
  const inspectedMaterial = useStore(supportingStore, (s: SupportingFlowsState) => s.inspectedMaterial);
  const inspectedMaterialChunks = useStore(supportingStore, (s: SupportingFlowsState) => s.inspectedMaterialChunks);
  const isLoadingMaterialChunks = useStore(supportingStore, (s: SupportingFlowsState) => s.isLoadingMaterialChunks);
  const inspectedChunksError = useStore(supportingStore, (s: SupportingFlowsState) => s.inspectedChunksError);
  const conversations = useStore(supportingStore, (s: SupportingFlowsState) => s.conversations);
  const isLoadingConversations = useStore(supportingStore, (s: SupportingFlowsState) => s.isLoadingConversations);
  const activeConversationId = useStore(supportingStore, (s: SupportingFlowsState) => s.activeConversationId);
  const chatMessages = useStore(supportingStore, (s: SupportingFlowsState) => s.chatMessages);
  const stagedOperations = useStore(supportingStore, (s: SupportingFlowsState) => s.stagedOperations);
  const isAiProcessing = useStore(supportingStore, (s: SupportingFlowsState) => s.isAiProcessing);
  const aiError = useStore(supportingStore, (s: SupportingFlowsState) => s.aiError);
  const spoilerProtectionActive = useStore(supportingStore, (s: SupportingFlowsState) => s.spoilerProtectionActive);
  const skills = useStore(supportingStore, (s: SupportingFlowsState) => s.skills);
  const isLoadingSkills = useStore(supportingStore, (s: SupportingFlowsState) => s.isLoadingSkills);
  const skillsError = useStore(supportingStore, (s: SupportingFlowsState) => s.skillsError);
  const syncConnection = useStore(supportingStore, (s: SupportingFlowsState) => s.syncConnection);
  const syncStatus = useStore(supportingStore, (s: SupportingFlowsState) => s.syncStatus);
  const isSyncing = useStore(supportingStore, (s: SupportingFlowsState) => s.isSyncing);
  const syncError = useStore(supportingStore, (s: SupportingFlowsState) => s.syncError);
  const lastSyncMessage = useStore(supportingStore, (s: SupportingFlowsState) => s.lastSyncMessage);
  const pendingConflicts = useStore(supportingStore, (s: SupportingFlowsState) => s.pendingConflicts);
  const selectedConflict = useStore(supportingStore, (s: SupportingFlowsState) => s.selectedConflict);
  const hasConfiguredAiKey = useStore(supportingStore, (s: SupportingFlowsState) => s.hasConfiguredAiKey);
  const aiApiTier = useStore(supportingStore, (s: SupportingFlowsState) => s.aiApiTier);
  const globalAiModel = useStore(supportingStore, (s: SupportingFlowsState) => s.globalAiModel);
  const credentialError = useStore(supportingStore, (s: SupportingFlowsState) => s.credentialError);
  const availableAiModels = useStore(supportingStore, (s: SupportingFlowsState) => s.availableAiModels);

  // 4. Initial Data Hydration
  useEffect(() => {
    coreStore.getState().loadDisciplines().catch(() => {});
    coreStore.getState().loadQuestions().catch(() => {});
    coreStore.getState().loadSimulations().catch(() => {});
    coreStore.getState().loadActiveAttempts().catch(() => {});
    coreStore.getState().loadWeakPoints().catch(() => {});
    coreStore.getState().loadDashboardSummary().catch(() => {});
    supportingStore.getState().hydrateCredentialStatus().catch(() => {});
    supportingStore.getState().loadStudyMaterials().catch(() => {});
    supportingStore.getState().loadSkills().catch(() => {});
    supportingStore.getState().loadConversations().catch(() => {});
  }, [coreStore, supportingStore]);

  // 5. ThemeEngine Synchronization
  useEffect(() => {
    const prefs: AccessibilityPreferences = {
      themeMode,
      fontScalePercent,
      layoutDensity,
      readingFontFamily,
    };
    ThemeEngine.applyToDocument(prefs);
  }, [themeMode, fontScalePercent, layoutDensity, readingFontFamily]);

  // 6. Global Navigation Shortcuts (Alt+1 .. Alt+8)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const num = Number.parseInt(e.key, 10);
        if (num >= 1 && num <= PRIMARY_NAV_ITEMS.length) {
          e.preventDefault();
          setActiveSection(PRIMARY_NAV_ITEMS[num - 1].id);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, []);

  // 7. ActiveAttemptBanner Persistent Data (RF-127)
  const activeAttemptBannerData = useMemo(() => {
    if (!activeAttempt || (activeAttempt.status !== 'in_progress' && activeAttempt.status !== 'paused')) {
      return null;
    }
    const currentSim = simulations.find((s) => s.id === activeAttempt.simulationId);
    const title = currentSim?.title || `Simulado #${activeAttempt.simulationId}`;
    const totalDurationSeconds = (currentSim as any)?.timeLimitSeconds ?? 3600;
    const remaining = Math.max(0, totalDurationSeconds - activeAttempt.elapsedSeconds);

    return {
      simulationTitle: title,
      remainingSeconds: remaining,
      status: activeAttempt.status,
      onResumeClick: () => setActiveSection('simulations'),
    };
  }, [activeAttempt, simulations]);

  // 8. Simulation Keyboard Runner Integration
  const currentSnapshot = activeAttempt ? activeAttempt.snapshots[currentQuestionIndex] : null;
  const currentOptionCount = currentSnapshot
    ? currentSnapshot.questionType === 'true_false'
      ? 2
      : currentSnapshot.options.length
    : 0;

  const handleSimulationKeyAction = useCallback((action: SimulationKeyAction) => {
    if (!activeAttempt) return;
    if (action.kind === 'toggle_pause') {
      coreStore.getState().togglePause();
      return;
    }
    if (activeAttempt.status !== 'in_progress') return;

    const freshQuestionIndex = coreStore.getState().currentQuestionIndex;
    if (action.kind === 'select_option_index') {
      const snap = activeAttempt.snapshots[freshQuestionIndex];
      if (snap) {
        if (snap.questionType === 'true_false') {
          const val = action.optionIndex === 0;
          coreStore.getState().submitAnswer(snap.questionId, { kind: 'true_false', value: val });
        } else if (snap.options[action.optionIndex]) {
          coreStore.getState().submitAnswer(snap.questionId, {
            kind: 'single_choice',
            selectedOptionId: snap.options[action.optionIndex].id,
          });
        }
      }
    } else if (action.kind === 'next_question') {
      coreStore.getState().nextQuestion();
    } else if (action.kind === 'previous_question') {
      coreStore.getState().previousQuestion();
    } else if (action.kind === 'toggle_flag_review') {
      coreStore.getState().toggleFlagReview();
    }
  }, [activeAttempt, coreStore]);

  useEffect(() => {
    if (activeSection !== 'simulations' || !activeAttempt || (activeAttempt.status !== 'in_progress' && activeAttempt.status !== 'paused')) {
      return;
    }
    const unbind = attachSimulationKeyboardListener({
      getOptionCount: () => (activeAttempt.status === 'in_progress' ? currentOptionCount : 0),
      onAction: handleSimulationKeyAction,
    });
    return unbind;
  }, [activeSection, activeAttempt, currentOptionCount, handleSimulationKeyAction]);

  // Local helper states for inputs
  const [newDiscName, setNewDiscName] = useState('');
  const [ragQuery, setRagQuery] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialContent, setMaterialContent] = useState('');
  const [selectedMaterialFile, setSelectedMaterialFile] = useState<File | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyFeedback, setApiKeyFeedback] = useState<string | null>(null);
  const [selectedSyncProvider, setSelectedSyncProvider] = useState<SyncProviderId>(() => {
    const persisted = syncConnection.providerId;
    if (persisted && getSyncProviderDescriptor(persisted)?.available) {
      return persisted;
    }
    return 'local_folder';
  });
  const [syncTargetInput, setSyncTargetInput] = useState<string>(
    () => syncConnection.targetLabel ?? ''
  );
  const [folderPickerError, setFolderPickerError] = useState<string | null>(null);

  const selectedSyncDescriptor = getSyncProviderDescriptor(selectedSyncProvider);

  const handlePickSyncFolder = async () => {
    if (syncConnection.connected || isSyncing) return;
    setFolderPickerError(null);
    try {
      const nextPath = await pickSyncFolderPath(resolvedFolderPicker, syncTargetInput);
      if (nextPath !== syncTargetInput) {
        setSyncTargetInput(nextPath);
      }
    } catch {
      setFolderPickerError('Não foi possível abrir o seletor nativo de pastas. Informe o caminho manualmente.');
    }
  };

  const handleConnectSyncProvider = (e: FormEvent) => {
    e.preventDefault();
    try {
      supportingStore.getState().connectSyncProvider(selectedSyncProvider, syncTargetInput);
    } catch {
      // Erro detalhado propagado via supportingStore.syncError
    }
  };

  const handleDisconnectSyncProvider = () => {
    supportingStore.getState().disconnectSyncProvider();
    setSyncTargetInput('');
    setFolderPickerError(null);
    if (!getSyncProviderDescriptor(selectedSyncProvider)?.available) {
      setSelectedSyncProvider('local_folder');
    }
  };

  const handleSyncNow = async () => {
    try {
      await supportingStore.getState().pullAndReconcile('dev-client');
    } catch {
      // Erro detalhado propagado via supportingStore.syncError
    }
  };

  const handleSaveApiKey = async (e: FormEvent) => {
    e.preventDefault();
    setApiKeyFeedback(null);
    try {
      await supportingStore.getState().saveAiApiKey(apiKeyInput);
      if (!supportingStore.getState().credentialError) {
        setApiKeyInput('');
        setShowApiKey(false);
        setApiKeyFeedback(
          'Chave de API validada e armazenada no cofre seguro (sem persistência em texto claro).'
        );
      }
    } catch {
      // Erro detalhado propagado via supportingStore.credentialError
    }
  };

  const handleRemoveApiKey = async () => {
    setApiKeyFeedback(null);
    try {
      await supportingStore.getState().removeAiApiKey();
      setApiKeyInput('');
      setShowApiKey(false);
      setApiKeyFeedback('Chave de API removida do cofre local.');
    } catch {
      // Erro detalhado propagado via supportingStore.credentialError
    }
  };

  // 9. Section Renderers
  const renderContent = () => {
    switch (activeSection) {
      case 'dashboard':
        return (
          <section aria-labelledby="dashboard-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="dashboard-heading" className="text-2xl font-bold tracking-tight">
                Painel Geral de Estudos
              </h2>
              <p className="text-sm opacity-75 mt-1">
                Soberania Local-First • Diagnóstico Determinístico • IA Contextual Protegida
              </p>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border bg-surface shadow-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-xs uppercase font-semibold opacity-60">Disciplinas</span>
                <p className="text-2xl font-bold mt-1">{disciplines.length}</p>
              </div>
              <div className="p-4 rounded-xl border bg-surface shadow-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-xs uppercase font-semibold opacity-60">Banco de Questões</span>
                <p className="text-2xl font-bold mt-1">{questions.length}</p>
              </div>
              <div className="p-4 rounded-xl border bg-surface shadow-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-xs uppercase font-semibold opacity-60">Pontos Fracos Ativos</span>
                <p className="text-2xl font-bold mt-1">{weakPoints.length}</p>
              </div>
              <div className="p-4 rounded-xl border bg-surface shadow-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-xs uppercase font-semibold opacity-60">Acurácia Geral</span>
                <p className="text-2xl font-bold mt-1">
                  {dashboardSummary ? `${dashboardSummary.globalAccuracyPercentage.toFixed(1)}%` : '—'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveSection('simulations')}
                className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer shadow-sm"
                style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
              >
                Ir para Simulados
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('analytics')}
                className="px-4 py-2 rounded-lg text-sm font-semibold border cursor-pointer hover:bg-slate-500/10"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Ver Relatório de Desempenho
              </button>
            </div>
          </section>
        );

      case 'knowledge_questions':
        return (
          <section aria-labelledby="kq-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="kq-heading" className="text-2xl font-bold tracking-tight">Árvore de Conhecimento & Questões</h2>
              <p className="text-sm opacity-75 mt-1">Gestão hierárquica e classificação de tópicos (BC-01)</p>
            </header>

            <div className="flex gap-2 items-center">
              <input
                type="text"
                placeholder="Nome da nova disciplina..."
                value={newDiscName}
                onChange={(e) => setNewDiscName(e.target.value)}
                className="px-3 py-2 rounded-md border text-sm flex-1 max-w-sm"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
              <button
                type="button"
                onClick={async () => {
                  if (newDiscName.trim()) {
                    await coreStore.getState().createDiscipline(`disc-${Date.now()}`, newDiscName.trim());
                    setNewDiscName('');
                  }
                }}
                className="px-4 py-2 rounded-md text-sm font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
              >
                Adicionar Disciplina
              </button>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-semibold">Disciplinas ({disciplines.length})</h3>
              <ul className="divide-y rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
                {disciplines.length === 0 ? (
                  <li className="p-4 text-sm opacity-60">Nenhuma disciplina cadastrada.</li>
                ) : (
                  disciplines.map((d) => (
                    <li key={d.id} className="p-3 flex items-center justify-between">
                      <span className="font-medium text-sm">{d.name}</span>
                      <span className="text-xs opacity-60 font-mono">{d.id}</span>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </section>
        );

      case 'simulations':
        return (
          <section aria-labelledby="sim-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="sim-heading" className="text-2xl font-bold tracking-tight">Simulados & Tentativas</h2>
              <p className="text-sm opacity-75 mt-1">Criação de simulados, múltiplas tentativas simultâneas e controle via teclado (BC-02)</p>
            </header>

            <SimulationsPanel
              simulations={simulations}
              activeAttempt={activeAttempt}
              activeAttempts={activeAttempts}
              disciplines={disciplines}
              questions={questions}
              onCreateSimulation={(input) => coreStore.getState().createSimulation(input)}
              onStartAttempt={(simulationId) => coreStore.getState().startAttempt(simulationId)}
              onSwitchAttempt={(attemptId) => coreStore.getState().switchActiveAttempt(attemptId)}
            />

            {activeAttempt ? (
              <div className="p-6 rounded-xl border bg-surface space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex justify-between items-center">
                  <span className="text-sm font-semibold opacity-75">
                    Questão {currentQuestionIndex + 1} de {activeAttempt.snapshots.length}
                  </span>
                  <span className="text-xs px-2 py-1 rounded font-bold uppercase" style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}>
                    {activeAttempt.status}
                  </span>
                </div>

                {/* Question Palette Navigation Bar */}
                <nav aria-label="Navegação rápida de questões" className="flex flex-wrap gap-1.5 py-2">
                  {activeAttempt.snapshots.map((snap, idx) => {
                    const isCurrent = idx === currentQuestionIndex;
                    const resp = activeAttempt.responses instanceof Map
                      ? activeAttempt.responses.get(snap.questionId)
                      : (activeAttempt.responses as any)?.[snap.questionId];
                    const isAnswered = resp && resp.submittedAnswer !== null && resp.submittedAnswer !== undefined;
                    const isFlagged = resp?.flaggedForReview === true;

                    return (
                      <button
                        key={snap.questionId}
                        type="button"
                        onClick={() => coreStore.getState().goToQuestion(idx)}
                        aria-current={isCurrent ? 'true' : undefined}
                        aria-label={`Questão ${idx + 1}${isAnswered ? ' (respondida)' : ''}${isFlagged ? ' (marcada para revisão)' : ''}`}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer border ${
                          isCurrent
                            ? 'ring-2 ring-offset-1 font-extrabold'
                            : isAnswered
                            ? 'opacity-90'
                            : 'opacity-60 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: isCurrent
                            ? 'var(--accent-primary)'
                            : isAnswered
                            ? 'var(--bg-elevated)'
                            : 'transparent',
                          color: isCurrent
                            ? 'var(--accent-primary-fg)'
                            : 'inherit',
                          borderColor: isCurrent
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        {idx + 1}
                        {isFlagged && <span className="ml-0.5 text-amber-500 font-bold" aria-hidden="true">*</span>}
                      </button>
                    );
                  })}
                </nav>

                {currentSnapshot && (
                  <div className="space-y-4">
                    <p className="text-base font-medium leading-relaxed">{currentSnapshot.statement}</p>
                    <div className="space-y-2">
                      {currentSnapshot.questionType === 'true_false' ? (
                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => coreStore.getState().submitAnswer(currentSnapshot.questionId, { kind: 'true_false', value: true })}
                            className="px-4 py-2 rounded-lg border font-semibold text-sm cursor-pointer hover:bg-slate-500/10"
                            style={{ borderColor: 'var(--border-strong)' }}
                          >
                            [1 / A] Certo (Verdadeiro)
                          </button>
                          <button
                            type="button"
                            onClick={() => coreStore.getState().submitAnswer(currentSnapshot.questionId, { kind: 'true_false', value: false })}
                            className="px-4 py-2 rounded-lg border font-semibold text-sm cursor-pointer hover:bg-slate-500/10"
                            style={{ borderColor: 'var(--border-strong)' }}
                          >
                            [2 / B] Errado (Falso)
                          </button>
                        </div>
                      ) : (
                        currentSnapshot.options.map((opt, idx) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => coreStore.getState().submitAnswer(currentSnapshot.questionId, { kind: 'single_choice', selectedOptionId: opt.id })}
                            className="w-full text-left p-3 rounded-lg border text-sm font-medium cursor-pointer hover:bg-slate-500/10"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <span className="font-bold mr-2">[{idx + 1}]</span>
                            {opt.text}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                <div className="flex justify-between pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={currentQuestionIndex <= 0}
                      onClick={() => coreStore.getState().previousQuestion()}
                      className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      ← Anterior (ArrowLeft)
                    </button>
                    <button
                      type="button"
                      disabled={currentQuestionIndex >= activeAttempt.snapshots.length - 1}
                      onClick={() => coreStore.getState().nextQuestion()}
                      className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      Próxima → (ArrowRight)
                    </button>
                    <button
                      type="button"
                      onClick={() => coreStore.getState().toggleFlagReview()}
                      className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      Marcar Revisão (M)
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => coreStore.getState().togglePause()}
                      className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {activeAttempt.status === 'paused' ? 'Retomar (P)' : 'Pausar (P)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => coreStore.getState().finishAttempt()}
                      className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--status-danger)', color: 'var(--status-danger-fg)' }}
                    >
                      Finalizar Prova
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center rounded-xl border border-dashed space-y-3" style={{ borderColor: 'var(--border-strong)' }}>
                <p className="text-sm opacity-75">Nenhum simulado em andamento no momento.</p>
                <p className="text-xs opacity-50">Crie ou inicie um simulado para exercitar o motor de prova.</p>
              </div>
            )}
          </section>
        );

      case 'analytics': {
        const tableRows = AccessibleAnalyticsPresenter.toAccessibleTableRows(weakPoints);
        const meta = AccessibleAnalyticsPresenter.getTableMetadata();
        return (
          <section aria-labelledby="analytics-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="analytics-heading" className="text-2xl font-bold tracking-tight">Diagnóstico de Pontos Fracos</h2>
              <p className="text-sm opacity-75 mt-1">Modelo 5-fatores explicável e acessível WCAG AAA (BC-03)</p>
            </header>

            <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
              <table className="w-full text-left text-sm" aria-label={meta.ariaLabel}>
                <thead className="bg-slate-500/10 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <tr>
                    {meta.columns.map((col) => (
                      <th key={col.key} className="p-3 font-semibold">{col.header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {tableRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-4 text-center opacity-60">
                        Nenhum ponto fraco diagnosticado ainda. Conclua simulados para gerar dados analíticos.
                      </td>
                    </tr>
                  ) : (
                    tableRows.map((row) => (
                      <tr key={row.id} aria-label={row.ariaRowLabel} className="hover:bg-slate-500/5">
                        <td className="p-3 font-medium">{row.nodeKey}</td>
                        <td className="p-3">
                          <SemanticStatusBadge
                            kind={row.severityScoreRaw >= 0.70 ? 'critical_weak_point' : 'moderate_weak_point'}
                          />
                        </td>
                        <td className="p-3 font-mono">{row.severityScoreFormatted}</td>
                        <td className="p-3 text-xs">{row.dominantFactorLabel}</td>
                        <td className="p-3">{row.recoveryLabel}</td>
                        <td className="p-3 font-mono">{row.sampleSize}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );
      }

      case 'materials_rag':
        return (
          <section aria-labelledby="rag-heading" className="space-y-6">
            <header className="border-b pb-4 flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h2 id="rag-heading" className="text-2xl font-bold tracking-tight">Materiais de Estudo & RAG Local</h2>
                <p className="text-sm opacity-75 mt-1">Busca local FTS5 e fusão RRF k=60 (BC-04)</p>
              </div>
              <span
                className="px-2.5 py-1 rounded-full text-xs font-semibold border"
                style={{
                  borderColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary)',
                }}
                title="Motor de recuperação lexical FTS5 em modo de testes (não permanente)"
              >
                FTS5 RAG · Experimental / Em teste
              </span>
            </header>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="font-semibold text-sm">Indexar Novo Material</h3>

                <div className="space-y-1.5">
                  <label htmlFor="rag-file-upload" className="block text-xs font-medium opacity-80">
                    Enviar arquivo (.pdf, .docx, .md, .txt)
                  </label>
                  <input
                    id="rag-file-upload"
                    type="file"
                    accept=".pdf,.docx,.md,.txt"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setSelectedMaterialFile(file);
                      if (file && !materialTitle.trim()) {
                        const dotIdx = file.name.lastIndexOf('.');
                        setMaterialTitle(dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name);
                      }
                    }}
                    className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:cursor-pointer"
                  />
                  {selectedMaterialFile && (
                    <p className="text-xs opacity-75">
                      Arquivo selecionado: <span className="font-semibold">{selectedMaterialFile.name}</span> ({Math.max(1, Math.round(selectedMaterialFile.size / 1024))} KB)
                    </p>
                  )}
                </div>

                <input
                  type="text"
                  placeholder="Título do material..."
                  value={materialTitle}
                  onChange={(e) => setMaterialTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border text-sm"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
                <textarea
                  placeholder="Ou cole o conteúdo textual diretamente..."
                  rows={4}
                  value={materialContent}
                  onChange={(e) => setMaterialContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border text-sm"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />

                {ragIndexingProgress?.active && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="p-3 rounded-md border space-y-1.5"
                    style={{ borderColor: 'var(--accent-primary)' }}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="truncate">{ragIndexingProgress.message}</span>
                      <span className="font-mono font-semibold ml-2">{ragIndexingProgress.percent}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={ragIndexingProgress.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Progresso da indexação de ${ragIndexingProgress.materialTitle}`}
                      className="w-full h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--border-subtle)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${ragIndexingProgress.percent}%`,
                          backgroundColor: 'var(--accent-primary)',
                        }}
                      />
                    </div>
                  </div>
                )}

                {ragSuccessMessage && (
                  <p role="status" className="text-xs px-3 py-2 rounded-md border" style={{ borderColor: 'var(--accent-primary)' }}>
                    {ragSuccessMessage}
                  </p>
                )}
                {ragError && (
                  <p role="alert" className="text-xs px-3 py-2 rounded-md border text-red-600" style={{ borderColor: 'currentColor' }}>
                    {ragError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={
                    isIndexingMaterial ||
                    (!selectedMaterialFile && (!materialTitle.trim() || !materialContent.trim()))
                  }
                  onClick={async () => {
                    try {
                      if (selectedMaterialFile) {
                        await supportingStore
                          .getState()
                          .indexStudyMaterialFile(selectedMaterialFile, materialTitle || undefined);
                        setSelectedMaterialFile(null);
                        setMaterialTitle('');
                        setMaterialContent('');
                      } else if (materialTitle.trim() && materialContent.trim()) {
                        await supportingStore.getState().indexStudyMaterial({
                          id: `mat-${Date.now()}`,
                          title: materialTitle,
                          extractedText: materialContent,
                        });
                        setMaterialTitle('');
                        setMaterialContent('');
                      }
                    } catch {
                      // Erro exibido via ragError na UI
                    }
                  }}
                  className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                >
                  {isIndexingMaterial ? 'Indexando...' : 'Indexar Material'}
                </button>
              </div>

              <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-sm">Pesquisa Híbrida RAG</h3>
                  <span className="text-[10px] font-mono opacity-70">FTS5 (Experimental / Em teste)</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Consulta de estudo..."
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-md border text-sm"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                  <button
                    type="button"
                    onClick={() => supportingStore.getState().searchMaterials(ragQuery).catch(() => {})}
                    disabled={isSearchingRag || !ragQuery.trim()}
                    className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                  >
                    {isSearchingRag ? 'Buscando...' : 'Pesquisar'}
                  </button>
                </div>

                <div className="space-y-2 mt-4 max-h-60 overflow-y-auto">
                  <span className="text-xs font-semibold opacity-60">Resultados / Citações ({ragCitations.length})</span>
                  {ragCitations.map((c) => (
                    <div key={c.chunkId} className="p-2.5 rounded border text-xs space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="flex justify-between font-semibold">
                        <span>{c.materialTitle}</span>
                        <span className="font-mono text-[10px]">Score: {c.rrfScore.toFixed(3)}</span>
                      </div>
                      <p className="opacity-80 italic">{c.excerpt}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="font-semibold text-sm">Materiais Indexados ({studyMaterials.length})</h3>
              {studyMaterials.length === 0 ? (
                <p className="text-xs opacity-60">Nenhum material indexado ainda. Envie um arquivo ou cole um texto acima.</p>
              ) : (
                <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {studyMaterials.map((mat) => (
                    <li key={mat.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{mat.title}</p>
                        <p className="text-xs opacity-60">{mat.filePath}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase border" style={{ borderColor: 'var(--border-subtle)' }}>
                          {mat.format}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                          {mat.indexingStatus}
                        </span>
                        <button
                          type="button"
                          onClick={() => supportingStore.getState().openMaterialChunksViewer(mat.id).catch(() => {})}
                          className="px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer"
                          style={{
                            borderColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          Ver chunks
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <RagChunksViewerModal
              material={inspectedMaterial}
              chunks={inspectedMaterialChunks}
              isLoading={isLoadingMaterialChunks}
              error={inspectedChunksError}
              onClose={() => supportingStore.getState().closeMaterialChunksViewer()}
            />
          </section>
        );

      case 'ai_tutor':
        return (
          <section aria-labelledby="tutor-heading" className="space-y-6">
            <header className="border-b pb-4 flex flex-wrap justify-between items-center gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h2 id="tutor-heading" className="text-2xl font-bold tracking-tight">Tutor Pedagógico IA & Skills</h2>
                <p className="text-sm opacity-75 mt-1">Proteção Anti-Spoiler AI-03 e Staged Operations AI-05 (BC-05)</p>
              </div>
              {spoilerProtectionActive && (
                <SemanticStatusBadge kind="anti_spoiler_active" />
              )}
            </header>

            <div
              role="tablist"
              aria-label="Seções do Tutor Pedagógico IA"
              className="flex items-center gap-2 border-b pb-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                id="tutor-tab-chat"
                type="button"
                role="tab"
                aria-selected={tutorTab === 'chat'}
                aria-controls="tutor-panel-chat"
                onClick={() => setTutorTab('chat')}
                className="px-4 py-2 rounded-md text-sm font-semibold border cursor-pointer transition-colors"
                style={
                  tutorTab === 'chat'
                    ? {
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-primary-fg)',
                        borderColor: 'var(--accent-primary)',
                      }
                    : {
                        backgroundColor: 'transparent',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--border-subtle)',
                      }
                }
              >
                Chat com Tutor
              </button>
              <button
                id="tutor-tab-skills"
                type="button"
                role="tab"
                aria-selected={tutorTab === 'skills'}
                aria-controls="tutor-panel-skills"
                onClick={() => {
                  setTutorTab('skills');
                  supportingStore.getState().loadSkills().catch(() => {});
                }}
                className="px-4 py-2 rounded-md text-sm font-semibold border cursor-pointer transition-colors"
                style={
                  tutorTab === 'skills'
                    ? {
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-primary-fg)',
                        borderColor: 'var(--accent-primary)',
                      }
                    : {
                        backgroundColor: 'transparent',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--border-subtle)',
                      }
                }
              >
                Skills ({skills.length})
              </button>
            </div>

            {tutorTab === 'skills' ? (
              <div id="tutor-panel-skills" role="tabpanel" aria-labelledby="tutor-tab-skills">
                <TutorSkillsPanel
                  skills={skills}
                  isLoading={isLoadingSkills}
                  error={skillsError}
                  onToggleEnabled={(skillId, enabled) =>
                    supportingStore.getState().toggleSkillEnabled(skillId, enabled)
                  }
                  onRegisterSkill={(input) => supportingStore.getState().registerSkill(input)}
                />
              </div>
            ) : (
            <div id="tutor-panel-chat" role="tabpanel" aria-labelledby="tutor-tab-chat" className="space-y-3">
              <div
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
              >
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <label htmlFor="tutor-conversation-select" className="text-xs font-semibold uppercase opacity-75 whitespace-nowrap">
                    Histórico ({conversations.length})
                  </label>
                  <select
                    id="tutor-conversation-select"
                    aria-label="Selecionar conversa salva"
                    value={activeConversationId ?? ''}
                    disabled={isLoadingConversations || isAiProcessing}
                    onChange={(e) => {
                      const selectedId = e.target.value;
                      if (selectedId) {
                        supportingStore.getState().selectConversation(selectedId).catch(() => {});
                      } else {
                        supportingStore.getState().startNewConversation();
                      }
                    }}
                    className="flex-1 px-2.5 py-1.5 rounded-md border text-xs bg-transparent"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <option value="">
                      {isLoadingConversations
                        ? 'Carregando conversas...'
                        : conversations.length === 0
                          ? 'Nenhuma conversa salva'
                          : 'Nova conversa...'}
                    </option>
                    {conversations.map((conv) => (
                      <option key={conv.id} value={conv.id}>
                        {conv.title} ({conv.messages.length} msg)
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={isAiProcessing}
                  onClick={() => supportingStore.getState().startNewConversation()}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  Nova conversa
                </button>
              </div>

              <div className="p-4 rounded-xl border h-96 overflow-y-auto space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                {chatMessages.length === 0 ? (
                  <p className="text-sm opacity-60 text-center pt-20">Inicie uma conversa pedagógica com o Tutor IA.</p>
                ) : (
                  chatMessages.map((msg, i) => (
                    <div key={i} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`px-3.5 py-2 rounded-xl text-sm ${
                          msg.role === 'user' ? 'max-w-lg whitespace-pre-wrap' : 'max-w-2xl'
                        }`}
                        style={{
                          backgroundColor: msg.role === 'user' ? 'var(--accent-primary)' : 'var(--bg-elevated)',
                          color: msg.role === 'user' ? 'var(--accent-primary-fg)' : 'var(--text-primary)',
                        }}
                      >
                        {msg.role === 'user' ? (
                          msg.content
                        ) : (
                          <MarkdownMessage content={msg.content} />
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {aiError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-lg border text-xs"
                  style={{
                    borderColor: 'var(--status-danger)',
                    color: 'var(--status-danger)',
                    backgroundColor: 'var(--bg-elevated)',
                  }}
                >
                  {aiError}
                  {!hasConfiguredAiKey && ' — Configure sua chave de API Gemini em Sync & Ajustes.'}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Tire uma dúvida conceitual..."
                  value={chatInput}
                  disabled={isAiProcessing}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && chatInput.trim() && !isAiProcessing) {
                      supportingStore.getState().sendAiMessage(chatInput.trim()).catch(() => {});
                      setChatInput('');
                    }
                  }}
                  className="flex-1 px-3 py-2 rounded-md border text-sm disabled:opacity-60"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
                <button
                  type="button"
                  disabled={isAiProcessing || !chatInput.trim()}
                  onClick={() => {
                    if (chatInput.trim() && !isAiProcessing) {
                      supportingStore.getState().sendAiMessage(chatInput.trim()).catch(() => {});
                      setChatInput('');
                    }
                  }}
                  className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                >
                  {isAiProcessing ? 'Pensando...' : 'Enviar'}
                </button>
              </div>

              {stagedOperations.length > 0 && (
                <div className="p-4 rounded-xl border space-y-3 mt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <h3 className="font-semibold text-sm">Operações em Staging ({stagedOperations.length})</h3>
                  {stagedOperations.map((op) => (
                    <div key={op.operationId} className="flex justify-between items-center p-3 rounded border" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div>
                        <span className="font-semibold text-sm mr-2">{op.summary}</span>
                        <SemanticStatusBadge kind="staged_draft" />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => supportingStore.getState().resolveStagedOperation(op.operationId, 'approved')}
                          className="px-3 py-1 rounded text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--status-success)', color: 'var(--status-success-fg)' }}
                        >
                          Aprovar
                        </button>
                        <button
                          type="button"
                          onClick={() => supportingStore.getState().resolveStagedOperation(op.operationId, 'rejected')}
                          className="px-3 py-1 rounded text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--status-danger)', color: 'var(--status-danger-fg)' }}
                        >
                          Rejeitar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}
          </section>
        );

      case 'lifecycle_backup':
        return (
          <section aria-labelledby="life-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="life-heading" className="text-2xl font-bold tracking-tight">Lixeira & Backup Atômico</h2>
              <p className="text-sm opacity-75 mt-1">Exclusão em cascata atômica e detecção de duplicatas (BC-06)</p>
            </header>

            <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="font-semibold text-sm">Lixeira com Cascade Soft-Delete</h3>
              <p className="text-xs opacity-75">
                Exclusão com preservação de lote (TrashBatchId) para reversão e restauração integral.
              </p>
            </div>
          </section>
        );

      case 'sync_settings':
      default:
        return (
          <section aria-labelledby="settings-heading" className="space-y-6">
            <header className="border-b pb-4" style={{ borderColor: 'var(--border-subtle)' }}>
              <h2 id="settings-heading" className="text-2xl font-bold tracking-tight">Sincronização & Ajustes do Sistema</h2>
              <p className="text-sm opacity-75 mt-1">Preferências de acessibilidade WCAG AAA e status de nuvem (BC-07 & BC-08)</p>
            </header>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl border space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="font-semibold text-base">Aparência & Acessibilidade</h3>

                <div>
                  <label className="text-xs font-semibold uppercase opacity-75">Tema Visual</label>
                  <div className="flex gap-2 mt-1">
                    {(['light', 'dark', 'high_contrast'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => supportingStore.getState().updateAccessibilityPreferences({ themeMode: t })}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                          themeMode === t ? 'ring-2' : ''
                        }`}
                        style={{
                          borderColor: themeMode === t ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        }}
                      >
                        {t === 'light' ? 'Claro' : t === 'dark' ? 'Escuro' : 'Alto Contraste'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase opacity-75">Densidade do Layout</label>
                  <div className="flex gap-2 mt-1">
                    {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => supportingStore.getState().updateAccessibilityPreferences({ layoutDensity: d })}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer ${
                          layoutDensity === d ? 'ring-2' : ''
                        }`}
                        style={{
                          borderColor: layoutDensity === d ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        }}
                      >
                        {d === 'compact' ? 'Compacto' : d === 'comfortable' ? 'Confortável' : 'Espaçoso'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold uppercase opacity-75">Escala de Fonte</label>
                    <span className="text-xs font-mono font-bold">{fontScalePercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={150}
                    step={5}
                    value={fontScalePercent}
                    onChange={(e) =>
                      supportingStore.getState().updateAccessibilityPreferences({
                        fontScalePercent: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full mt-1"
                  />
                </div>
              </div>

              <div className="p-5 rounded-xl border space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-base">Sincronização Multi-Dispositivo (E2EE)</h3>
                    <p className="text-xs opacity-75 mt-0.5">
                      Sincronize apenas as 14 tabelas primárias com criptografia ponta a ponta, escolhendo o provedor de sua preferência.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <SemanticStatusBadge
                      kind={
                        !syncConnection.connected
                          ? 'moderate_weak_point'
                          : syncStatus === 'error'
                            ? 'incorrect'
                            : syncStatus === 'conflict_detected'
                              ? 'critical_weak_point'
                              : syncStatus === 'syncing'
                                ? 'in_recovery'
                                : 'correct'
                      }
                    />
                    <span className="text-xs font-medium">
                      {!syncConnection.connected
                        ? 'Desconectado'
                        : syncStatus === 'error'
                          ? 'Erro na sincronização'
                          : syncStatus === 'conflict_detected'
                            ? 'Conflito detectado'
                            : syncStatus === 'syncing'
                              ? 'Sincronizando...'
                              : 'Conectado · Em dia'}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleConnectSyncProvider} className="space-y-3">
                  <div className="space-y-1.5">
                    <label htmlFor="sync-provider-select" className="block text-xs font-semibold uppercase opacity-75">
                      Provedor de Sincronização
                    </label>
                    <select
                      id="sync-provider-select"
                      value={selectedSyncProvider}
                      disabled={syncConnection.connected || isSyncing}
                      onChange={(e) => setSelectedSyncProvider(e.target.value as SyncProviderId)}
                      className="w-full px-3 py-2 rounded-md border text-sm"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {SYNC_PROVIDERS.map((provider) => (
                        <option key={provider.id} value={provider.id} disabled={!provider.available}>
                          {provider.label}
                        </option>
                      ))}
                    </select>
                    {selectedSyncDescriptor && (
                      <p className="text-xs opacity-75">{selectedSyncDescriptor.description}</p>
                    )}
                    {selectedSyncDescriptor?.availabilityNote && (
                      <p className="text-xs opacity-70">{selectedSyncDescriptor.availabilityNote}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="sync-target-input" className="block text-xs font-semibold uppercase opacity-75">
                      Destino / Conta
                    </label>
                    <SyncTargetField
                      providerId={selectedSyncProvider}
                      value={syncConnection.connected ? (syncConnection.targetLabel ?? '') : syncTargetInput}
                      placeholder={selectedSyncDescriptor?.targetPlaceholder ?? 'Informe a pasta ou conta de sincronização'}
                      disabled={syncConnection.connected || isSyncing}
                      isNativePickerSupported={resolvedFolderPicker.isSupported()}
                      onChange={(val) => {
                        setFolderPickerError(null);
                        setSyncTargetInput(val);
                      }}
                      onPickFolder={() => {
                        void handlePickSyncFolder();
                      }}
                    />
                    {folderPickerError && (
                      <p className="text-xs text-red-500" role="alert">
                        {folderPickerError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!syncConnection.connected ? (
                      <button
                        key="sync-connect-btn"
                        type="submit"
                        disabled={!selectedSyncDescriptor?.available || isSyncing}
                        className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                      >
                        Conectar
                      </button>
                    ) : (
                      <button
                        key="sync-disconnect-btn"
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          handleDisconnectSyncProvider();
                        }}
                        disabled={isSyncing}
                        className="px-4 py-2 rounded-md text-sm font-semibold border cursor-pointer disabled:opacity-50"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        Desconectar
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!syncConnection.connected || isSyncing}
                      onClick={handleSyncNow}
                      className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                    >
                      {isSyncing ? 'Sincronizando...' : 'Sincronizar Agora'}
                    </button>
                  </div>
                </form>

                {syncConnection.connected && syncConnection.lastSyncedAt && (
                  <p className="text-xs opacity-75">
                    Última sincronização: {new Date(syncConnection.lastSyncedAt).toLocaleString()}
                  </p>
                )}

                {lastSyncMessage && !syncError && (
                  <p className="text-xs font-medium" style={{ color: 'var(--status-success)' }}>
                    {lastSyncMessage}
                  </p>
                )}

                {syncError && (
                  <p className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                    {syncError}
                  </p>
                )}

                {pendingConflicts.length > 0 && (
                  <div className="p-3 rounded-md border space-y-2" style={{ borderColor: 'var(--status-danger)' }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                        {pendingConflicts.length} conflito(s) causal(is) aguardando resolução.
                      </p>
                      <button
                        type="button"
                        onClick={() => supportingStore.getState().selectConflict(pendingConflicts[0])}
                        className="px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer"
                        style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
                      >
                        Revisar Conflito
                      </button>
                    </div>
                    {selectedConflict && (
                      <div className="text-xs space-y-2 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                        <p className="font-medium">
                          Entidade: {selectedConflict.entityType} ({selectedConflict.entityId})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              supportingStore
                                .getState()
                                .resolveSyncConflict(selectedConflict.id, selectedConflict.localPayloadJson)
                            }
                            className="px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            Manter Versão Local
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              supportingStore
                                .getState()
                                .resolveSyncConflict(selectedConflict.id, selectedConflict.remotePayloadJson)
                            }
                            className="px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            Aplicar Versão Remota
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="md:col-span-2 p-5 rounded-xl border space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-base">
                      Credenciais de IA &amp; Cofre Nativo (BYOK — RF-54..RF-57 / RN-07)
                    </h3>
                    <p className="text-xs opacity-75 mt-0.5">
                      Provedor ativo: Google Gemini. A chave é validada pelo domínio e mantida apenas no cofre seguro.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <SemanticStatusBadge
                      kind={hasConfiguredAiKey ? 'correct' : 'moderate_weak_point'}
                    />
                    <span className="text-xs font-medium">
                      {hasConfiguredAiKey ? 'Chave API configurada no cofre local' : 'Nenhuma chave configurada'}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleSaveApiKey} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label htmlFor="ai-api-tier-select" className="block text-xs font-semibold uppercase opacity-75">
                        Plano da Chave API
                      </label>
                      <select
                        id="ai-api-tier-select"
                        value={aiApiTier}
                        onChange={(e) =>
                          supportingStore.getState().setAiApiTier(e.target.value === 'paid' ? 'paid' : 'free')
                        }
                        className="w-full px-3 py-2 rounded-md border text-sm"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <option value="free">Gratuito (Modelos Free)</option>
                        <option value="paid">Pago (Modelos Free + Paid)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="global-ai-model-select" className="block text-xs font-semibold uppercase opacity-75">
                        Modelo Global de IA (RF-57)
                      </label>
                      <select
                        id="global-ai-model-select"
                        value={globalAiModel}
                        disabled={!hasConfiguredAiKey}
                        onChange={(e) => supportingStore.getState().setGlobalAiModel(e.target.value)}
                        className="w-full px-3 py-2 rounded-md border text-sm"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        {availableAiModels.map((model) => (
                          <option key={model.id} value={model.id}>
                            {model.displayName !== model.id ? `${model.displayName} (${model.id})` : model.id}
                          </option>
                        ))}
                      </select>

                      {!hasConfiguredAiKey && (
                        <p className="text-xs opacity-75">Configure a chave para selecionar o modelo de IA.</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="gemini-api-key-input" className="block text-xs font-semibold uppercase opacity-75">
                      Chave de API Gemini (BYOK)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="gemini-api-key-input"
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder={hasConfiguredAiKey ? '•••••••••••••••• (chave já configurada)' : 'AIza...'}
                        autoComplete="off"
                        className="flex-1 px-3 py-2 rounded-md border text-sm bg-transparent"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        className="px-3 py-2 rounded-md border text-xs font-semibold cursor-pointer hover:bg-slate-500/10"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {showApiKey ? 'Ocultar' : 'Mostrar'}
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-2 flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
                    >
                      Salvar Chave no Cofre Local
                    </button>
                    {hasConfiguredAiKey && (
                      <button
                        type="button"
                        onClick={handleRemoveApiKey}
                        className="px-4 py-2 rounded-md border text-sm font-semibold cursor-pointer hover:bg-red-500/10"
                        style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
                      >
                        Remover Chave
                      </button>
                    )}
                  </div>
                </form>

                <p className="text-xs opacity-75">
                  Aviso de Segurança (RN-07 / SEC-01): Chaves de API nunca são gravadas no banco SQLite, em logs de telemetria ou na sincronização em nuvem.
                </p>

                {credentialError && (
                  <p role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                    {credentialError}
                  </p>
                )}
                {apiKeyFeedback && !credentialError && (
                  <p role="status" className="text-xs font-semibold" style={{ color: 'var(--status-success)' }}>
                    {apiKeyFeedback}
                  </p>
                )}
              </div>
            </div>
          </section>
        );
    }
  };

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      activeAttempt={activeAttemptBannerData}
    >
      {renderContent()}
      {activeSection !== 'materials_rag' && ragIndexingProgress !== null && (
        <RagIndexingToast
          progress={ragIndexingProgress}
          onDismiss={() => supportingStore.getState().dismissRagIndexingToast()}
          onOpenMaterials={() => setActiveSection('materials_rag')}
        />
      )}
    </AppShell>
  );
}

export default App;
