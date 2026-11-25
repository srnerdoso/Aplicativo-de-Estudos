import { describe, expect, it } from 'vitest';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { DifficultyLevelVo } from '../../../domain/shared/DifficultyLevel';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { Question } from '../../../domain/question/Question';
import { SingleChoiceContent } from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { AttemptApplicationService } from '../AttemptApplicationService';
import { SimulationApplicationService } from '../SimulationApplicationService';

const sync = SyncMetadata.createInitial('hlc-1', 'hash-1');

function createPublishedQuestion(id: string, disciplineId: string, subjectId: string): Question {
  return Question.createPublished({
    id,
    statement: `Question ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content: new SingleChoiceContent(
      [
        { id: 'opt-a', text: 'A' },
        { id: 'opt-b', text: 'B' },
      ],
      'opt-a'
    ),
    difficulty: DifficultyLevelVo.medium(),
    classifications: [
      new ThematicClassification({
        disciplineId,
        subjectId,
        subtopicId: null,
        isPrimary: true,
      }),
    ],
    originKind: 'manual',
    syncMetadata: sync,
  });
}

describe('BC-02 Application Use Cases (History Selection & Trash Cascade)', () => {
  it('passes attempt history to QuestionSelectionService for onlyUnanswered and previouslyWrong (UC-12)', async () => {
    const bus = new InProcessEventBus();
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const attRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(bus, [qRepo, simRepo, attRepo]);

    const q1 = createPublishedQuestion('q-1', 'disc-1', 'sub-1');
    const q2 = createPublishedQuestion('q-2', 'disc-1', 'sub-1');
    const q3 = createPublishedQuestion('q-3', 'disc-1', 'sub-1');
    await qRepo.save(q1);
    await qRepo.save(q2);
    await qRepo.save(q3);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow, attRepo);
    const attService = new AttemptApplicationService(attRepo, simRepo, qRepo, uow);

    // Run a manual simulation with q-1 (correct) and q-2 (wrong)
    const manualSim = await simService.createManualSimulation({
      id: 'sim-manual',
      title: 'Manual Baseline',
      questionIds: ['q-1', 'q-2'],
    });
    const att = await attService.startAttempt(manualSim.id, 'att-1');
    await attService.submitAnswer(att.id, 'q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
    await attService.submitAnswer(att.id, 'q-2', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 10);
    await attService.finishAttempt(att.id, 20);

    // onlyUnanswered should select only q-3
    const unansweredSim = await simService.createCriteriaSimulation({
      id: 'sim-unanswered',
      title: 'Unanswered Only',
      criteria: {
        nodeRefs: [],
        requestedCount: 5,
        onlyUnanswered: true,
        randomize: false,
      },
    });
    expect(unansweredSim.questionIds).toEqual(['q-3']);

    // previouslyWrong should select only q-2
    const wrongSim = await simService.createCriteriaSimulation({
      id: 'sim-wrong',
      title: 'Previously Wrong Only',
      criteria: {
        nodeRefs: [],
        requestedCount: 5,
        previouslyWrong: true,
        randomize: false,
      },
    });
    expect(wrongSim.questionIds).toEqual(['q-2']);
  });

  it('cascades TrashBatchId to active attempts on deleteSimulation and restores them on restoreSimulation (S-06, DS-06)', async () => {
    const bus = new InProcessEventBus();
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const attRepo = new InMemoryAttemptRepository();
    const uow = new InMemoryUnitOfWork(bus, [qRepo, simRepo, attRepo]);

    const q1 = createPublishedQuestion('q-1', 'disc-1', 'sub-1');
    await qRepo.save(q1);

    const simService = new SimulationApplicationService(simRepo, qRepo, uow, attRepo);
    const attService = new AttemptApplicationService(attRepo, simRepo, qRepo, uow);

    const sim = await simService.createManualSimulation({
      id: 'sim-cascade',
      title: 'Cascade Sim',
      questionIds: ['q-1'],
    });
    const att = await attService.startAttempt(sim.id, 'att-cascade-1');
    await attService.finishAttempt(att.id, 10);

    await simService.deleteSimulation(sim.id, 'batch-sim-99');

    const trashedSim = await simRepo.findById(sim.id);
    const trashedAtt = await attRepo.findById(att.id);
    expect(trashedSim?.lifecycle.status).toBe('trashed');
    expect(trashedAtt?.lifecycle.status).toBe('trashed');
    expect(trashedAtt?.lifecycle.trashBatchId).toBe('batch-sim-99');

    await simService.restoreSimulation(sim.id);
    const restoredSim = await simRepo.findById(sim.id);
    const restoredAtt = await attRepo.findById(att.id);
    expect(restoredSim?.lifecycle.status).toBe('active');
    expect(restoredAtt?.lifecycle.status).toBe('active');
  });
});
