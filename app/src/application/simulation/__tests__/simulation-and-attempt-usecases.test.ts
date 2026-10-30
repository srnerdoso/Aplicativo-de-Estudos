import { describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { SimulationApplicationService } from '../SimulationApplicationService';
import { AttemptApplicationService } from '../AttemptApplicationService';
import { Question } from '../../../domain/question/Question';
import { SingleChoiceContent } from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { DifficultyLevelVo } from '../../../domain/shared/DifficultyLevel';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

function makeSync(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-1', new Date().toISOString());
}

function makeQuestion(id: string, correctOptionId = 'opt-a'): Question {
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
    difficulty: DifficultyLevelVo.easy(),
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Explicação detalhada',
    tags: ['direito', 'licitacoes'],
    syncMetadata: makeSync(),
  });
}

describe('BC-02 Application Services (UC-11..UC-20)', () => {
  it('executes full simulation and attempt lifecycle across UnitOfWork', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
    ]);

    const simService = new SimulationApplicationService(
      simulationRepo,
      questionRepo,
      uow
    );
    const attemptService = new AttemptApplicationService(
      attemptRepo,
      simulationRepo,
      questionRepo,
      uow
    );

    // Track dispatched domain events
    const dispatchedEvents: string[] = [];
    eventBus.subscribe('SimulationCreatedEvent', (e) => {
      dispatchedEvents.push(e.eventName);
    });
    eventBus.subscribe('AttemptStartedEvent', (e) => {
      dispatchedEvents.push(e.eventName);
    });
    eventBus.subscribe('AttemptFinishedEvent', (e) => {
      dispatchedEvents.push(e.eventName);
    });
    eventBus.subscribe('AttemptScoreAmendedEvent', (e) => {
      dispatchedEvents.push(e.eventName);
    });

    // Seed questions
    const q1 = makeQuestion('q-lic-01', 'opt-c'); // wait: let's give valid option
    const q2 = makeQuestion('q-lic-02', 'opt-b');
    await questionRepo.save(q1);
    await questionRepo.save(q2);

    // 1. UC-11: Create manual simulation
    const sim = await simService.createManualSimulation({
      id: 'sim-licitacoes',
      title: 'Simulado de Licitações Lei 14.133',
      description: 'Questões práticas',
      questionIds: ['q-lic-01', 'q-lic-02'],
      timeLimitSeconds: 1800,
    });
    expect(sim.id).toBe('sim-licitacoes');
    expect(sim.questionIds.length).toBe(2);
    expect(dispatchedEvents).toContain('SimulationCreatedEvent');

    // 2. UC-13: Start attempt
    const attempt = await attemptService.startAttempt('sim-licitacoes', 'att-01');
    expect(attempt.status).toBe('in_progress');
    expect(attempt.snapshots.length).toBe(2);
    expect(attempt.totalQuestions).toBe(2);
    expect(dispatchedEvents).toContain('AttemptStartedEvent');

    // Invariant A-02: Concurrent attempt start is blocked!
    await expect(
      attemptService.startAttempt('sim-licitacoes', 'att-02')
    ).rejects.toThrow(InvariantViolationException);

    // 3. UC-15: Pause and Resume
    const paused = await attemptService.pauseAttempt('att-01');
    expect(paused.status).toBe('paused');

    const resumed = await attemptService.resumeAttempt('att-01');
    expect(resumed.status).toBe('in_progress');

    // 4. UC-14: Submit answers
    // q-lic-01 correct ('opt-c')
    await attemptService.submitAnswer(
      'att-01',
      'q-lic-01',
      { kind: 'single_choice', selectedOptionId: 'opt-c' },
      30
    );
    // q-lic-02 incorrect ('opt-a')
    await attemptService.submitAnswer(
      'att-01',
      'q-lic-02',
      { kind: 'single_choice', selectedOptionId: 'opt-a' },
      25
    );

    // 5. UC-16: Finish attempt
    const finished = await attemptService.finishAttempt('att-01', 55);
    expect(finished.status).toBe('finished');
    expect(finished.correctCount).toBe(1);
    expect(finished.scorePercentage).toBe(50.0);
    expect(finished.elapsedSeconds).toBe(55);
    expect(dispatchedEvents).toContain('AttemptFinishedEvent');

    // 6. UC-18: Post-completion teacher amendment
    const amended = await attemptService.amendAnswerScore(
      'att-01',
      'q-lic-02',
      true,
      1.0,
      'Anulação administrativa da questão pelo colegiado.'
    );
    expect(amended.revisions.length).toBe(1);
    expect(amended.revisions[0].previousIsCorrect).toBe(false);
    expect(amended.revisions[0].newIsCorrect).toBe(true);
    expect(amended.scorePercentage).toBe(100.0);
    expect(dispatchedEvents).toContain('AttemptScoreAmendedEvent');

    // 7. UC-19: Start second attempt and compare
    const attempt2 = await attemptService.startAttempt('sim-licitacoes', 'att-02');
    expect(attempt2.status).toBe('in_progress');
    await attemptService.submitAnswer(
      'att-02',
      'q-lic-01',
      { kind: 'single_choice', selectedOptionId: 'opt-c' },
      20
    );
    await attemptService.submitAnswer(
      'att-02',
      'q-lic-02',
      { kind: 'single_choice', selectedOptionId: 'opt-b' },
      20
    );
    await attemptService.finishAttempt('att-02', 40);

    const comparison = await attemptService.compareAttempts('att-01', 'att-02');
    expect(comparison.baselineAttemptId).toBe('att-01');
    expect(comparison.targetAttemptId).toBe('att-02');
    expect(comparison.targetScorePercentage).toBe(100.0);
    expect(comparison.elapsedSecondsDelta).toBe(-15);
  });

  it('rejects starting an attempt on a trashed simulation (S-06)', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
    ]);

    const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);

    const q = makeQuestion('q-trashed-test');
    await questionRepo.save(q);

    await simService.createManualSimulation({
      id: 'sim-trashed-check',
      title: 'Simulation to trash',
      questionIds: ['q-trashed-test'],
    });

    await simService.deleteSimulation('sim-trashed-check', 'trash-batch-1');

    await expect(
      attemptService.startAttempt('sim-trashed-check')
    ).rejects.toThrow(InvariantViolationException);

    await expect(
      attemptService.startAttempt('sim-trashed-check')
    ).rejects.toThrow(/S-06/);
  });

  it('creates criteria simulation with retained questions and successfully starts attempt', async () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const attemptRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      simulationRepo,
      attemptRepo,
    ]);

    const simService = new SimulationApplicationService(simulationRepo, questionRepo, uow);
    const attemptService = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);

    const q1 = makeQuestion('q-crit-1');
    const q2 = makeQuestion('q-crit-2');
    await questionRepo.save(q1);
    await questionRepo.save(q2);

    const sim = await simService.createCriteriaSimulation({
      id: 'sim-crit-test',
      title: 'Criteria Simulation Test',
      criteria: {
        nodeRefs: [KnowledgeNodeRef.forDiscipline('disc-dir-adm')],
        requestedCount: 2,
      },
    });

    expect(sim.questionIds.length).toBe(2);

    const attempt = await attemptService.startAttempt('sim-crit-test', 'att-crit-start');
    expect(attempt.status).toBe('in_progress');
    expect(attempt.totalQuestions).toBe(2);
  });
});
