import { createStore } from 'zustand/vanilla';
import {
  AnalyticsApplicationService,
  DashboardSummaryDto,
} from '../../application/analytics/AnalyticsApplicationService';
import {
  KnowledgeApplicationService,
  DisciplineDto,
  SubjectDto,
  SubtopicDto,
  KnowledgeTreeDagDto,
} from '../../application/knowledge/KnowledgeApplicationService';
import {
  ClassificationInput,
  QuestionApplicationService,
  QuestionCreationInput,
  QuestionDto,
} from '../../application/question/QuestionApplicationService';
import {
  SimulationApplicationService,
  SimulationDto,
  UpdateSimulationInput,
} from '../../application/simulation/SimulationApplicationService';
import {
  AttemptApplicationService,
  AttemptDto,
  QuestionResponseDto,
} from '../../application/simulation/AttemptApplicationService';
import { WeakPointRecord } from '../../domain/analytics/WeakPointModels';
import { SubmittedAnswer } from '../../domain/simulation/QuestionResponse';
import { CorrectionTiming, SimulationMode } from '../../domain/simulation/Simulation';
import { SelectionCriteriaProps } from '../../domain/simulation/SelectionCriteria';

export interface CreateSimulationStoreInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly mode: SimulationMode;
  readonly questionIds?: ReadonlyArray<string>;
  readonly criteria?: SelectionCriteriaProps;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
}

export type UpdateSimulationStoreInput = UpdateSimulationInput;

export interface CoreStudyStoreDependencies {
  readonly knowledgeApp: KnowledgeApplicationService;
  readonly questionApp: QuestionApplicationService;
  readonly simulationApp: SimulationApplicationService | any;
  readonly attemptApp?: AttemptApplicationService;
  readonly analyticsApp: AnalyticsApplicationService;
}

export interface CoreStudyState {
  // Knowledge Slice (BC-01)
  disciplines: DisciplineDto[];
  subjects: SubjectDto[];
  subtopics: SubtopicDto[];
  selectedDisciplineId: string | null;
  knowledgeTree: KnowledgeTreeDagDto | null;
  loadDisciplines: () => Promise<void>;
  loadKnowledgeTree: (disciplineId?: string) => Promise<void>;
  createDiscipline: (id: string, name: string, description?: string) => Promise<void>;
  renameDiscipline: (id: string, name: string) => Promise<DisciplineDto>;
  createSubject: (input: {
    id?: string;
    disciplineId: string;
    name: string;
    description?: string;
  }) => Promise<SubjectDto>;
  updateSubject: (input: {
    id: string;
    name?: string;
    description?: string;
  }) => Promise<SubjectDto>;
  createSubtopic: (input: {
    id?: string;
    subjectId: string;
    parentSubtopicId?: string | null;
    name: string;
    description?: string;
  }) => Promise<SubtopicDto>;
  updateSubtopic: (input: {
    id: string;
    name?: string;
    description?: string;
  }) => Promise<SubtopicDto>;
  selectDiscipline: (id: string | null) => void;

  // Questions Slice (BC-01)
  questions: QuestionDto[];
  loadQuestions: (disciplineId?: string) => Promise<void>;
  createQuestion: (input: QuestionCreationInput) => Promise<QuestionDto>;
  updateQuestion: (questionId: string, updates: Partial<QuestionCreationInput>) => Promise<QuestionDto>;
  approveQuestion: (questionId: string, classifications?: ClassificationInput[]) => Promise<QuestionDto>;
  rejectQuestion: (questionId: string) => Promise<void>;
  trashQuestion: (questionId: string) => Promise<void>;
  moveQuestionToDiscipline: (questionId: string, targetDisciplineId: string) => Promise<QuestionDto>;

  // Simulation & Attempt Slice (BC-02)
  simulations: SimulationDto[];
  activeAttempt: AttemptDto | null;
  activeAttempts: AttemptDto[];
  lastFinishedAttempt: AttemptDto | null;
  currentQuestionIndex: number;
  loadSimulations: () => Promise<void>;
  loadActiveAttempts: () => Promise<void>;
  createSimulation: (input: CreateSimulationStoreInput) => Promise<SimulationDto>;
  updateSimulation: (simulationId: string, input: UpdateSimulationStoreInput) => Promise<SimulationDto>;
  trashSimulation: (simulationId: string) => Promise<void>;
  startAttempt: (simulationId: string, attemptId?: string) => Promise<void>;
  switchActiveAttempt: (attemptId: string) => Promise<void>;
  submitAnswer: (questionId: string, answer: SubmittedAnswer, deltaSeconds?: number) => Promise<void>;
  togglePause: () => Promise<void>;
  toggleFlagReview: () => Promise<void>;
  nextQuestion: () => void;
  previousQuestion: () => void;
  goToQuestion: (index: number) => void;
  finishAttempt: (elapsedSeconds?: number) => Promise<void>;
  clearLastFinishedAttempt: () => void;
  startAndFinishQuickAttempt: (
    attemptId: string,
    simulationId: string,
    answers: ReadonlyArray<{ questionId: string; answer: SubmittedAnswer }>
  ) => Promise<void>;

  // Analytics Slice (BC-03)
  weakPoints: WeakPointRecord[];
  dashboardSummary: DashboardSummaryDto | null;
  loadWeakPoints: () => Promise<void>;
  loadDashboardSummary: (periodDays?: number) => Promise<void>;
}

export function resolveAttemptResponse(
  attempt: AttemptDto | null,
  questionId: string
): QuestionResponseDto | null {
  if (!attempt || !attempt.responses) return null;
  if (attempt.responses instanceof Map) {
    return attempt.responses.get(questionId) ?? null;
  }
  const record = attempt.responses as unknown as Record<string, QuestionResponseDto | undefined>;
  return record[questionId] ?? null;
}

export function resolveSubmittedAnswer(
  attempt: AttemptDto | null,
  questionId: string
): SubmittedAnswer | null {
  return resolveAttemptResponse(attempt, questionId)?.submittedAnswer ?? null;
}

export function createCoreStudyStore(deps: CoreStudyStoreDependencies) {
  // Helper resolving attempt runner from either attemptApp or simulationApp
  const resolveAttemptApp = () => {
    if (deps.attemptApp) return deps.attemptApp;
    if (typeof deps.simulationApp.startAttempt === 'function') {
      return deps.simulationApp;
    }
    throw new Error('Attempt operations not provided in simulationApp or attemptApp dependencies.');
  };

  const upsertActiveAttemptInList = (
    list: AttemptDto[],
    updated: AttemptDto
  ): AttemptDto[] => {
    const isStillActive = updated.status === 'in_progress' || updated.status === 'paused';
    const filtered = list.filter((a) => a.id !== updated.id);
    if (!isStillActive) return filtered;
    const next = [updated, ...filtered];
    return next.sort((a, b) => {
      if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
      if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
      return b.startedAt.localeCompare(a.startedAt);
    });
  };

  return createStore<CoreStudyState>((set, get) => ({
    disciplines: [],
    subjects: [],
    subtopics: [],
    selectedDisciplineId: null,
    knowledgeTree: null,
    questions: [],
    simulations: [],
    activeAttempt: null,
    activeAttempts: [],
    lastFinishedAttempt: null,
    currentQuestionIndex: 0,
    weakPoints: [],
    dashboardSummary: null,

    // BC-01 Knowledge Actions
    loadDisciplines: async () => {
      const list = await deps.knowledgeApp.listDisciplines();
      set({ disciplines: list });
    },

    loadKnowledgeTree: async (disciplineId?: string) => {
      const tree = await deps.knowledgeApp.getKnowledgeTreeDag(
        disciplineId ? { disciplineId } : undefined
      );
      set({
        knowledgeTree: tree,
        disciplines: tree.disciplines,
        subjects: tree.subjects,
        subtopics: tree.subtopics,
      });
    },

    createDiscipline: async (id: string, name: string, description = '') => {
      const created = await deps.knowledgeApp.createDiscipline({ id, name, description });
      set((state) => ({ disciplines: [...state.disciplines, created] }));
    },

    renameDiscipline: async (id: string, name: string) => {
      const updated = await deps.knowledgeApp.updateDiscipline({ id, name });
      set((state) => ({
        disciplines: state.disciplines.map((d) => (d.id === updated.id ? updated : d)),
      }));
      return updated;
    },

    createSubject: async (input) => {
      const created = await deps.knowledgeApp.createSubject(input);
      set((state) => ({ subjects: [...state.subjects, created] }));
      return created;
    },

    updateSubject: async (input) => {
      const updated = await deps.knowledgeApp.updateSubject(input);
      set((state) => ({
        subjects: state.subjects.map((s) => (s.id === updated.id ? updated : s)),
      }));
      return updated;
    },

    createSubtopic: async (input) => {
      const created = await deps.knowledgeApp.createSubtopic(input);
      set((state) => ({ subtopics: [...state.subtopics, created] }));
      return created;
    },

    updateSubtopic: async (input) => {
      const updated = await deps.knowledgeApp.updateSubtopic(input);
      set((state) => ({
        subtopics: state.subtopics.map((st) => (st.id === updated.id ? updated : st)),
      }));
      return updated;
    },

    selectDiscipline: (id: string | null) => {
      set({ selectedDisciplineId: id });
    },

    // BC-01 Question Actions
    loadQuestions: async (disciplineId?: string) => {
      let questions: QuestionDto[] = [];
      const qApp = deps.questionApp as any;
      if (typeof qApp.listQuestions === 'function') {
        questions = await qApp.listQuestions(disciplineId ? { disciplineId } : undefined);
      } else if (typeof qApp.queryQuestions === 'function') {
        const res = await qApp.queryQuestions(disciplineId ? { disciplineId } : undefined);
        questions = Array.isArray(res) ? res : res.items || [];
      }
      set({ questions });
    },

    createQuestion: async (input: QuestionCreationInput) => {
      const created = await deps.questionApp.createQuestion(input);
      set((state) => ({
        questions: [created, ...state.questions.filter((q) => q.id !== created.id)],
      }));
      return created;
    },

    updateQuestion: async (questionId: string, updates: Partial<QuestionCreationInput>) => {
      const updated = await deps.questionApp.updateQuestion(questionId, updates);
      set((state) => ({
        questions: state.questions.map((q) => (q.id === updated.id ? updated : q)),
      }));
      return updated;
    },

    approveQuestion: async (questionId: string, classifications?: ClassificationInput[]) => {
      const approved = await deps.questionApp.publishQuestion({
        questionId,
        classifications,
      });
      set((state) => ({
        questions: state.questions.map((q) => (q.id === approved.id ? approved : q)),
      }));
      return approved;
    },

    rejectQuestion: async (questionId: string) => {
      await deps.questionApp.rejectQuestion(questionId);
      set((state) => ({
        questions: state.questions.filter((q) => q.id !== questionId),
      }));
    },

    trashQuestion: async (questionId: string) => {
      await deps.questionApp.trashQuestion(questionId);
      set((state) => ({
        questions: state.questions.filter((q) => q.id !== questionId),
      }));
    },

    moveQuestionToDiscipline: async (questionId: string, targetDisciplineId: string) => {
      const updated = await deps.questionApp.moveQuestionToDiscipline({
        questionId,
        disciplineId: targetDisciplineId,
      });
      set((state) => ({
        questions: state.questions.map((q) => (q.id === updated.id ? updated : q)),
      }));
      return updated;
    },

    // BC-02 Simulation & Attempt Actions
    loadSimulations: async () => {
      if (typeof deps.simulationApp?.listSimulations === 'function') {
        const list = await deps.simulationApp.listSimulations();
        set({ simulations: list });
      }
    },

    loadActiveAttempts: async () => {
      const runner = resolveAttemptApp() as any;
      let list: AttemptDto[] = [];
      if (typeof runner.listActiveAttempts === 'function') {
        list = await runner.listActiveAttempts();
      } else if (typeof runner.listAttempts === 'function') {
        const all: AttemptDto[] = await runner.listAttempts({ includeTrashed: false });
        list = all.filter((a) => a.status === 'in_progress' || a.status === 'paused');
      }
      const current = get().activeAttempt;
      const inProgress = list.find((a) => a.status === 'in_progress') ?? null;
      const nextActive =
        (current && list.find((a) => a.id === current.id)) ||
        inProgress ||
        list[0] ||
        null;
      set({ activeAttempts: list, activeAttempt: nextActive });
    },

    createSimulation: async (input: CreateSimulationStoreInput) => {
      let created: SimulationDto;
      if (input.mode === 'manual' && typeof deps.simulationApp?.createManualSimulation === 'function') {
        created = await deps.simulationApp.createManualSimulation({
          id: input.id,
          title: input.title,
          description: input.description,
          questionIds: input.questionIds ?? [],
          timeLimitSeconds: input.timeLimitSeconds,
          correctionTiming: input.correctionTiming,
        });
      } else if (
        (input.mode === 'criteria' || input.mode === 'recovery') &&
        input.criteria &&
        typeof deps.simulationApp?.createCriteriaSimulation === 'function'
      ) {
        created = await deps.simulationApp.createCriteriaSimulation({
          id: input.id,
          title: input.title,
          description: input.description,
          criteria: input.criteria,
          timeLimitSeconds: input.timeLimitSeconds,
          correctionTiming: input.correctionTiming,
          mode: input.mode,
        });
      } else if (typeof deps.simulationApp?.createSimulation === 'function') {
        created = await deps.simulationApp.createSimulation(input);
      } else {
        throw new Error('simulationApp does not provide simulation creation methods.');
      }

      set((state) => ({
        simulations: [created, ...state.simulations.filter((s) => s.id !== created.id)],
      }));
      return created;
    },

    updateSimulation: async (simulationId: string, input: UpdateSimulationStoreInput) => {
      const updated = await deps.simulationApp.updateSimulation(simulationId, input);
      set((state) => ({
        simulations: state.simulations.map((s) => (s.id === updated.id ? updated : s)),
      }));
      return updated;
    },

    trashSimulation: async (simulationId: string) => {
      await deps.simulationApp.deleteSimulation(simulationId);
      set((state) => ({
        simulations: state.simulations.filter((s) => s.id !== simulationId),
      }));
    },

    startAttempt: async (simulationId: string, attemptId?: string) => {
      const runner = resolveAttemptApp();

      // If another attempt is currently in_progress, pause it first to support simultaneous attempts (A-02)
      const currentActive = get().activeAttempt;
      if (
        currentActive &&
        currentActive.status === 'in_progress' &&
        typeof runner.pauseAttempt === 'function'
      ) {
        const paused = await runner.pauseAttempt(currentActive.id);
        set((state) => ({
          activeAttempts: upsertActiveAttemptInList(state.activeAttempts, paused),
        }));
      }

      if (typeof runner.startAttempt !== 'function') {
        throw new Error('runner does not provide startAttempt');
      }

      const attempt: AttemptDto = await runner.startAttempt(simulationId, attemptId, {
        allowPausedCoexistence: true,
      });

      set((state) => ({
        activeAttempt: attempt,
        activeAttempts: upsertActiveAttemptInList(state.activeAttempts, attempt),
        lastFinishedAttempt: null,
        currentQuestionIndex: 0,
      }));
    },

    switchActiveAttempt: async (attemptId: string) => {
      const runner = resolveAttemptApp();
      const currentActive = get().activeAttempt;

      if (currentActive && currentActive.id === attemptId) {
        if (currentActive.status === 'paused' && typeof runner.resumeAttempt === 'function') {
          const resumed = await runner.resumeAttempt(attemptId);
          set((state) => ({
            activeAttempt: resumed,
            activeAttempts: upsertActiveAttemptInList(state.activeAttempts, resumed),
          }));
        }
        return;
      }

      // Pause currently in_progress attempt before switching
      if (
        currentActive &&
        currentActive.status === 'in_progress' &&
        typeof runner.pauseAttempt === 'function'
      ) {
        const paused = await runner.pauseAttempt(currentActive.id);
        set((state) => ({
          activeAttempts: upsertActiveAttemptInList(state.activeAttempts, paused),
        }));
      }

      let target: AttemptDto | null =
        get().activeAttempts.find((a) => a.id === attemptId) ?? null;
      if (typeof runner.getAttempt === 'function') {
        const fresh = await runner.getAttempt(attemptId);
        if (fresh) target = fresh;
      }

      if (!target) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      if (target.status === 'paused' && typeof runner.resumeAttempt === 'function') {
        target = await runner.resumeAttempt(attemptId);
      }

      set((state) => ({
        activeAttempt: target,
        activeAttempts: target
          ? upsertActiveAttemptInList(state.activeAttempts, target)
          : state.activeAttempts,
        currentQuestionIndex: 0,
      }));
    },

    submitAnswer: async (questionId: string, answer: SubmittedAnswer, deltaSeconds = 30) => {
      const active = get().activeAttempt;
      if (!active) throw new Error('No active attempt to submit answer to.');

      const runner = resolveAttemptApp();
      const updated: AttemptDto = await runner.submitAnswer(
        active.id,
        questionId,
        answer,
        deltaSeconds
      );

      set((state) => ({
        activeAttempt: updated,
        activeAttempts: upsertActiveAttemptInList(state.activeAttempts, updated),
      }));
    },

    togglePause: async () => {
      const active = get().activeAttempt;
      if (!active) return;
      const runner = resolveAttemptApp();

      if (active.status === 'in_progress') {
        const paused = await runner.pauseAttempt(active.id);
        set((state) => ({
          activeAttempt: paused,
          activeAttempts: upsertActiveAttemptInList(state.activeAttempts, paused),
        }));
      } else if (active.status === 'paused') {
        const resumed = await runner.resumeAttempt(active.id);
        set((state) => ({
          activeAttempt: resumed,
          activeAttempts: upsertActiveAttemptInList(state.activeAttempts, resumed),
        }));
      }
    },

    toggleFlagReview: async () => {
      const active = get().activeAttempt;
      if (!active) return;
      const qIndex = get().currentQuestionIndex;
      const snapshot = active.snapshots[qIndex];
      const runner = resolveAttemptApp() as any;

      if (snapshot && typeof runner.flagQuestionForReview === 'function') {
        const updated = await runner.flagQuestionForReview(active.id, snapshot.questionId);
        set((state) => ({
          activeAttempt: updated,
          activeAttempts: upsertActiveAttemptInList(state.activeAttempts, updated),
        }));
      }
    },

    nextQuestion: () => {
      const { activeAttempt, currentQuestionIndex } = get();
      if (!activeAttempt) return;
      const max = activeAttempt.snapshots.length - 1;
      if (currentQuestionIndex < max) {
        set({ currentQuestionIndex: currentQuestionIndex + 1 });
      }
    },

    previousQuestion: () => {
      const { currentQuestionIndex } = get();
      if (currentQuestionIndex > 0) {
        set({ currentQuestionIndex: currentQuestionIndex - 1 });
      }
    },

    goToQuestion: (index: number) => {
      const { activeAttempt } = get();
      if (!activeAttempt) return;
      if (index >= 0 && index < activeAttempt.snapshots.length) {
        set({ currentQuestionIndex: index });
      }
    },

    finishAttempt: async (elapsedSeconds?: number) => {
      const active = get().activeAttempt;
      if (!active) return;
      const runner = resolveAttemptApp();
      const seconds = elapsedSeconds ?? active.elapsedSeconds ?? 60;

      let finished: AttemptDto | null =
        (await runner.finishAttempt(active.id, seconds)) ?? null;
      if (!finished && typeof runner.getAttempt === 'function') {
        finished = (await runner.getAttempt(active.id)) ?? null;
      }

      const updatedWeakPoints = await deps.analyticsApp.listWeakPoints();
      const updatedSummary =
        typeof deps.analyticsApp?.getDashboardSummary === 'function'
          ? await deps.analyticsApp.getDashboardSummary()
          : get().dashboardSummary;

      set((state) => ({
        activeAttempt: null,
        activeAttempts: state.activeAttempts.filter((a) => a.id !== active.id),
        lastFinishedAttempt: finished,
        weakPoints: updatedWeakPoints,
        dashboardSummary: updatedSummary,
      }));
    },

    clearLastFinishedAttempt: () => {
      set({ lastFinishedAttempt: null });
    },

    startAndFinishQuickAttempt: async (attemptId, simulationId, answers) => {
      const runner = resolveAttemptApp();

      const attempt: AttemptDto = await runner.startAttempt(simulationId, attemptId);
      set({ activeAttempt: attempt });

      for (const item of answers) {
        try {
          await runner.submitAnswer({
            attemptId,
            questionId: item.questionId,
            answer: item.answer,
            deltaTimeSeconds: 30,
          });
        } catch {
          await runner.submitAnswer(attemptId, item.questionId, item.answer, 30);
        }
      }

      const totalElapsed = answers.length * 30;
      try {
        await runner.finishAttempt({
          attemptId,
          elapsedSeconds: totalElapsed,
        });
      } catch {
        await runner.finishAttempt(attemptId, totalElapsed);
      }

      const updatedWeakPoints = await deps.analyticsApp.listWeakPoints();
      set((state) => ({
        activeAttempt: null,
        activeAttempts: state.activeAttempts.filter((a) => a.id !== attemptId),
        weakPoints: updatedWeakPoints,
      }));
    },

    // BC-03 Analytics Actions
    loadWeakPoints: async () => {
      const weakPoints = await deps.analyticsApp.listWeakPoints();
      set({ weakPoints });
    },

    loadDashboardSummary: async (periodDays?: number) => {
      const summary = await deps.analyticsApp.getDashboardSummary(periodDays);
      set({ dashboardSummary: summary });
    },
  }));
}
