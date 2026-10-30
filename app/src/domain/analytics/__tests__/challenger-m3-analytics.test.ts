import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { WeakPointFactorWeights } from '../WeakPointFactorWeights';
import {
  WeakPointRecord,
  WeakPointScoringPolicy,
  NodeQuestionObservation,
} from '../WeakPointModels';
import { RecoveryTracker } from '../RecoveryTracker';
import { InMemoryDerivedWeakPointRepository } from '../../../infrastructure/repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../../../infrastructure/repositories/analytics/InMemoryRecoveryTrackerRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../application/common/InProcessEventBus';
import { AnalyticsApplicationService } from '../../../application/analytics/AnalyticsApplicationService';
import { SimulationApplicationService } from '../../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../../application/simulation/AttemptApplicationService';
import { Question } from '../../question/Question';
import { SingleChoiceContent } from '../../question/QuestionContent';
import { ThematicClassification } from '../../question/ThematicClassification';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { SyncMetadata } from '../../shared/SyncMetadata';

function makeSyncMeta(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-initial', new Date().toISOString());
}

function makeTestQuestion(
  id: string,
  disciplineId: string,
  subjectId: string,
  difficulty = DifficultyLevelVo.medium(),
  correctOptionId = 'opt-correct'
): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-correct', text: 'Opção Correta' },
      { id: 'opt-wrong-1', text: 'Opção Incorreta 1' },
      { id: 'opt-wrong-2', text: 'Opção Incorreta 2' },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId,
    subjectId,
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Enunciado da questão para teste adversarial ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty,
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Explicação detalhada do gabarito.',
    tags: ['adversarial', disciplineId],
    syncMetadata: makeSyncMeta(),
  });
}

describe('CHALLENGER M3.2: BC-03 Analytics & Weak Points Adversarial Verification', () => {
  // =========================================================================
  // 1. 5-Factor Formula Math & Boundaries (P-02..P-05)
  // =========================================================================
  describe('1. 5-Factor Formula Math & Boundaries (P-02..P-05)', () => {
    it('P-02: validates weight sum boundary interval (accepts within tolerance, rejects outside sum = 0.998 or 1.002)', () => {
      // Nominal sum = 1.000 -> accepted
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.35,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).not.toThrow();

      // Within tolerance interval: sum = 0.9995 (delta = 0.0005 <= 0.001) -> accepted
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.3495,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).not.toThrow();

      // IEEE 754 precision boundary: sum = 0.999 (in JS floats: 0.9989999999999999) -> MUST NOT THROW
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.349,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).not.toThrow();

      // IEEE 754 precision boundary: sum = 1.001 -> MUST NOT THROW
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.351,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).not.toThrow();

      // Rejects NaN
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: NaN,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).toThrow(InvariantViolationException);

      // Outside boundary: sum = 0.998 (delta = 0.002 > 0.001) -> MUST REJECT WITH P-02
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.348,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).toThrow(InvariantViolationException);

      // Outside boundary: sum = 1.002 (delta = 0.002 > 0.001) -> MUST REJECT WITH P-02
      expect(
        () =>
          new WeakPointFactorWeights({
            accuracyWeight: 0.352,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          })
      ).toThrow(InvariantViolationException);
    });

    it('P-02: rejects any negative factor weight regardless of sum', () => {
      const base = {
        accuracyWeight: 0.35,
        errorVolumeWeight: 0.25,
        recencyWeight: 0.15,
        difficultyWeight: 0.15,
        timePressureWeight: 0.10,
      };

      // Each individual weight negative
      expect(() => new WeakPointFactorWeights({ ...base, accuracyWeight: -0.01, errorVolumeWeight: 0.61 })).toThrow(
        InvariantViolationException
      );
      expect(() => new WeakPointFactorWeights({ ...base, errorVolumeWeight: -0.01, accuracyWeight: 0.61 })).toThrow(
        InvariantViolationException
      );
      expect(() => new WeakPointFactorWeights({ ...base, recencyWeight: -0.01, accuracyWeight: 0.51 })).toThrow(
        InvariantViolationException
      );
      expect(() => new WeakPointFactorWeights({ ...base, difficultyWeight: -0.01, accuracyWeight: 0.51 })).toThrow(
        InvariantViolationException
      );
      expect(() => new WeakPointFactorWeights({ ...base, timePressureWeight: -0.01, accuracyWeight: 0.46 })).toThrow(
        InvariantViolationException
      );
    });

    it('P-03: enforces sample threshold N < 3 returning null before 3 responses', () => {
      const nodeRef = KnowledgeNodeRef.forDiscipline('disc-test-sample');
      const weights = WeakPointFactorWeights.defaultWeights();

      // N = 0 observations -> null
      const res0 = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-0',
        nodeRef,
        weights,
        minSampleSize: 3,
        observations: [],
      });
      expect(res0).toBeNull();

      // N = 1 observation (even 100% error) -> null
      const res1 = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-1',
        nodeRef,
        weights,
        minSampleSize: 3,
        observations: [{ isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 }],
      });
      expect(res1).toBeNull();

      // N = 2 observations (both 100% error) -> null
      const res2 = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-2',
        nodeRef,
        weights,
        minSampleSize: 3,
        observations: [
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 },
        ],
      });
      expect(res2).toBeNull();

      // N = 3 observations -> activates record!
      const res3 = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-3',
        nodeRef,
        weights,
        minSampleSize: 3,
        observations: [
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 100, ageDays: 0 },
        ],
      });
      expect(res3).not.toBeNull();
      expect(res3?.sampleSize).toBe(3);
    });

    it('P-04 & P-05: deterministic 5-factor scoring calculation and severity classification', () => {
      const weights = new WeakPointFactorWeights({
        accuracyWeight: 0.35,
        errorVolumeWeight: 0.25,
        recencyWeight: 0.15,
        difficultyWeight: 0.15,
        timePressureWeight: 0.10,
      });

      // Construct a deterministic 4-observation scenario with ageDays = 0 (decay weight = 1.0)
      const obs: NodeQuestionObservation[] = [
        { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 0 }, // Easy error: penalty 1.0
        { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 120, ageDays: 0 }, // Medium error: penalty 0.75
        { isCorrect: true, difficulty: 'HARD', timeSpentSeconds: 180, ageDays: 0 }, // Hard success
        { isCorrect: true, difficulty: 'MEDIUM', timeSpentSeconds: 240, ageDays: 0 }, // Medium success
      ];

      // Step-by-step manual math verification:
      // total = 4, errorCount = 2
      // accuracyFactor = 2 / 4 = 0.5000
      // errorVolumeFactor = min(1.0, 2 / 10) = 0.2000
      // recencyFactor = (1.0 + 1.0) / (4 * 1.0) = 2.0 / 4.0 = 0.5000
      // difficultyPenaltyFactor = (1.0 + 0.75) / 4 = 1.75 / 4 = 0.4375
      // avgTime = (60 + 120 + 180 + 240) / 4 = 150. timePressureFactor = (150 - 60) / 180 = 90 / 180 = 0.5000
      // Expected Score S = 0.35*0.5 + 0.25*0.2 + 0.15*0.5 + 0.15*0.4375 + 0.10*0.5
      //                  = 0.1750 + 0.0500 + 0.0750 + 0.065625 + 0.0500 = 0.415625 -> clamped 0.4156

      const breakdown = WeakPointScoringPolicy.computeFactors(obs);
      expect(breakdown.factors.accuracyFactor).toBe(0.5);
      expect(breakdown.factors.errorVolumeFactor).toBe(0.2);
      expect(breakdown.factors.recencyFactor).toBe(0.5);
      expect(breakdown.factors.difficultyPenaltyFactor).toBe(0.4375);
      expect(breakdown.factors.timePressureFactor).toBe(0.5);
      expect(breakdown.errorRate).toBe(0.5);

      const record = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-deterministic',
        nodeRef: KnowledgeNodeRef.forDiscipline('disc-math'),
        weights,
        minSampleSize: 3,
        observations: obs,
      });

      expect(record).not.toBeNull();
      expect(record!.severityScore).toBe(0.4156);
      expect(record!.severityLevel).toBe('attention'); // 0.25 <= 0.4156 < 0.45 -> attention

      // Verify exact boundary classification logic
      expect(WeakPointScoringPolicy.classifySeverity(0.0000)).toBe('normal');
      expect(WeakPointScoringPolicy.classifySeverity(0.2499)).toBe('normal');
      expect(WeakPointScoringPolicy.classifySeverity(0.2500)).toBe('attention');
      expect(WeakPointScoringPolicy.classifySeverity(0.4499)).toBe('attention');
      expect(WeakPointScoringPolicy.classifySeverity(0.4500)).toBe('moderate');
      expect(WeakPointScoringPolicy.classifySeverity(0.6999)).toBe('moderate');
      expect(WeakPointScoringPolicy.classifySeverity(0.7000)).toBe('critical');
      expect(WeakPointScoringPolicy.classifySeverity(1.0000)).toBe('critical');
    });
  });

  // =========================================================================
  // 2. RecoveryTracker Dual Condition & Instant Reset (P-07..P-10)
  // =========================================================================
  describe('2. RecoveryTracker Dual Condition & Instant Reset (P-07..P-10)', () => {
    it('P-08: streak = 3, but weighted points = 2.9 (must NOT recover)', () => {
      // Reconstitute with 2 consecutive correct answers and 1.9 points
      const tracker = RecoveryTracker.reconstitute({
        nodeRefId: 'node-dual-1',
        consecutiveCorrect: 2,
        accumulatedPoints: 1.9,
        status: 'in_recovery',
      });

      // 3rd correct response with EASY (+1.0 point)
      tracker.registerResponse(true, 'EASY');

      expect(tracker.consecutiveCorrect).toBe(3); // Streak is 3 (>= 3)
      expect(tracker.accumulatedPoints).toBe(2.9); // Points is 2.9 (< 3.0)
      expect(tracker.status).toBe('in_recovery'); // MUST NOT recover!
      expect(tracker.status).not.toBe('recovered');
    });

    it('P-08: weighted points = 3.5, but consecutive streak = 2 (must NOT recover)', () => {
      // Reconstitute with 1 consecutive correct answer and 1.5 points
      const tracker = RecoveryTracker.reconstitute({
        nodeRefId: 'node-dual-2',
        consecutiveCorrect: 1,
        accumulatedPoints: 1.5,
        status: 'in_recovery',
      });

      // 2nd correct response with HARD (+2.0 points)
      tracker.registerResponse(true, 'HARD');

      expect(tracker.consecutiveCorrect).toBe(2); // Streak is 2 (< 3)
      expect(tracker.accumulatedPoints).toBe(3.5); // Points is 3.5 (>= 3.0)
      expect(tracker.status).toBe('in_recovery'); // MUST NOT recover!
      expect(tracker.status).not.toBe('recovered');
    });

    it('P-08: dual condition met (streak >= 3 AND points >= 3.0) -> transitions to recovered', () => {
      // Continuing from previous test: 3rd correct response with EASY (+1.0 point)
      const tracker = RecoveryTracker.reconstitute({
        nodeRefId: 'node-dual-3',
        consecutiveCorrect: 2,
        accumulatedPoints: 3.5,
        status: 'in_recovery',
      });

      tracker.registerResponse(true, 'EASY');

      expect(tracker.consecutiveCorrect).toBe(3); // 3 >= 3
      expect(tracker.accumulatedPoints).toBe(4.5); // 4.5 >= 3.0
      expect(tracker.status).toBe('recovered'); // Both conditions met!
    });

    it('P-09: single error instantly resets streak to 0 and points to 0.0', () => {
      // Case A: Reset from partial recovery (streak = 2, points = 2.5)
      const trackerPartial = RecoveryTracker.reconstitute({
        nodeRefId: 'node-reset-1',
        consecutiveCorrect: 2,
        accumulatedPoints: 2.5,
        status: 'in_recovery',
      });

      trackerPartial.registerResponse(false, 'EASY');
      expect(trackerPartial.consecutiveCorrect).toBe(0);
      expect(trackerPartial.accumulatedPoints).toBe(0.0);
      expect(trackerPartial.status).toBe('active');

      // Case B: Reset from recovered state (streak = 10, points = 18.0)
      const trackerRecovered = RecoveryTracker.reconstitute({
        nodeRefId: 'node-reset-2',
        consecutiveCorrect: 10,
        accumulatedPoints: 18.0,
        status: 'recovered',
      });

      trackerRecovered.registerResponse(false, 'HARD');
      expect(trackerRecovered.consecutiveCorrect).toBe(0);
      expect(trackerRecovered.accumulatedPoints).toBe(0.0);
      expect(trackerRecovered.status).toBe('active');
    });
  });

  // =========================================================================
  // 3. Derived Data Corruption & Deterministic Rebuild (Guardrail 3 & RN-21)
  // =========================================================================
  describe('3. Derived Data Corruption & Deterministic Rebuild (Guardrail 3 & RN-21)', () => {
    it('wipes spurious/corrupted entries and deterministically rebuilds from clean finished attempts', async () => {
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

      // Create 2 questions in discipline 'disc-clean' and subject 'subj-clean'
      const q1 = makeTestQuestion('q-clean-1', 'disc-clean', 'subj-clean', DifficultyLevelVo.easy());
      const q2 = makeTestQuestion('q-clean-2', 'disc-clean', 'subj-clean', DifficultyLevelVo.medium());
      await questionRepo.save(q1);
      await questionRepo.save(q2);

      await simService.createManualSimulation({
        id: 'sim-clean',
        title: 'Simulado Limpo',
        questionIds: ['q-clean-1', 'q-clean-2'],
      });

      // Attempt 1: q1 wrong, q2 wrong -> streak = 0
      const att1 = await attemptService.startAttempt('sim-clean', 'att-clean-1');
      await attemptService.submitAnswer(att1.id, 'q-clean-1', { kind: 'single_choice', selectedOptionId: 'opt-wrong-1' }, 30);
      await attemptService.submitAnswer(att1.id, 'q-clean-2', { kind: 'single_choice', selectedOptionId: 'opt-wrong-1' }, 40);
      await attemptService.finishAttempt(att1.id, 70);

      // Attempt 2: q1 correct, q2 wrong -> streak starts at 1, but q2 wrong resets to 0!
      const att2 = await attemptService.startAttempt('sim-clean', 'att-clean-2');
      await attemptService.submitAnswer(att2.id, 'q-clean-1', { kind: 'single_choice', selectedOptionId: 'opt-correct' }, 25);
      await attemptService.submitAnswer(att2.id, 'q-clean-2', { kind: 'single_choice', selectedOptionId: 'opt-wrong-1' }, 35);
      await attemptService.finishAttempt(att2.id, 60);

      // Attempt 3: q1 correct (easy +1.0 -> streak 1, pts 1.0), q2 correct (medium +1.5 -> streak 2, pts 2.5)
      const att3 = await attemptService.startAttempt('sim-clean', 'att-clean-3');
      await attemptService.submitAnswer(att3.id, 'q-clean-1', { kind: 'single_choice', selectedOptionId: 'opt-correct' }, 20);
      await attemptService.submitAnswer(att3.id, 'q-clean-2', { kind: 'single_choice', selectedOptionId: 'opt-correct' }, 30);
      await attemptService.finishAttempt(att3.id, 50);

      // Attempt 4: trashed attempt with massive errors -> MUST BE IGNORED per P-01 / RN-21
      const att4 = await attemptService.startAttempt('sim-clean', 'att-trashed-4');
      await attemptService.submitAnswer(att4.id, 'q-clean-1', { kind: 'single_choice', selectedOptionId: 'opt-wrong-1' }, 10);
      await attemptService.submitAnswer(att4.id, 'q-clean-2', { kind: 'single_choice', selectedOptionId: 'opt-wrong-1' }, 10);
      await attemptService.finishAttempt(att4.id, 20);
      await attemptService.deleteAttempt('att-trashed-4', 'trash-batch-1');

      // --- INJECT CORRUPTED / SPURIOUS DATA INTO DERIVED REPOSITORIES ---
      const spuriousRecord: WeakPointRecord = {
        id: 'wp-ghost-spurious',
        nodeRef: KnowledgeNodeRef.forDiscipline('ghost-disc-999'),
        nodeRefId: 'ghost-disc-999',
        severityScore: 0.9999,
        severityLevel: 'critical',
        recoveryStatus: 'active',
        consecutiveCorrect: 0,
        weightedRecoveryPoints: 0,
        accumulatedPoints: 0,
        factorsBreakdown: {
          accuracyFactor: 1,
          errorVolumeFactor: 1,
          recencyFactor: 1,
          difficultyPenaltyFactor: 1,
          timePressureFactor: 1,
        },
        sampleSize: 100,
        errorRate: 1,
        lastEvaluatedAt: new Date().toISOString(),
      };
      await wpRepo.save(spuriousRecord);

      const spuriousTracker = RecoveryTracker.reconstitute({
        nodeRefId: 'ghost-disc-999',
        consecutiveCorrect: 99,
        accumulatedPoints: 99.0,
        status: 'recovered',
      });
      await trackerRepo.save(spuriousTracker);

      // Confirm corruption was present
      expect(await wpRepo.findByNodeRefId('ghost-disc-999')).not.toBeNull();
      expect(await trackerRepo.findByNodeRefId('ghost-disc-999')).not.toBeNull();

      // --- EXECUTE DETERMINISTIC REBUILD FROM PRIMARY HISTORY ---
      await analyticsService.rebuildDerivedWeakPoints();

      // Assert spurious records were completely wiped out
      expect(await wpRepo.findByNodeRefId('ghost-disc-999')).toBeNull();
      expect(await trackerRepo.findByNodeRefId('ghost-disc-999')).toBeNull();

      // Assert only valid nodes exist
      const allWps = await wpRepo.listAll();
      const nodeIds = allWps.map((w) => w.nodeRefId);
      expect(nodeIds).not.toContain('ghost-disc-999');
      expect(nodeIds).toContain('disc-clean');

      // Verify exact sample counts: 3 attempts x 2 questions = 6 responses for disc-clean
      const discWp = allWps.find((w) => w.nodeRefId === 'disc-clean');
      expect(discWp).toBeDefined();
      expect(discWp?.sampleSize).toBe(6); // 3 attempts * 2 questions = 6 (trashed attempt excluded!)
      // Total errors: att1(2 errors), att2(1 error: q2), att3(0 errors) = 3 errors out of 6 responses = 0.50
      expect(discWp?.errorRate).toBe(0.5);

      // Verify RecoveryTracker for disc-clean reflects accurate streak
      const cleanTracker = await analyticsService.getRecoveryTracker('disc-clean');
      expect(cleanTracker).not.toBeNull();
      // On attempt 2: q2 was wrong (resets to 0)
      // On attempt 3: q1 correct (+1 streak, +1.0 pt), q2 correct (+1 streak, +1.5 pt) -> streak = 2, points = 2.5
      expect(cleanTracker?.consecutiveCorrect).toBe(2);
      expect(cleanTracker?.accumulatedPoints).toBe(2.5);
      expect(cleanTracker?.status).toBe('in_recovery');
    });
  });

  // =========================================================================
  // 4. UnitOfWork Rollback Isolation (Guardrail 2)
  // =========================================================================
  describe('4. UnitOfWork Rollback Isolation (Guardrail 2)', () => {
    it('restores exact pre-transaction state in InMemoryDerivedWeakPointRepo and InMemoryRecoveryTrackerRepo on failure', async () => {
      const eventBus = new InProcessEventBus();
      const wpRepo = new InMemoryDerivedWeakPointRepository();
      const trackerRepo = new InMemoryRecoveryTrackerRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [wpRepo, trackerRepo]);

      // Seed pre-transaction baseline state
      const baselineWp: WeakPointRecord = {
        id: 'wp-baseline',
        nodeRef: KnowledgeNodeRef.forDiscipline('disc-baseline'),
        nodeRefId: 'disc-baseline',
        severityScore: 0.35,
        severityLevel: 'attention',
        recoveryStatus: 'active',
        consecutiveCorrect: 1,
        weightedRecoveryPoints: 1.5,
        accumulatedPoints: 1.5,
        factorsBreakdown: {
          accuracyFactor: 0.3,
          errorVolumeFactor: 0.2,
          recencyFactor: 0.1,
          difficultyPenaltyFactor: 0.2,
          timePressureFactor: 0.1,
        },
        sampleSize: 5,
        errorRate: 0.4,
        lastEvaluatedAt: '2026-10-30T10:00:00.000Z',
      };
      await wpRepo.save(baselineWp);

      const baselineTracker = RecoveryTracker.reconstitute({
        nodeRefId: 'disc-baseline',
        consecutiveCorrect: 1,
        accumulatedPoints: 1.5,
        status: 'in_recovery',
        lastEvaluatedAt: '2026-10-30T10:00:00.000Z',
      });
      await trackerRepo.save(baselineTracker);

      // Verify baseline is in place
      expect(await wpRepo.listAll()).toHaveLength(1);
      expect(await trackerRepo.listAll()).toHaveLength(1);

      // Execute a failing transaction that mutates repositories
      let errorThrown = false;
      try {
        await uow.execute(async () => {
          // Mutate existing baseline records in transaction
          const mutatedWp: WeakPointRecord = {
            ...baselineWp,
            severityScore: 0.999,
            severityLevel: 'critical',
          };
          await wpRepo.save(mutatedWp);

          // Add a new record in transaction
          const newWp: WeakPointRecord = {
            ...baselineWp,
            id: 'wp-new-uncommitted',
            nodeRefId: 'disc-uncommitted',
          };
          await wpRepo.save(newWp);

          // Mutate tracker in transaction
          const tracker = await trackerRepo.findByNodeRefId('disc-baseline');
          tracker!.registerResponse(true, 'HARD');
          await trackerRepo.save(tracker!);

          // Add a new tracker in transaction
          const newTracker = RecoveryTracker.create('disc-uncommitted');
          await trackerRepo.save(newTracker);

          // Assert inside transaction: changes are visible
          expect(await wpRepo.listAll()).toHaveLength(2);
          expect(await trackerRepo.listAll()).toHaveLength(2);

          // Simulate catastrophic transactional abort
          throw new Error('Simulated atomic transaction failure');
        });
      } catch (err: unknown) {
        errorThrown = true;
        expect((err as Error).message).toBe('Simulated atomic transaction failure');
      }

      expect(errorThrown).toBe(true);

      // --- POST-ROLLBACK VERIFICATION ---
      // 1. Weak point repo must have exactly 1 record with baseline values intact
      const rolledBackWps = await wpRepo.listAll();
      expect(rolledBackWps).toHaveLength(1);
      expect(rolledBackWps[0].id).toBe('wp-baseline');
      expect(rolledBackWps[0].severityScore).toBe(0.35);
      expect(rolledBackWps[0].severityLevel).toBe('attention');
      expect(rolledBackWps[0].nodeRefId).toBe('disc-baseline');
      expect(await wpRepo.findByNodeRefId('disc-uncommitted')).toBeNull();

      // 2. Recovery tracker repo must have exactly 1 tracker with baseline values intact
      const rolledBackTrackers = await trackerRepo.listAll();
      expect(rolledBackTrackers).toHaveLength(1);
      expect(rolledBackTrackers[0].nodeRefId).toBe('disc-baseline');
      expect(rolledBackTrackers[0].consecutiveCorrect).toBe(1);
      expect(rolledBackTrackers[0].accumulatedPoints).toBe(1.5);
      expect(rolledBackTrackers[0].status).toBe('in_recovery');
      expect(await trackerRepo.findByNodeRefId('disc-uncommitted')).toBeNull();
    });
  });
});
