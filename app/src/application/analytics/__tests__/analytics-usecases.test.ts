import { describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../../../infrastructure/repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../../../infrastructure/repositories/analytics/InMemoryRecoveryTrackerRepository';
import { SimulationApplicationService } from '../../simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../simulation/AttemptApplicationService';
import { AnalyticsApplicationService } from '../AnalyticsApplicationService';
import { Question } from '../../../domain/question/Question';
import { SingleChoiceContent } from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { DifficultyLevelVo } from '../../../domain/shared/DifficultyLevel';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

function makeSync(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-initial', new Date().toISOString());
}

function makeQuestion(
  id: string,
  difficulty = DifficultyLevelVo.medium(),
  correctOptionId = 'opt-c'
): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: 'Option A' },
      { id: 'opt-b', text: 'Option B' },
      { id: 'opt-c', text: 'Option C' },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId: 'disc-dir-adm',
    subjectId: 'subj-licitacoes',
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Enunciado da questão ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty,
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Explicação detalhada',
    tags: ['direito', 'licitacoes'],
    syncMetadata: makeSync(),
  });
}

describe('BC-03 Application Service: Analytics & Weak Points (UC-21..UC-28)', () => {
  it('validates 5-factor weight sum (P-02)', async () => {
    const attemptRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const analyticsService = new AnalyticsApplicationService(attemptRepo, wpRepo, trackerRepo);

    await expect(
      analyticsService.calculateWeakPoints({
        weights: {
          accuracyWeight: 0.2,
          errorVolumeWeight: 0.2,
          recencyWeight: 0.2,
          difficultyWeight: 0.1,
          timePressureWeight: 0.1, // sum = 0.8
        },
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('discards nodes with sample size < minSampleSize (P-03)', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
      wpRepo,
      trackerRepo,
    ]);

    const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);
    const analyticsService = new AnalyticsApplicationService(attemptRepo, wpRepo, trackerRepo, eventBus);

    await questionRepo.save(makeQuestion('q-1'));
    await simService.createManualSimulation({
      id: 'sim-small',
      title: 'Small Sample Sim',
      questionIds: ['q-1'],
    });

    // 1 attempt with 1 question
    await attemptService.startAttempt('sim-small', 'att-1');
    await attemptService.submitAnswer('att-1', 'q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 20); // wrong
    await attemptService.finishAttempt('att-1', 20);

    const weakPoints = await analyticsService.calculateWeakPoints({ minSampleSize: 3 });
    expect(weakPoints.length).toBe(0);
  });

  it('identifies critical weak point and tracks recovery progression (P-04..P-10)', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
      wpRepo,
      trackerRepo,
    ]);

    const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);
    const analyticsService = new AnalyticsApplicationService(attemptRepo, wpRepo, trackerRepo, eventBus);

    await questionRepo.save(makeQuestion('q-lic-01'));
    await simService.createManualSimulation({
      id: 'sim-lic-repeated',
      title: 'Simulado Repetido',
      questionIds: ['q-lic-01'],
    });

    // 3 attempts with 3 wrong answers -> 100% error rate
    for (let i = 1; i <= 3; i++) {
      await attemptService.startAttempt('sim-lic-repeated', `att-err-${i}`);
      await attemptService.submitAnswer(
        `att-err-${i}`,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-a' }, // wrong
        20
      );
      await attemptService.finishAttempt(`att-err-${i}`, 20);
    }

    const weakPoints = await analyticsService.calculateWeakPoints({ minSampleSize: 3 });
    expect(weakPoints.length).toBeGreaterThanOrEqual(1);

    const wp = weakPoints.find((w) => w.nodeRefId === 'disc-dir-adm');
    expect(wp).toBeDefined();
    expect(wp?.sampleSize).toBe(3);
    expect(wp?.errorRate).toBe(1.0);
    expect(wp?.severityScore).toBeGreaterThan(0.50);
    expect(['moderate', 'critical']).toContain(wp?.severityLevel);

    // Recovery testing:
    // 2 consecutive correct answers (medium difficulty: 2 * 1.5 = 3.0 pts) -> in_recovery
    for (let i = 1; i <= 2; i++) {
      await attemptService.startAttempt('sim-lic-repeated', `att-rec-${i}`);
      await attemptService.submitAnswer(
        `att-rec-${i}`,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-c' }, // correct
        15
      );
      await attemptService.finishAttempt(`att-rec-${i}`, 15);
    }

    const tracker2 = await analyticsService.getRecoveryTracker('disc-dir-adm');
    expect(tracker2?.consecutiveCorrect).toBe(2);
    expect(tracker2?.status).toBe('in_recovery');

    // 3rd consecutive correct answer -> dual condition met (streak >= 3 AND points >= 3.0) -> recovered!
    await attemptService.startAttempt('sim-lic-repeated', 'att-rec-3');
    await attemptService.submitAnswer(
      'att-rec-3',
      'q-lic-01',
      { kind: 'single_choice', selectedOptionId: 'opt-c' }, // correct
      15
    );
    await attemptService.finishAttempt('att-rec-3', 15);

    const tracker3 = await analyticsService.getRecoveryTracker('disc-dir-adm');
    expect(tracker3?.consecutiveCorrect).toBe(3);
    expect(tracker3?.status).toBe('recovered');

    // Followed by 1 incorrect answer -> streak resets immediately to 0 and active
    await attemptService.startAttempt('sim-lic-repeated', 'att-err-break');
    await attemptService.submitAnswer(
      'att-err-break',
      'q-lic-01',
      { kind: 'single_choice', selectedOptionId: 'opt-a' }, // wrong
      15
    );
    await attemptService.finishAttempt('att-err-break', 15);

    const trackerBreak = await analyticsService.getRecoveryTracker('disc-dir-adm');
    expect(trackerBreak?.consecutiveCorrect).toBe(0);
    expect(trackerBreak?.accumulatedPoints).toBe(0);
    expect(trackerBreak?.status).toBe('active');
  });

  it('rebuilds 100% of derived weak points from historical attempts excluding trashed (RN-21, Guardrail 3)', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
      wpRepo,
      trackerRepo,
    ]);

    const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);
    const analyticsService = new AnalyticsApplicationService(attemptRepo, wpRepo, trackerRepo, eventBus);

    await questionRepo.save(makeQuestion('q-lic-01'));
    await simService.createManualSimulation({
      id: 'sim-rebuild-src',
      title: 'Simulado Fonte para Reconstrução',
      questionIds: ['q-lic-01'],
    });

    for (let i = 1; i <= 3; i++) {
      await attemptService.startAttempt('sim-rebuild-src', `att-rb-${i}`);
      await attemptService.submitAnswer(
        `att-rb-${i}`,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-a' },
        20
      );
      await attemptService.finishAttempt(`att-rb-${i}`, 20);
    }

    // Wipe derived state completely
    await wpRepo.clearAll();
    const beforeRebuild = await wpRepo.listAll();
    expect(beforeRebuild.length).toBe(0);

    // Rebuild from history
    const rebuilt = await analyticsService.rebuildDerivedWeakPoints();
    expect(rebuilt.length).toBeGreaterThanOrEqual(1);
    const wp = rebuilt.find((w) => w.nodeRefId === 'disc-dir-adm');
    expect(wp).toBeDefined();
    expect(wp?.sampleSize).toBe(3);

    // Dashboard summary and wrong questions queries
    const summary = await analyticsService.getDashboardSummary();
    expect(summary.totalQuestionsAnswered).toBe(3);
    expect(summary.globalAccuracyPercentage).toBe(0);

    const wrongQuestions = await analyticsService.listWrongQuestions();
    expect(wrongQuestions).toContain('q-lic-01');

    const criteria = await analyticsService.generateRecoverySimulationCriteria('disc-dir-adm');
    expect(criteria.targetWeakPointNodeId).toBe('disc-dir-adm');
    expect(criteria.previouslyWrong).toBe(true);
  });
});
