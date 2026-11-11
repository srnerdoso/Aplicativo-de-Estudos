import { createStore } from 'zustand/vanilla';
import {
  AnalyticsApplicationService,
  DashboardSummaryDto,
} from '../../application/analytics/AnalyticsApplicationService';
import {
  KnowledgeApplicationService,
  DisciplineDto,
  KnowledgeTreeDagDto,
} from '../../application/knowledge/KnowledgeApplicationService';
import {
  QuestionApplicationService,
  QuestionDto,
} from '../../application/question/QuestionApplicationService';
import {
  SimulationApplicationService,
  SimulationDto,
} from '../../application/simulation/SimulationApplicationService';
import {
  AttemptApplicationService,
  AttemptDto,
} from '../../application/simulation/AttemptApplicationService';
import { WeakPointRecord } from '../../domain/analytics/WeakPointModels';
import { SubmittedAnswer } from '../../domain/simulation/QuestionResponse';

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
  selectedDisciplineId: string | null;
  knowledgeTree: KnowledgeTreeDagDto | null;
  loadDisciplines: () => Promise<void>;
  createDiscipline: (id: string, name: string, description?: string) => Promise<void>;
  selectDiscipline: (id: string | null) => void;

  // Questions Slice (BC-01)
  questions: QuestionDto[];
  loadQuestions: (disciplineId?: string) => Promise<void>;

  // Simulation & Attempt Slice (BC-02)
  simulations: SimulationDto[];
  activeAttempt: AttemptDto | null;
  currentQuestionIndex: number;
  startAttempt: (simulationId: string, attemptId?: string) => Promise<void>;
  submitAnswer: (questionId: string, answer: SubmittedAnswer, deltaSeconds?: number) => Promise<void>;
  togglePause: () => Promise<void>;
  toggleFlagReview: () => Promise<void>;
  nextQuestion: () => void;
  previousQuestion: () => void;
  goToQuestion: (index: number) => void;
  finishAttempt: (elapsedSeconds?: number) => Promise<void>;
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

export function createCoreStudyStore(deps: CoreStudyStoreDependencies) {
  // Helper resolving attempt runner from either attemptApp or simulationApp
  const resolveAttemptApp = () => {
    if (deps.attemptApp) return deps.attemptApp;
    if (typeof deps.simulationApp.startAttempt === 'function') {
      return deps.simulationApp;
    }
    throw new Error('Attempt operations not provided in simulationApp or attemptApp dependencies.');
  };

  return createStore<CoreStudyState>((set, get) => ({
    disciplines: [],
    selectedDisciplineId: null,
    knowledgeTree: null,
    questions: [],
    simulations: [],
    activeAttempt: null,
    currentQuestionIndex: 0,
    weakPoints: [],
    dashboardSummary: null,

    // BC-01 Knowledge Actions
    loadDisciplines: async () => {
      const list = await deps.knowledgeApp.listDisciplines();
      set({ disciplines: list });
    },

    createDiscipline: async (id: string, name: string, description = '') => {
      const created = await deps.knowledgeApp.createDiscipline({ id, name, description });
      set((state) => ({ disciplines: [...state.disciplines, created] }));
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

    // BC-02 Simulation & Attempt Actions
    startAttempt: async (simulationId: string, attemptId?: string) => {
      const runner = resolveAttemptApp();
      let attempt: AttemptDto;

      try {
        if (typeof runner.startAttempt === 'function') {
          // Attempt both calling conventions: positional and object
          if (attemptId) {
            try {
              attempt = await runner.startAttempt({ simulationId, attemptId });
            } catch {
              attempt = await runner.startAttempt(simulationId, attemptId);
            }
          } else {
            try {
              attempt = await runner.startAttempt(simulationId);
            } catch {
              attempt = await runner.startAttempt({ simulationId });
            }
          }
        } else {
          throw new Error('runner does not provide startAttempt');
        }
      } catch (err) {
        throw err;
      }

      set({ activeAttempt: attempt, currentQuestionIndex: 0 });
    },

    submitAnswer: async (questionId: string, answer: SubmittedAnswer, deltaSeconds = 30) => {
      const active = get().activeAttempt;
      if (!active) throw new Error('No active attempt to submit answer to.');

      const runner = resolveAttemptApp();
      let updated: AttemptDto;
      try {
        updated = await runner.submitAnswer({
          attemptId: active.id,
          questionId,
          answer,
          deltaTimeSeconds: deltaSeconds,
        });
      } catch {
        updated = await runner.submitAnswer(active.id, questionId, answer, deltaSeconds);
      }

      set({ activeAttempt: updated });
    },

    togglePause: async () => {
      const active = get().activeAttempt;
      if (!active) return;
      const runner = resolveAttemptApp();

      if (active.status === 'in_progress') {
        const paused = await runner.pauseAttempt(active.id);
        set({ activeAttempt: paused });
      } else if (active.status === 'paused') {
        const resumed = await runner.resumeAttempt(active.id);
        set({ activeAttempt: resumed });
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
        set({ activeAttempt: updated });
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

      try {
        await runner.finishAttempt({ attemptId: active.id, elapsedSeconds: seconds });
      } catch {
        await runner.finishAttempt(active.id, seconds);
      }

      const updatedWeakPoints = await deps.analyticsApp.listWeakPoints();
      set({ activeAttempt: null, weakPoints: updatedWeakPoints });
    },

    startAndFinishQuickAttempt: async (attemptId, simulationId, answers) => {
      const runner = resolveAttemptApp();

      let attempt: AttemptDto;
      try {
        attempt = await runner.startAttempt({ attemptId, simulationId });
      } catch {
        attempt = await runner.startAttempt(simulationId, attemptId);
      }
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
      set({ activeAttempt: null, weakPoints: updatedWeakPoints });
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
