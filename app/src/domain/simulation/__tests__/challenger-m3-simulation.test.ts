import { describe, it, expect } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../../question/Question';
import { SingleChoiceContent } from '../../question/QuestionContent';
import { ThematicClassification } from '../../question/ThematicClassification';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { Attempt } from '../Attempt';
import { InProcessEventBus } from '../../../application/common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { SimulationApplicationService } from '../../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../../application/simulation/AttemptApplicationService';

function makeSync(revision = '1', hash = 'hash-test'): SyncMetadata {
  return SyncMetadata.createInitial(revision, hash, new Date().toISOString());
}

function makeQuestion(id: string, correctOptionId = 'opt-a'): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: 'Option Alpha' },
      { id: 'opt-b', text: 'Option Beta' },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId: 'disc-c1',
    subjectId: 'subj-c1',
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Statement for ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty: DifficultyLevelVo.medium(),
    classifications: [classification],
    originKind: 'manual',
    explanation: `Explanation for ${id}`,
    tags: ['challenger', 'm3'],
    syncMetadata: makeSync('1', `hash-${id}`),
  });
}

function setupHarness() {
  const eventBus = new InProcessEventBus();
  const questionRepo = new InMemoryQuestionRepository();
  const simulationRepo = new InMemorySimulationRepository();
  const attemptRepo = new InMemoryAttemptRepository();
  const uow = new InMemoryUnitOfWork(eventBus, [questionRepo, simulationRepo, attemptRepo]);

  const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
  const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);

  return {
    eventBus,
    questionRepo,
    simulationRepo,
    attemptRepo,
    uow,
    simService,
    attemptService,
  };
}

describe('CHALLENGER M3: Empirical Adversarial Verification of BC-02 (Simulados e Tentativas)', () => {
  describe('1. Single Active In-Progress Attempt (Invariant A-02)', () => {
    it('rejects starting a second attempt when one is in_progress', async () => {
      const { questionRepo, simService, attemptService } = setupHarness();
      const q = makeQuestion('q-a02-1');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-a02-1',
        title: 'Simulation A-02 Test 1',
        questionIds: ['q-a02-1'],
      });

      const att1 = await attemptService.startAttempt(sim.id, 'att-a02-active');
      expect(att1.status).toBe('in_progress');

      // Attempting to start a second attempt while att1 is in_progress MUST reject with A-02
      await expect(
        attemptService.startAttempt(sim.id, 'att-a02-second')
      ).rejects.toThrow(InvariantViolationException);

      await expect(
        attemptService.startAttempt(sim.id, 'att-a02-second')
      ).rejects.toThrow(/A-02/);
    });

    it('rejects starting a second attempt when one is paused', async () => {
      const { questionRepo, simService, attemptService } = setupHarness();
      const q = makeQuestion('q-a02-2');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-a02-2',
        title: 'Simulation A-02 Test 2',
        questionIds: ['q-a02-2'],
      });

      const att1 = await attemptService.startAttempt(sim.id, 'att-a02-paused-1');
      expect(att1.status).toBe('in_progress');

      await attemptService.pauseAttempt('att-a02-paused-1');
      const paused = await attemptService.getAttempt('att-a02-paused-1');
      expect(paused?.status).toBe('paused');

      // Attempting to start a second attempt while att1 is paused MUST reject with A-02
      await expect(
        attemptService.startAttempt(sim.id, 'att-a02-paused-2')
      ).rejects.toThrow(InvariantViolationException);

      await expect(
        attemptService.startAttempt(sim.id, 'att-a02-paused-2')
      ).rejects.toThrow(/A-02/);
    });

    it('rejects resuming a paused attempt when another attempt is already in_progress', async () => {
      const { questionRepo, attemptRepo, simService, attemptService } = setupHarness();
      const q1 = makeQuestion('q-resume-1');
      const q2 = makeQuestion('q-resume-2');
      await questionRepo.save(q1);
      await questionRepo.save(q2);

      const sim = await simService.createManualSimulation({
        id: 'sim-resume',
        title: 'Simulation Resume Test',
        questionIds: ['q-resume-1', 'q-resume-2'],
      });

      // att-paused is started and paused
      await attemptService.startAttempt(sim.id, 'att-paused');
      await attemptService.pauseAttempt('att-paused');

      // Inject another active attempt att-other directly into repository
      const otherAttempt = Attempt.start({
        id: 'att-other',
        simulationId: sim.id,
        questions: [q2],
        syncMetadata: makeSync('1', 'hash-other'),
      });
      await attemptRepo.save(otherAttempt);

      // Verify att-other is in_progress
      const checkOther = await attemptRepo.findById('att-other');
      expect(checkOther?.status).toBe('in_progress');

      // Resuming att-paused when att-other is in_progress MUST reject with InvariantViolationException (A-02)
      await expect(
        attemptService.resumeAttempt('att-paused')
      ).rejects.toThrow(InvariantViolationException);
    });
  });

  describe('2. QuestionSnapshot Immutability (Guardrail 4)', () => {
    it('deeply freezes question snapshot so property mutation throws or has zero effect', async () => {
      const { questionRepo, simService, attemptService, attemptRepo } = setupHarness();
      const q = makeQuestion('q-snap-mut');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-snap-mut',
        title: 'Snapshot Immutability Sim',
        questionIds: ['q-snap-mut'],
      });

      await attemptService.startAttempt(sim.id, 'att-snap-mut');
      const attempt = await attemptRepo.findById('att-snap-mut');
      expect(attempt).not.toBeNull();

      const snapshot = attempt!.responses[0].snapshot;
      expect(Object.isFrozen(snapshot)).toBe(true);

      // Attempting to modify properties on the frozen snapshot must throw in strict mode
      expect(() => {
        // @ts-expect-error mutating readonly property
        snapshot.statement = 'HACKED STATEMENT';
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating readonly property
        snapshot.options[0].text = 'HACKED OPTION';
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating readonly property
        snapshot.classifications[0].disciplineId = 'HACKED DISC';
      }).toThrow();

      expect(snapshot.statement).toBe('Statement for q-snap-mut');
      expect(snapshot.options[0].text).toBe('Option Alpha');
    });

    it('preserves attempt snapshot pristine when original Question in repo is modified or trashed', async () => {
      const { questionRepo, simService, attemptService, attemptRepo } = setupHarness();
      const q = makeQuestion('q-snap-upstream');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-snap-up',
        title: 'Upstream Question Mutation Sim',
        questionIds: ['q-snap-upstream'],
      });

      await attemptService.startAttempt(sim.id, 'att-snap-up');

      // Upstream Question mutation: statement, difficulty, and move to trash
      const loadedQ = await questionRepo.findById('q-snap-upstream');
      expect(loadedQ).not.toBeNull();
      loadedQ!.updateStatement('COMPLETELY ALTERED ENUNCIADO', loadedQ!.syncMetadata.advance('2', 'hash-up'));
      loadedQ!.moveToTrash(
        new Date().toISOString(),
        'trash-batch-999',
        loadedQ!.syncMetadata.advance('3', 'hash-trash')
      );
      await questionRepo.save(loadedQ!);

      // Assert attempt snapshot remains 100% pristine
      const liveAttempt = await attemptRepo.findById('att-snap-up');
      expect(liveAttempt!.responses[0].snapshot.statement).toBe('Statement for q-snap-upstream');
      expect(liveAttempt!.responses[0].snapshot.difficulty).toBe('MEDIUM');

      // Answer evaluation still works against original snapshot
      await attemptService.submitAnswer(
        'att-snap-up',
        'q-snap-upstream',
        { kind: 'single_choice', selectedOptionId: 'opt-a' },
        30
      );
      const finished = await attemptService.finishAttempt('att-snap-up', 30);
      expect(finished.scorePercentage).toBe(100);
      expect(finished.correctCount).toBe(1);
    });
  });

  describe('3. Pause Budget, State Transitions & Invalid Actions', () => {
    it('rejects invalid pause/resume transitions (pause when not in_progress, resume when not paused)', async () => {
      const { questionRepo, simService, attemptService } = setupHarness();
      const q = makeQuestion('q-trans-1');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-trans-1',
        title: 'State Transition Sim',
        questionIds: ['q-trans-1'],
      });

      await attemptService.startAttempt(sim.id, 'att-trans-1');

      // Cannot resume when already in_progress (A-07)
      await expect(
        attemptService.resumeAttempt('att-trans-1')
      ).rejects.toThrow(InvariantViolationException);

      // Pause once -> valid
      await attemptService.pauseAttempt('att-trans-1');

      // Cannot pause again when already paused (A-06)
      await expect(
        attemptService.pauseAttempt('att-trans-1')
      ).rejects.toThrow(InvariantViolationException);

      // Cannot submit answer while paused (A-08)
      await expect(
        attemptService.submitAnswer(
          'att-trans-1',
          'q-trans-1',
          { kind: 'single_choice', selectedOptionId: 'opt-a' },
          10
        )
      ).rejects.toThrow(InvariantViolationException);
    });

    it('rejects finishing an already finished or abandoned attempt (A-08)', async () => {
      const { questionRepo, simService, attemptService, attemptRepo } = setupHarness();
      const q = makeQuestion('q-fin-1');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-fin-1',
        title: 'Finish Double Sim',
        questionIds: ['q-fin-1'],
      });

      await attemptService.startAttempt(sim.id, 'att-fin-1');
      await attemptService.finishAttempt('att-fin-1', 45);

      // Finishing already finished attempt must throw A-08
      await expect(
        attemptService.finishAttempt('att-fin-1', 50)
      ).rejects.toThrow(InvariantViolationException);

      // Abandoning already finished attempt must throw A-08
      const loadedFin = await attemptRepo.findById('att-fin-1');
      expect(() => loadedFin!.abandon()).toThrow(InvariantViolationException);

      // Start another attempt and abandon it
      await attemptService.startAttempt(sim.id, 'att-aband-1');
      const loadedAband = await attemptRepo.findById('att-aband-1');
      loadedAband!.abandon();
      await attemptRepo.save(loadedAband!);

      // Finishing an abandoned attempt must throw A-08
      await expect(
        attemptService.finishAttempt('att-aband-1', 30)
      ).rejects.toThrow(InvariantViolationException);
    });

    it('rejects submitting answers after the attempt is finished (A-08)', async () => {
      const { questionRepo, simService, attemptService } = setupHarness();
      const q = makeQuestion('q-sub-fin');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-sub-fin',
        title: 'Post-Finish Submission Sim',
        questionIds: ['q-sub-fin'],
      });

      await attemptService.startAttempt(sim.id, 'att-sub-fin');
      await attemptService.finishAttempt('att-sub-fin', 60);

      // Submitting answer on finished attempt must throw A-08
      await expect(
        attemptService.submitAnswer(
          'att-sub-fin',
          'q-sub-fin',
          { kind: 'single_choice', selectedOptionId: 'opt-a' },
          10
        )
      ).rejects.toThrow(InvariantViolationException);
    });
  });

  describe('4. UnitOfWork Rollback Isolation (Guardrail 2)', () => {
    it('restores exact prior state on transaction error without leaking mutations to in-memory repository heap', async () => {
      const { questionRepo, simService, attemptService, attemptRepo, uow } = setupHarness();
      const q = makeQuestion('q-uow-iso');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-uow-iso',
        title: 'UoW Rollback Isolation Sim',
        questionIds: ['q-uow-iso'],
      });

      await attemptService.startAttempt(sim.id, 'att-uow-iso');

      // Verify baseline state
      const baseline = await attemptRepo.findById('att-uow-iso');
      expect(baseline).not.toBeNull();
      expect(baseline!.status).toBe('in_progress');
      expect(baseline!.elapsedSeconds).toBe(0);
      expect(baseline!.responses[0].submittedAnswer).toBeNull();
      expect(baseline!.responses[0].isCorrect).toBeNull();

      // Execute transaction that mutates attempt and then throws
      let caughtError = false;
      try {
        await uow.execute(async (txId) => {
          const live = await attemptRepo.findById('att-uow-iso', txId);
          expect(live).not.toBeNull();

          // Mutate attempt in-place
          live!.submitAnswer(
            'q-uow-iso',
            { kind: 'single_choice', selectedOptionId: 'opt-a' },
            120
          );
          live!.finish(120);

          await attemptRepo.save(live!, txId);

          // Force failure
          throw new Error('Simulated atomic transaction crash');
        });
      } catch (err: unknown) {
        caughtError = true;
        expect((err as Error).message).toBe('Simulated atomic transaction crash');
      }

      expect(caughtError).toBe(true);

      // Verify that after rollback, the repository heap has the exact pristine baseline
      const afterRollback = await attemptRepo.findById('att-uow-iso');
      expect(afterRollback).not.toBeNull();
      expect(afterRollback!.status).toBe('in_progress');
      expect(afterRollback!.elapsedSeconds).toBe(0);
      expect(afterRollback!.finishedAt).toBeNull();
      expect(afterRollback!.scorePercentage).toBe(0);
      expect(afterRollback!.responses[0].submittedAnswer).toBeNull();
      expect(afterRollback!.responses[0].isCorrect).toBeNull();
      expect(afterRollback!.responses[0].scoreAwarded).toBe(0);
    });

    it('restores repository state if attempt creation fails midway inside uow transaction', async () => {
      const { questionRepo, simService, attemptRepo, uow } = setupHarness();
      const q = makeQuestion('q-uow-mid');
      await questionRepo.save(q);

      const sim = await simService.createManualSimulation({
        id: 'sim-uow-mid',
        title: 'UoW Creation Mid-Fail Sim',
        questionIds: ['q-uow-mid'],
      });

      const initialList = await attemptRepo.findBySimulationId(sim.id);
      expect(initialList).toHaveLength(0);

      // Attempt to save new attempt then fail
      try {
        await uow.execute(async (txId) => {
          const newAtt = Attempt.start({
            id: 'att-uow-orphan',
            simulationId: sim.id,
            questions: [q],
            syncMetadata: makeSync('1', 'hash-orphan'),
          });
          await attemptRepo.save(newAtt, txId);

          throw new Error('Mid-flight failure during attempt initialization');
        });
      } catch {
        // expected
      }

      // Assert orphan attempt was rolled back and is not in the repository
      const orphan = await attemptRepo.findById('att-uow-orphan');
      expect(orphan).toBeNull();

      const afterList = await attemptRepo.findBySimulationId(sim.id);
      expect(afterList).toHaveLength(0);
    });
  });
});
