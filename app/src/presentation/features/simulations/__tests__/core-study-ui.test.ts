import { describe, it, expect, vi } from 'vitest';
import {
  resolveSimulationKeyAction,
  isEditableElement,
  attachSimulationKeyboardListener,
} from '../SimulationKeyboardController';
import {
  AccessibleAnalyticsPresenter,
  SEVERITY_LABELS,
  RECOVERY_LABELS,
} from '../../analytics/AccessibleAnalyticsPresenter';
import { WeakPointRecord } from '../../../../domain/analytics/WeakPointModels';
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

describe('Plan 11: Core Study Flows UI & Presenters (BC-01, BC-02, BC-03)', () => {
  describe('1. SimulationKeyboardController', () => {
    it('resolves number keys 1..5 to zero-based indices within option count', () => {
      expect(resolveSimulationKeyAction('1', 4)).toEqual({
        kind: 'select_option_index',
        optionIndex: 0,
      });
      expect(resolveSimulationKeyAction('4', 4)).toEqual({
        kind: 'select_option_index',
        optionIndex: 3,
      });
      // Out of bounds (key 5 when option count is 4)
      expect(resolveSimulationKeyAction('5', 4)).toEqual({ kind: 'none' });
    });

    it('resolves letter keys A..E (case-insensitive) to zero-based indices', () => {
      expect(resolveSimulationKeyAction('a', 5)).toEqual({
        kind: 'select_option_index',
        optionIndex: 0,
      });
      expect(resolveSimulationKeyAction('C', 5)).toEqual({
        kind: 'select_option_index',
        optionIndex: 2,
      });
      expect(resolveSimulationKeyAction('E', 5)).toEqual({
        kind: 'select_option_index',
        optionIndex: 4,
      });
      // Letter outside option count
      expect(resolveSimulationKeyAction('e', 3)).toEqual({ kind: 'none' });
    });

    it('resolves navigation, pause, and flag shortcuts', () => {
      expect(resolveSimulationKeyAction('ArrowRight', 4)).toEqual({ kind: 'next_question' });
      expect(resolveSimulationKeyAction('ArrowLeft', 4)).toEqual({ kind: 'previous_question' });
      expect(resolveSimulationKeyAction('p', 4)).toEqual({ kind: 'toggle_pause' });
      expect(resolveSimulationKeyAction('P', 4)).toEqual({ kind: 'toggle_pause' });
      expect(resolveSimulationKeyAction('m', 4)).toEqual({ kind: 'toggle_flag_review' });
      expect(resolveSimulationKeyAction('M', 4)).toEqual({ kind: 'toggle_flag_review' });
    });

    it('strictly suppresses shortcuts when modifier keys (Ctrl, Meta, Alt) are active', () => {
      expect(resolveSimulationKeyAction('1', 4, { ctrlKey: true })).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('a', 4, { metaKey: true })).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('ArrowRight', 4, { altKey: true })).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('p', 4, { ctrlKey: true, altKey: true })).toEqual({ kind: 'none' });
    });

    it('returns kind: none for unhandled keys', () => {
      expect(resolveSimulationKeyAction('x', 4)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('Enter', 4)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('Escape', 4)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('Tab', 4)).toEqual({ kind: 'none' });
    });

    it('identifies interactive and editable elements accurately', () => {
      expect(isEditableElement({ tagName: 'INPUT' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'textarea' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'SELECT' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'DIV', isContentEditable: true } as any)).toBe(true);
      expect(
        isEditableElement({
          tagName: 'DIV',
          getAttribute: (attr: string) => (attr === 'role' ? 'textbox' : null),
        } as any)
      ).toBe(true);
      expect(
        isEditableElement({
          tagName: 'SPAN',
          getAttribute: (attr: string) => (attr === 'role' ? 'searchbox' : null),
        } as any)
      ).toBe(true);

      expect(isEditableElement({ tagName: 'BUTTON' } as any)).toBe(false);
      expect(isEditableElement({ tagName: 'DIV', isContentEditable: false } as any)).toBe(false);
      expect(isEditableElement(null)).toBe(false);
    });

    it('attaches listener, invokes callbacks on active shortcuts, and cleans up on unbind', () => {
      const listeners: Record<string, (e: any) => void> = {};
      const mockTarget = {
        addEventListener: vi.fn((event, handler) => {
          listeners[event] = handler;
        }),
        removeEventListener: vi.fn((event) => {
          delete listeners[event];
        }),
      };

      const onAction = vi.fn();
      const unbind = attachSimulationKeyboardListener({
        target: mockTarget as any,
        getOptionCount: () => 4,
        onAction,
      });

      expect(mockTarget.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));

      // Key press outside editable target
      listeners['keydown']({
        key: '2',
        target: { tagName: 'DIV' },
        preventDefault: vi.fn(),
      });
      expect(onAction).toHaveBeenCalledWith({ kind: 'select_option_index', optionIndex: 1 });

      // Key press inside input element (should be ignored)
      onAction.mockClear();
      listeners['keydown']({
        key: '2',
        target: { tagName: 'INPUT' },
        preventDefault: vi.fn(),
      });
      expect(onAction).not.toHaveBeenCalled();

      // Cleanup
      unbind();
      expect(mockTarget.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
    });
  });

  describe('2. AccessibleAnalyticsPresenter (5-Factor Diagnostic & WCAG AAA Table)', () => {
    const mockRecord: WeakPointRecord = {
      id: 'wp-dir-const',
      nodeRef: {
        toKey: () => 'Direito Constitucional',
      } as any,
      nodeRefId: 'node-dir-const',
      severityScore: 0.78,
      severityLevel: 'critical',
      recoveryStatus: 'active',
      consecutiveCorrect: 0,
      weightedRecoveryPoints: 0,
      accumulatedPoints: 0,
      factorsBreakdown: {
        accuracyFactor: 0.85,
        errorVolumeFactor: 0.75,
        recencyFactor: 0.6,
        difficultyPenaltyFactor: 0.5,
        timePressureFactor: 0.4,
      },
      sampleSize: 12,
      errorRate: 0.67,
      lastEvaluatedAt: '2026-11-09T18:00:00Z',
    };

    it('transforms domain records into accessible table rows with dominant factor analysis', () => {
      const rows = AccessibleAnalyticsPresenter.toAccessibleTableRows([mockRecord]);
      expect(rows).toHaveLength(1);

      const row = rows[0];
      expect(row.nodeKey).toBe('Direito Constitucional');
      expect(row.severityScoreFormatted).toBe('78%');
      expect(row.severityLabel).toBe(SEVERITY_LABELS.critical);
      expect(row.recoveryLabel).toBe(RECOVERY_LABELS.active);
      expect(row.dominantFactorKey).toBe('accuracyFactor');
      expect(row.dominantFactorLabel).toBe('Taxa de Erro (Acurácia)');
      expect(row.dominantFactorValue).toBe(0.85);
      expect(row.sampleSize).toBe(12);
      expect(row.errorRateFormatted).toBe('67%');

      expect(row.ariaRowLabel).toContain('Tópico Direito Constitucional: severidade Ponto Fraco Crítico (78%)');
      expect(row.ariaRowLabel).toContain('Taxa de Erro (Acurácia) (85%)');
      expect(row.ariaRowLabel).toContain('12 questões avaliadas');
    });

    it('transforms record into chart diagnostic model with 5 factors and default weights', () => {
      const model = AccessibleAnalyticsPresenter.toChartDiagnosticModel(mockRecord);
      expect(model.nodeKey).toBe('Direito Constitucional');
      expect(model.severityScore).toBe(0.78);
      expect(model.severityLevel).toBe('critical');
      expect(model.factors).toHaveLength(5);

      const factorKeys = model.factors.map((f) => f.key);
      expect(factorKeys).toEqual([
        'accuracyFactor',
        'errorVolumeFactor',
        'recencyFactor',
        'difficultyPenaltyFactor',
        'timePressureFactor',
      ]);

      const accuracy = model.factors.find((f) => f.key === 'accuracyFactor')!;
      expect(accuracy.value).toBe(0.85);
      expect(accuracy.valueFormatted).toBe('85%');
      expect(accuracy.weightDefault).toBe(0.35);
    });

    it('provides valid WCAG table metadata with role, caption, and column definitions', () => {
      const meta = AccessibleAnalyticsPresenter.getTableMetadata();
      expect(meta.role).toBe('table');
      expect(meta.columns.length).toBeGreaterThanOrEqual(6);
      expect(meta.columns.some((c) => c.key === 'dominantFactorLabel')).toBe(true);
    });
  });

  describe('3. CoreStudyStore Integration Flow (BC-01 -> BC-02 -> BC-03)', () => {
    it('coordinates full study cycle across Knowledge, Simulation, and Analytics', async () => {
      const clock = new HybridLogicalClock('test-core-dev');
      const eventBus = new InProcessEventBus();

      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const simRepo = new InMemorySimulationRepository();
      const attRepo = new InMemoryAttemptRepository();
      const wpRepo = new InMemoryDerivedWeakPointRepository();
      const recRepo = new InMemoryRecoveryTrackerRepository();

      const uow = new InMemoryUnitOfWork(eventBus, [
        kRepo,
        qRepo,
        simRepo,
        attRepo,
        wpRepo,
        recRepo,
      ]);

      const knowledgeApp = new KnowledgeApplicationService(uow, kRepo, clock);
      const questionApp = new QuestionApplicationService(qRepo, uow);
      const simulationApp = new SimulationApplicationService(simRepo, qRepo, uow);
      const attemptApp = new AttemptApplicationService(attRepo, simRepo, qRepo, uow);
      const analyticsApp = new AnalyticsApplicationService(attRepo, wpRepo, recRepo, eventBus);

      const store = createCoreStudyStore({
        knowledgeApp,
        questionApp,
        simulationApp,
        attemptApp,
        analyticsApp,
      });

      // 1. Create discipline in BC-01
      await store.getState().createDiscipline('disc-adm', 'Direito Administrativo');
      expect(store.getState().disciplines).toHaveLength(1);
      expect(store.getState().disciplines[0].name).toBe('Direito Administrativo');

      // 2. Create 3 questions classified under disc-adm
      for (let i = 1; i <= 3; i++) {
        await questionApp.createQuestion({
          id: `q-adm-${i}`,
          difficulty: 'hard',
          kind: 'true_false',
          statement: `Questão ${i}: A administração pública pode anular seus próprios atos quando eivados de vício.`,
          trueFalseValue: true,
          classifications: [{ disciplineId: 'disc-adm' }],
          isDraft: false,
        });
      }

      await store.getState().loadQuestions('disc-adm');
      expect(store.getState().questions).toHaveLength(3);

      // 3. Create simulation in BC-02
      analyticsApp.setMinSampleSize(3);
      await simulationApp.createManualSimulation({
        id: 'sim-adm',
        title: 'Simulado Express Direito Administrativo',
        questionIds: ['q-adm-1', 'q-adm-2', 'q-adm-3'],
      });

      // 4. Start attempt via store
      await store.getState().startAttempt('sim-adm', 'att-adm-01');
      expect(store.getState().activeAttempt).not.toBeNull();
      expect(store.getState().activeAttempt?.simulationId).toBe('sim-adm');

      // 5. Test pause/resume
      await store.getState().togglePause();
      expect(store.getState().activeAttempt?.status).toBe('paused');
      await store.getState().togglePause();
      expect(store.getState().activeAttempt?.status).toBe('in_progress');

      // 6. Navigate questions
      expect(store.getState().currentQuestionIndex).toBe(0);
      store.getState().nextQuestion();
      expect(store.getState().currentQuestionIndex).toBe(1);
      store.getState().previousQuestion();
      expect(store.getState().currentQuestionIndex).toBe(0);

      // 7. Submit answers (incorrect answers to trigger weak point detection)
      await store.getState().submitAnswer('q-adm-1', { kind: 'true_false', value: false }, 30);
      await store.getState().submitAnswer('q-adm-2', { kind: 'true_false', value: false }, 30);
      await store.getState().submitAnswer('q-adm-3', { kind: 'true_false', value: false }, 30);

      // 8. Finish attempt: triggers AttemptFinishedEvent -> reactive rebuild of derived_weak_points
      await store.getState().finishAttempt(90);
      expect(store.getState().activeAttempt).toBeNull();

      // 9. Verify reactive BC-03 analytics update
      const weakPoints = store.getState().weakPoints;
      expect(weakPoints.length).toBeGreaterThan(0);
      const wpAdm = weakPoints.find((wp) => wp.id.includes('disc-adm') || (wp as any).nodeRefId?.includes('disc-adm'));
      expect(wpAdm).toBeDefined();

      // 10. Verify presentable WCAG rows
      const tableRows = AccessibleAnalyticsPresenter.toAccessibleTableRows(weakPoints);
      expect(tableRows.length).toBeGreaterThan(0);
      expect(tableRows[0].severityLabel).toBe(SEVERITY_LABELS[wpAdm!.severityLevel]);
      expect(['Ponto Fraco Crítico', 'Ponto Fraco Alto', 'Ponto Fraco Moderado']).toContain(tableRows[0].severityLabel);
    });
  });
});
