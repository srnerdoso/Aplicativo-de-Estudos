import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatRemainingClock } from '../../../shell/ActiveAttemptBanner';
import { attachSimulationKeyboardListener, resolveSimulationKeyAction } from '../SimulationKeyboardController';
import { createCoreStudyStore } from '../../../stores/createCoreStudyStore';
import { InMemoryUnitOfWork } from '../../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../../infrastructure/events/InProcessEventBus';
import { HybridLogicalClock } from '../../../../domain/shared/HybridLogicalClock';
import { InMemoryKnowledgeRepository } from '../../../../infrastructure/repositories/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../../../../infrastructure/repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../../../../infrastructure/repositories/analytics/InMemoryRecoveryTrackerRepository';
import { KnowledgeApplicationService } from '../../../../application/knowledge/KnowledgeApplicationService';
import { QuestionApplicationService } from '../../../../application/question/QuestionApplicationService';
import { SimulationApplicationService } from '../../../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../../../application/simulation/AttemptApplicationService';
import { AnalyticsApplicationService } from '../../../../application/analytics/AnalyticsApplicationService';
import type { QuestionSnapshot } from '../../../../domain/question/QuestionSnapshot';

describe('Presentation Reactivity & Timer (R2)', () => {
  let uow: InMemoryUnitOfWork;
  let eventBus: InProcessEventBus;
  let clock: HybridLogicalClock;
  let attemptRepo: InMemoryAttemptRepository;
  let simulationRepo: InMemorySimulationRepository;
  let questionRepo: InMemoryQuestionRepository;
  let questionApp: QuestionApplicationService;
  let attemptApp: AttemptApplicationService;
  let simApp: SimulationApplicationService;
  let coreStore: ReturnType<typeof createCoreStudyStore>;

  beforeEach(() => {
    vi.useFakeTimers();
    eventBus = new InProcessEventBus();
    clock = new HybridLogicalClock('test-node');

    const knowledgeRepo = new InMemoryKnowledgeRepository();
    questionRepo = new InMemoryQuestionRepository();
    simulationRepo = new InMemorySimulationRepository();
    attemptRepo = new InMemoryAttemptRepository();
    const weakPointRepo = new InMemoryDerivedWeakPointRepository();
    const recoveryRepo = new InMemoryRecoveryTrackerRepository();

    uow = new InMemoryUnitOfWork(eventBus, [
      knowledgeRepo,
      questionRepo,
      simulationRepo,
      attemptRepo,
      weakPointRepo,
      recoveryRepo,
    ]);

    const knowledgeApp = new KnowledgeApplicationService(uow, knowledgeRepo, clock);
    questionApp = new QuestionApplicationService(questionRepo, uow);
    simApp = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    attemptApp = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);
    const analyticsApp = new AnalyticsApplicationService(attemptRepo, weakPointRepo, recoveryRepo, eventBus);

    coreStore = createCoreStudyStore({
      knowledgeApp,
      questionApp,
      simulationApp: simApp,
      attemptApp,
      analyticsApp,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('1. goToQuestion Store Navigation Action', () => {
    it('allows navigating directly to valid question indices within bounds', () => {
      const fakeSnapshots: QuestionSnapshot[] = [
        {
          questionId: 'q-1',
          statement: 'Q1',
          questionType: 'single_choice',
          difficulty: 'EASY',
          options: [{ id: 'opt-a', text: 'Option A' }],
          correctOptionId: 'opt-a',
          explanation: '',
          version: 1,
        } as unknown as QuestionSnapshot,
        {
          questionId: 'q-2',
          statement: 'Q2',
          questionType: 'single_choice',
          difficulty: 'MEDIUM',
          options: [{ id: 'opt-b', text: 'Option B' }],
          correctOptionId: 'opt-b',
          explanation: '',
          version: 1,
        } as unknown as QuestionSnapshot,
        {
          questionId: 'q-3',
          statement: 'Q3',
          questionType: 'single_choice',
          difficulty: 'HARD',
          options: [{ id: 'opt-c', text: 'Option C' }],
          correctOptionId: 'opt-c',
          explanation: '',
          version: 1,
        } as unknown as QuestionSnapshot,
      ];

      coreStore.setState({
        activeAttempt: {
          id: 'att-1',
          simulationId: 'sim-1',
          status: 'in_progress',
          startedAt: new Date().toISOString(),
          finishedAt: null,
          elapsedSeconds: 0,
          scorePercentage: 0,
          correctCount: 0,
          totalQuestions: 3,
          snapshots: fakeSnapshots,
          responses: new Map(),
          revisions: [],
          lifecycleStatus: 'active',
        } as unknown as any,
        currentQuestionIndex: 0,
      });

      // Navigate to question 2 (index 1)
      coreStore.getState().goToQuestion(1);
      expect(coreStore.getState().currentQuestionIndex).toBe(1);

      // Navigate to question 3 (index 2)
      coreStore.getState().goToQuestion(2);
      expect(coreStore.getState().currentQuestionIndex).toBe(2);

      // Attempt navigation out of bounds (negative) - stays at index 2
      coreStore.getState().goToQuestion(-1);
      expect(coreStore.getState().currentQuestionIndex).toBe(2);

      // Attempt navigation out of bounds (>= length) - stays at index 2
      coreStore.getState().goToQuestion(3);
      expect(coreStore.getState().currentQuestionIndex).toBe(2);

      // Navigate back to index 0
      coreStore.getState().goToQuestion(0);
      expect(coreStore.getState().currentQuestionIndex).toBe(0);
    });

    it('does nothing when no active attempt is present', () => {
      coreStore.setState({ activeAttempt: null, currentQuestionIndex: 0 });
      coreStore.getState().goToQuestion(2);
      expect(coreStore.getState().currentQuestionIndex).toBe(0);
    });
  });

  describe('2. flagQuestionForReview Application & Store Methods', () => {
    it('toggles flaggedForReview state on the target question and updates store', async () => {
      await questionApp.createQuestion({
        id: 'q-flag-1',
        difficulty: 'easy',
        kind: 'single_choice',
        statement: 'Flag test',
        options: [{ id: 'opt-1', text: 'A' }, { id: 'opt-2', text: 'B' }],
        correctOptionId: 'opt-1',
        classifications: [{ disciplineId: 'disc-flag' }],
        isDraft: false,
      });

      const simDto = await simApp.createManualSimulation({
        id: 'sim-flag',
        title: 'Simulation Flag',
        questionIds: ['q-flag-1'],
        timeLimitSeconds: 1800,
      });

      // Start attempt
      await coreStore.getState().startAttempt(simDto.id, 'att-flag-1');
      const active = coreStore.getState().activeAttempt;
      expect(active).toBeDefined();

      if (active) {
        // Toggle flag via store
        await coreStore.getState().toggleFlagReview();
        const updated1 = coreStore.getState().activeAttempt;
        const resp1 = updated1?.responses instanceof Map
          ? updated1.responses.get('q-flag-1')
          : (updated1?.responses as any)?.['q-flag-1'];
        expect(resp1?.flaggedForReview).toBe(true);

        // Toggle flag again (should unflag)
        await coreStore.getState().toggleFlagReview();
        const updated2 = coreStore.getState().activeAttempt;
        const resp2 = updated2?.responses instanceof Map
          ? updated2.responses.get('q-flag-1')
          : (updated2?.responses as any)?.['q-flag-1'];
        expect(resp2?.flaggedForReview).toBe(false);
      }
    });
  });

  describe('3. Clock Formatting & Timer Countdown Logic', () => {
    it('formats remaining seconds to HH:MM:SS format and clamps negative values', () => {
      expect(formatRemainingClock(3600)).toBe('01:00:00');
      expect(formatRemainingClock(3599)).toBe('00:59:59');
      expect(formatRemainingClock(65)).toBe('00:01:05');
      expect(formatRemainingClock(0)).toBe('00:00:00');
      expect(formatRemainingClock(-10)).toBe('00:00:00');
    });

    it('simulates 1000ms countdown intervals when active and halts when paused', () => {
      let remaining = 60;
      let status: 'in_progress' | 'paused' = 'in_progress';

      const intervalId = setInterval(() => {
        if (status === 'in_progress') {
          remaining = Math.max(0, remaining - 1);
        }
      }, 1000);

      expect(formatRemainingClock(remaining)).toBe('00:01:00');

      vi.advanceTimersByTime(1000);
      expect(formatRemainingClock(remaining)).toBe('00:00:59');

      vi.advanceTimersByTime(4000);
      expect(formatRemainingClock(remaining)).toBe('00:00:55');

      // Pause attempt
      status = 'paused';
      vi.advanceTimersByTime(5000);
      // Stays frozen at 55 seconds
      expect(formatRemainingClock(remaining)).toBe('00:00:55');

      // Resume attempt
      status = 'in_progress';
      vi.advanceTimersByTime(2000);
      expect(formatRemainingClock(remaining)).toBe('00:00:53');

      clearInterval(intervalId);
    });
  });

  describe('4. Keyboard Listener Pause / Resume Action Resolution', () => {
    it('resolves toggle_pause action via P or p shortcut regardless of uppercase/lowercase', () => {
      expect(resolveSimulationKeyAction('p', 4)).toEqual({ kind: 'toggle_pause' });
      expect(resolveSimulationKeyAction('P', 4)).toEqual({ kind: 'toggle_pause' });
    });

    it('attaches listener that invokes toggle_pause even when simulation is paused', () => {
      const listeners: Record<string, (e: any) => void> = {};
      const mockTarget = {
        addEventListener: vi.fn((event, handler) => {
          listeners[event] = handler;
        }),
        removeEventListener: vi.fn((event) => {
          delete listeners[event];
        }),
      };

      const actionsDispatched: any[] = [];
      const unbind = attachSimulationKeyboardListener({
        target: mockTarget as any,
        getOptionCount: () => 0, // when paused, option count is 0
        onAction: (action) => actionsDispatched.push(action),
      });

      // Press 'p' while paused
      listeners['keydown']({
        key: 'p',
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        target: { tagName: 'BODY' },
        preventDefault: vi.fn(),
      });

      expect(actionsDispatched).toEqual([{ kind: 'toggle_pause' }]);

      unbind();
      expect(mockTarget.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    });
  });
});
