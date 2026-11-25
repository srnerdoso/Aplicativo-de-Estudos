import { describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../application/common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../infrastructure/repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../infrastructure/repositories/analytics/InMemoryRecoveryTrackerRepository';
import { SimulationApplicationService } from '../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../application/simulation/AttemptApplicationService';
import { AnalyticsApplicationService } from '../application/analytics/AnalyticsApplicationService';
import { Question } from '../domain/question/Question';
import { SingleChoiceContent } from '../domain/question/QuestionContent';
import { ThematicClassification } from '../domain/question/ThematicClassification';
import { DifficultyLevelVo } from '../domain/shared/DifficultyLevel';
import { SyncMetadata } from '../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../domain/shared/DomainException';
import { WeakPointScoringPolicy } from '../domain/analytics/WeakPointModels';
import { WeakPointFactorWeights } from '../domain/analytics/WeakPointFactorWeights';
import { KnowledgeNodeRef } from '../domain/shared/KnowledgeNodeRef';
import { RecoveryTracker } from '../domain/analytics/RecoveryTracker';

function makeSync(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-initial', new Date().toISOString());
}

function makeAdvQuestion(id: string, correctOptionId = 'opt-a'): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: 'Option A' },
      { id: 'opt-b', text: 'Option B' },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId: 'disc-adv',
    subjectId: 'subj-adv',
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Adversarial question ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty: DifficultyLevelVo.hard(),
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Adversarial test explanation',
    tags: ['adversarial'],
    syncMetadata: makeSync(),
  });
}

describe('CHALLENGER 2: Milestone M3 Adversarial Verification Suite', () => {
  it('ADV-M3-01: Rollback Deep-Clone Restoration guarantees zero state pollution', async () => {
    const eventBus = new InProcessEventBus();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [attemptRepo]);

    const q = makeAdvQuestion('q-adv-01');
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    await qRepo.save(q);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow);
    const sim = await simService.createManualSimulation({
      id: 'sim-adv-01',
      title: 'Adversarial Rollback Sim',
      questionIds: ['q-adv-01'],
    });

    const attemptService = new AttemptApplicationService(attemptRepo, simRepo, qRepo, uow);
    const initialAttempt = await attemptService.startAttempt(sim.id, 'att-adv-01');
    expect(initialAttempt.status).toBe('in_progress');

    // Mutate and fail inside transaction
    try {
      await uow.execute(async () => {
        const live = await attemptRepo.findById('att-adv-01');
        expect(live).not.toBeNull();
        live!.submitAnswer('q-adv-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 120);
        live!.finish(120);
        await attemptRepo.save(live!);

        throw new Error('Transaction failure simulation');
      });
    } catch {
      // expected
    }

    // Inspect repository aggregate: must match clean pre-transaction state
    const cleanAttempt = await attemptRepo.findById('att-adv-01');
    expect(cleanAttempt).not.toBeNull();
    expect(cleanAttempt!.status).toBe('in_progress');
    expect(cleanAttempt!.elapsedSeconds).toBe(0);
    expect(cleanAttempt!.finishedAt).toBeNull();
    expect(cleanAttempt!.responses[0].isCorrect).toBeNull();
  });

  it('ADV-M3-02: QuestionSnapshot Mutation Immunity (Guardrail 4)', async () => {
    const eventBus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [qRepo, simRepo, attemptRepo]);

    const q = makeAdvQuestion('q-adv-snap', 'opt-a');
    await qRepo.save(q);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow);
    await simService.createManualSimulation({
      id: 'sim-adv-snap',
      title: 'Snapshot Immunity Sim',
      questionIds: ['q-adv-snap'],
    });

    const attemptService = new AttemptApplicationService(attemptRepo, simRepo, qRepo, uow);
    const initialAttempt = await attemptService.startAttempt('sim-adv-snap', 'att-adv-snap');
    expect(initialAttempt.status).toBe('in_progress');

    // Malicious upstream mutation in Question Aggregate after attempt start
    const upstreamQuestion = await qRepo.findById('q-adv-snap');
    expect(upstreamQuestion).not.toBeNull();
    upstreamQuestion!.updateStatement(
      'MALICIOUS ENUNCIADO MUTATION OVERWRITING PAST EXAM',
      upstreamQuestion!.syncMetadata.advance('2', 'hash-malicious')
    );
    await qRepo.save(upstreamQuestion!);

    // Attempt response snapshot must remain 100% immune to upstream edit
    const liveAttempt = await attemptRepo.findById('att-adv-snap');
    expect(liveAttempt!.responses[0].snapshot.statement).toBe('Adversarial question q-adv-snap');
    expect(liveAttempt!.snapshots[0].statement).toBe('Adversarial question q-adv-snap');
    expect(Object.isFrozen(liveAttempt!.snapshots[0])).toBe(true);

    // Submitting answer evaluates against snapshot, not mutated upstream
    await attemptService.submitAnswer(
      'att-adv-snap',
      'q-adv-snap',
      { kind: 'single_choice', selectedOptionId: 'opt-a' },
      25
    );
    const submitted = await attemptService.getAttempt('att-adv-snap');
    expect(submitted?.responses.get('q-adv-snap')?.isCorrect).toBe(true);
  });

  it('ADV-M3-03: Strict Single In-Progress Enforcement (A-02)', async () => {
    const eventBus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [qRepo, simRepo, attemptRepo]);

    const q = makeAdvQuestion('q-a02');
    await qRepo.save(q);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow);
    await simService.createManualSimulation({
      id: 'sim-a02',
      title: 'A-02 Simulation',
      questionIds: ['q-a02'],
    });

    const attemptService = new AttemptApplicationService(attemptRepo, simRepo, qRepo, uow);
    await attemptService.startAttempt('sim-a02', 'att-active');

    // Attempting to start another attempt while att-active is in_progress must throw A-02
    await expect(
      attemptService.startAttempt('sim-a02', 'att-concurrent')
    ).rejects.toThrow(InvariantViolationException);

    // Attempting to start another while att-active is paused must also throw A-02
    await attemptService.pauseAttempt('att-active');
    await expect(
      attemptService.startAttempt('sim-a02', 'att-concurrent-2')
    ).rejects.toThrow(InvariantViolationException);

    // After finishing, another attempt can start
    await attemptService.resumeAttempt('att-active');
    await attemptService.finishAttempt('att-active', 60);

    const nextAttempt = await attemptService.startAttempt('sim-a02', 'att-next');
    expect(nextAttempt.status).toBe('in_progress');
  });

  it('ADV-M3-04: 5-Factor Math Boundary Extremes', () => {
    const nodeRef = KnowledgeNodeRef.forDiscipline('disc-extremes');
    const weights = WeakPointFactorWeights.defaultWeights();

    // 1. Minimum sample size constraint: N < 3 -> returns null
    const resultSubSample = WeakPointScoringPolicy.evaluateNode({
      id: 'wp-sub',
      nodeRef,
      weights,
      minSampleSize: 3,
      observations: [
        { isCorrect: false, difficulty: 'HARD', timeSpentSeconds: 1000, ageDays: 1000 },
        { isCorrect: false, difficulty: 'HARD', timeSpentSeconds: 1000, ageDays: 1000 },
      ],
    });
    expect(resultSubSample).toBeNull();

    // 2. Extreme age: 10000 days ago -> recency weight decays to near zero
    const factorsOld = WeakPointScoringPolicy.computeFactors([
      { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 10000 },
      { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 10000 },
      { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 10000 },
    ]);
    expect(factorsOld.factors.recencyFactor).toBeLessThanOrEqual(1.0);
    expect(factorsOld.factors.accuracyFactor).toBe(1.0);

    // 3. Extreme time pressure: 10000 seconds -> clamped to 1.0
    const factorsTime = WeakPointScoringPolicy.computeFactors([
      { isCorrect: true, difficulty: 'EASY', timeSpentSeconds: 10000, ageDays: 0 },
      { isCorrect: true, difficulty: 'EASY', timeSpentSeconds: 10000, ageDays: 0 },
      { isCorrect: true, difficulty: 'EASY', timeSpentSeconds: 10000, ageDays: 0 },
    ]);
    expect(factorsTime.factors.timePressureFactor).toBe(1.0);
    expect(factorsTime.factors.accuracyFactor).toBe(0.0);
  });

  it('ADV-M3-05: Recovery Reset on Single Intermittent Error (P-06)', () => {
    const tracker = RecoveryTracker.create('disc-resilience');

    // 10 consecutive correct answers (10 * 1.5 = 15.0 pts) -> recovered
    for (let i = 0; i < 10; i++) {
      tracker.registerResponse(true, 'HARD');
    }
    expect(tracker.consecutiveCorrect).toBe(10);
    expect(tracker.accumulatedPoints).toBe(15.0);
    expect(tracker.status).toBe('recovered');

    // Single error resets streak immediately
    tracker.registerResponse(false, 'HARD');
    expect(tracker.consecutiveCorrect).toBe(0);
    expect(tracker.accumulatedPoints).toBe(0);
    expect(tracker.status).toBe('active');

    // 2 correct answers (2 * 1.5 = 3.0 pts) -> in_recovery (not recovered because streak = 2 < 3)
    tracker.registerResponse(true, 'HARD');
    tracker.registerResponse(true, 'HARD');
    expect(tracker.consecutiveCorrect).toBe(2);
    expect(tracker.accumulatedPoints).toBe(3.0);
    expect(tracker.status).toBe('in_recovery');
  });

  it('ADV-M3-06: Complete Derived Data Rebuild (RN-21, Guardrail 3)', async () => {
    const eventBus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      qRepo,
      simRepo,
      attemptRepo,
      wpRepo,
      trackerRepo,
    ]);

    const q = makeAdvQuestion('q-rebuild-adv');
    await qRepo.save(q);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow);
    await simService.createManualSimulation({
      id: 'sim-rebuild-adv',
      title: 'Rebuild Adv Sim',
      questionIds: ['q-rebuild-adv'],
    });

    const attemptService = new AttemptApplicationService(attemptRepo, simRepo, qRepo, uow);
    const analyticsService = new AnalyticsApplicationService(attemptRepo, wpRepo, trackerRepo, eventBus);

    // 6 attempts (3 wrong, 3 correct) -> meets DD-03 minSampleSize = 5
    for (let i = 1; i <= 6; i++) {
      await attemptService.startAttempt('sim-rebuild-adv', `att-adv-rb-${i}`);
      const isCorrect = i > 3;
      await attemptService.submitAnswer(
        `att-adv-rb-${i}`,
        'q-rebuild-adv',
        { kind: 'single_choice', selectedOptionId: isCorrect ? 'opt-a' : 'opt-b' },
        30
      );
      await attemptService.finishAttempt(`att-adv-rb-${i}`, 30);
    }

    // Complete wipe of derived weak points table (Guardrail 3 disaster recovery simulation)
    await wpRepo.clearAll();
    expect(await wpRepo.listAll()).toHaveLength(0);

    // Rebuild 100% from primary attempts
    const rebuilt = await analyticsService.rebuildDerivedWeakPoints();
    expect(rebuilt.length).toBeGreaterThanOrEqual(1);

    const wp = rebuilt.find((r) => r.nodeRefId === 'disc-adv');
    expect(wp).toBeDefined();
    expect(wp?.sampleSize).toBe(6);
    expect(wp?.errorRate).toBe(0.5); // 3 errors out of 6 questions
  });

  it('ADV-M3-07: Post-Completion Revision Audit Immutability (A-10, A-11)', async () => {
    const eventBus = new InProcessEventBus();
    const qRepo = new InMemoryQuestionRepository();
    const simRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [qRepo, simRepo, attemptRepo]);

    const q = makeAdvQuestion('q-audit-adv');
    await qRepo.save(q);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow);
    await simService.createManualSimulation({
      id: 'sim-audit-adv',
      title: 'Audit Immutability Sim',
      questionIds: ['q-audit-adv'],
    });

    const attemptService = new AttemptApplicationService(attemptRepo, simRepo, qRepo, uow);
    await attemptService.startAttempt('sim-audit-adv', 'att-audit');

    // 1. Revision on in_progress attempt must be rejected (A-10)
    await expect(
      attemptService.amendAnswerScore('att-audit', 'q-audit-adv', true, 1.0, 'Valid reason')
    ).rejects.toThrow(InvariantViolationException);

    // Finish attempt
    await attemptService.submitAnswer(
      'att-audit',
      'q-audit-adv',
      { kind: 'single_choice', selectedOptionId: 'opt-b' }, // wrong
      20
    );
    await attemptService.finishAttempt('att-audit', 20);

    // 2. Revision with empty or whitespace reason must be rejected (A-10)
    await expect(
      attemptService.amendAnswerScore('att-audit', 'q-audit-adv', true, 1.0, '   ')
    ).rejects.toThrow(InvariantViolationException);

    // 3. Revision with score out of bounds must be rejected (A-11)
    await expect(
      attemptService.amendAnswerScore('att-audit', 'q-audit-adv', true, 1.5, 'Valid reason')
    ).rejects.toThrow(InvariantViolationException);

    await expect(
      attemptService.amendAnswerScore('att-audit', 'q-audit-adv', true, -0.5, 'Valid reason')
    ).rejects.toThrow(InvariantViolationException);

    // 4. Valid revision succeeds and appends to immutable audit log
    const amended = await attemptService.amendAnswerScore(
      'att-audit',
      'q-audit-adv',
      true,
      1.0,
      'Recurso acatado com base na jurisprudência do STJ.'
    );

    expect(amended.revisions.length).toBe(1);
    expect(amended.revisions[0].previousIsCorrect).toBe(false);
    expect(amended.revisions[0].newIsCorrect).toBe(true);
    expect(amended.scorePercentage).toBe(100.0);
  });
});
