import { describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../../../application/common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../db/InMemoryUnitOfWork';
import { InMemorySimulationRepository } from '../simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../analytics/InMemoryRecoveryTrackerRepository';
import { Simulation } from '../../../domain/simulation/Simulation';
import { Attempt } from '../../../domain/simulation/Attempt';
import { QuestionSnapshot } from '../../../domain/question/QuestionSnapshot';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { WeakPointFactorWeights } from '../../../domain/analytics/WeakPointFactorWeights';
import { WeakPointScoringPolicy } from '../../../domain/analytics/WeakPointModels';
import { RecoveryTracker } from '../../../domain/analytics/RecoveryTracker';

function makeSync(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-initial', new Date().toISOString());
}

function makeFakeSnapshot(id: string): QuestionSnapshot {
  return new QuestionSnapshot({
    questionId: id,
    version: 1,
    questionType: 'single_choice',
    statement: `Statement ${id}`,
    statementFormat: 'PLAIN_TEXT',
    difficulty: 'EASY',
    options: [
      { id: 'opt-a', text: 'Option A' },
      { id: 'opt-b', text: 'Option B' },
    ],
    correctOptionId: 'opt-a',
    contentData: {},
    classifications: [
      {
        disciplineId: 'disc-1',
        subjectId: 'subj-1',
        subtopicId: null,
        isPrimary: true,
      },
    ],
    capturedAt: new Date().toISOString(),
  });
}

describe('Infrastructure Repositories: M3 InMemory Rollback & Deep-Cloning', () => {
  it('InMemoryAttemptRepository restores previous state completely on UoW rollback (ADV-M3-01)', async () => {
    const eventBus = new InProcessEventBus();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [attemptRepo]);

    const snap = makeFakeSnapshot('q-1');
    const attempt = Attempt.start({
      id: 'att-uow-test',
      simulationId: 'sim-1',
      questions: [snap],
      syncMetadata: makeSync(),
    });

    await attemptRepo.save(attempt);

    // Initial state verified
    const saved = await attemptRepo.findById('att-uow-test');
    expect(saved?.status).toBe('in_progress');
    expect(saved?.responses[0].isCorrect).toBeNull();
    expect(saved?.elapsedSeconds).toBe(0);

    // Mutate inside a failing transaction
    try {
      await uow.execute(async () => {
        const toMutate = await attemptRepo.findById('att-uow-test');
        expect(toMutate).not.toBeNull();
        toMutate!.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 45);
        toMutate!.finish(45);
        await attemptRepo.save(toMutate!);

        // Force rollback
        throw new Error('Simulated transaction crash mid-flight');
      });
    } catch (err: unknown) {
      expect((err as Error).message).toBe('Simulated transaction crash mid-flight');
    }

    // Verify rollback restored unmutated initial state
    const afterRollback = await attemptRepo.findById('att-uow-test');
    expect(afterRollback?.status).toBe('in_progress');
    expect(afterRollback?.responses[0].isCorrect).toBeNull();
    expect(afterRollback?.elapsedSeconds).toBe(0);
    expect(afterRollback?.finishedAt).toBeNull();
  });

  it('InMemorySimulationRepository restores state on rollback', async () => {
    const eventBus = new InProcessEventBus();
    const simRepo = new InMemorySimulationRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [simRepo]);

    const sim = Simulation.createManual({
      id: 'sim-rollback-test',
      title: 'Original Title',
      questionIds: ['q-1', 'q-2'],
      syncMetadata: makeSync(),
    });

    await simRepo.save(sim);

    try {
      await uow.execute(async () => {
        const toTrash = await simRepo.findById('sim-rollback-test');
        toTrash!.moveToTrash('2026-10-30T10:00:00Z', 'batch-err');
        await simRepo.save(toTrash!);
        throw new Error('Crash after trashing simulation');
      });
    } catch (err: unknown) {
      expect((err as Error).message).toBe('Crash after trashing simulation');
    }

    const restored = await simRepo.findById('sim-rollback-test');
    expect(restored?.lifecycle.isActive()).toBe(true);
  });

  it('InMemoryDerivedWeakPointRepository and RecoveryTrackerRepository rollback support', async () => {
    const eventBus = new InProcessEventBus();
    const wpRepo = new InMemoryDerivedWeakPointRepository();
    const trackerRepo = new InMemoryRecoveryTrackerRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [wpRepo, trackerRepo]);

    const tracker = RecoveryTracker.create('disc-1');
    tracker.registerResponse(true, 'MEDIUM');
    await trackerRepo.save(tracker);

    const nodeRef = KnowledgeNodeRef.forDiscipline('disc-1');
    const record = WeakPointScoringPolicy.evaluateNode({
      id: 'wp-disc-1',
      nodeRef,
      weights: WeakPointFactorWeights.defaultWeights(),
      minSampleSize: 1,
      observations: [
        { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 50, ageDays: 1 },
      ],
    });
    expect(record).not.toBeNull();
    await wpRepo.save(record!);

    try {
      await uow.execute(async () => {
        await wpRepo.clearAll();
        await trackerRepo.clearAll();
        throw new Error('Crash in clearAll');
      });
    } catch {
      // expected
    }

    const wpAfter = await wpRepo.findByNodeRefId('disc-1');
    expect(wpAfter).not.toBeNull();
    const trackerAfter = await trackerRepo.findByNodeRefId('disc-1');
    expect(trackerAfter?.consecutiveCorrect).toBe(1);
  });
});
