import { describe, it, expect, vi } from 'vitest';
import { SimulationApplicationService } from '../SimulationApplicationService';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { SqliteSimulationRepository } from '../../../infrastructure/repositories/simulation/SqliteSimulationRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { Question } from '../../../domain/question/Question';
import { TrueFalseContent } from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { DifficultyLevelVo } from '../../../domain/shared/DifficultyLevel';
import { createCoreStudyStore } from '../../../presentation/stores/createCoreStudyStore';

function makePublishedQuestion(id: string, disciplineId: string): Question {
  const q = Question.createDraft({
    id,
    statement: `Enunciado da questão ${id}`,
    content: new TrueFalseContent([{ id: 'tf-1', statement: 'Afirmativa', isTrue: true }]),
    difficulty: new DifficultyLevelVo({ level: 'MEDIUM', weight: 1.5 }),
    classifications: [
      new ThematicClassification({ disciplineId, subjectId: null, subtopicId: null, isPrimary: true }),
    ],
    explanation: 'Explicação',
    syncMetadata: SyncMetadata.createInitial(
      `2026-04-01T10:00:00.000Z-0000-${id}`,
      `hash-${id}`
    ),
  });
  q.publish(
    [new ThematicClassification({ disciplineId, subjectId: null, subtopicId: null, isPrimary: true })],
    q.syncMetadata.advance(`2026-04-01T10:01:00.000Z-0000-${id}`, `hash-pub-${id}`)
  );
  return q;
}

describe('SimulationApplicationService.updateSimulation (Issue #47)', () => {
  it('updates a manual simulation under UnitOfWork, validates Q-11, persists and dispatches SimulationUpdatedEvent', async () => {
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const eventBus = new InProcessEventBus();
    const dispatched: string[] = [];
    eventBus.subscribe('SimulationUpdatedEvent', (evt) => {
      dispatched.push(evt.eventName);
    });
    const uow = new InMemoryUnitOfWork(eventBus, [simRepo, qRepo]);
    const service = new SimulationApplicationService(simRepo, qRepo, uow);

    await qRepo.save(makePublishedQuestion('q-1', 'disc-1'));
    await qRepo.save(makePublishedQuestion('q-2', 'disc-1'));
    const draft = Question.createDraft({
      id: 'q-draft',
      statement: 'Rascunho',
      content: new TrueFalseContent([{ id: 'tf-draft', statement: 'Afirmativa', isTrue: false }]),
      difficulty: new DifficultyLevelVo({ level: 'EASY', weight: 1 }),
      classifications: [
        new ThematicClassification({ disciplineId: 'disc-1', subjectId: null, subtopicId: null, isPrimary: true }),
      ],
      explanation: 'Exp',
      syncMetadata: SyncMetadata.createInitial('2026-04-01T10:00:00.000Z-0000-draft', 'h-draft'),
    });
    await qRepo.save(draft);

    const created = await service.createManualSimulation({
      id: 'sim-1',
      title: 'Simulado Original',
      questionIds: ['q-1'],
      correctionTiming: 'on_finish',
      timeLimitSeconds: 600,
    });

    // Rejects draft question (Q-11) and rolls back without dispatching event
    await expect(
      service.updateSimulation(created.id, {
        title: 'Tentativa Inválida',
        questionIds: ['q-draft'],
      })
    ).rejects.toThrow();
    expect(dispatched).toHaveLength(0);

    // Valid update
    const updated = await service.updateSimulation(created.id, {
      title: 'Simulado Editado',
      questionIds: ['q-1', 'q-2'],
      correctionTiming: 'after_each_question',
      timeLimitSeconds: 900,
    });

    expect(updated.title).toBe('Simulado Editado');
    expect(updated.questionIds).toEqual(['q-1', 'q-2']);
    expect(updated.correctionTiming).toBe('after_each_question');
    expect(updated.timeLimitSeconds).toBe(900);
    expect(dispatched).toEqual(['SimulationUpdatedEvent']);

    const fetched = await service.getSimulation(created.id);
    expect(fetched?.title).toBe('Simulado Editado');
    expect(fetched?.questionIds).toEqual(['q-1', 'q-2']);
  });

  it('re-evaluates QuestionSelectionService when updating to criteria mode', async () => {
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus, [simRepo, qRepo]);
    const service = new SimulationApplicationService(simRepo, qRepo, uow);

    await qRepo.save(makePublishedQuestion('q-1', 'disc-1'));
    await qRepo.save(makePublishedQuestion('q-2', 'disc-2'));

    const created = await service.createManualSimulation({
      id: 'sim-2',
      title: 'Manual',
      questionIds: ['q-1'],
    });

    const updated = await service.updateSimulation(created.id, {
      title: 'Critérios Disc 2',
      mode: 'criteria',
      criteria: {
        nodeRefs: [KnowledgeNodeRef.forDiscipline('disc-2')],
        requestedCount: 3,
      },
      timeLimitSeconds: null,
    });

    expect(updated.mode).toBe('criteria');
    expect(updated.questionIds).toEqual(['q-2']);
    expect(updated.criteria?.requestedCount).toBe(3);
  });

  it('rejects updating trashed or non-existent simulation', async () => {
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(new InProcessEventBus(), [simRepo, qRepo]);
    const service = new SimulationApplicationService(simRepo, qRepo, uow);

    await qRepo.save(makePublishedQuestion('q-1', 'disc-1'));
    const created = await service.createManualSimulation({
      id: 'sim-3',
      title: 'Para Lixeira',
      questionIds: ['q-1'],
    });
    await service.deleteSimulation(created.id);

    await expect(
      service.updateSimulation(created.id, { title: 'Nao Pode' })
    ).rejects.toThrow();

    await expect(
      service.updateSimulation('sim-missing', { title: 'Nao Existe' })
    ).rejects.toThrow(/not found/i);
  });

  it('persists updated simulation via SqliteSimulationRepository upsert', async () => {
    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const mockConn = {
      execute: vi.fn(async (sql: string, params: unknown[] = []) => {
        executed.push({ sql, params });
        return { rowsAffected: 1 };
      }),
      query: vi.fn(async () => []),
      beginTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
    };
    const sqliteRepo = new SqliteSimulationRepository(mockConn as any);
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(new InProcessEventBus(), [qRepo]);
    const simRepoMem = new InMemorySimulationRepository();
    const service = new SimulationApplicationService(simRepoMem, qRepo, uow);

    await qRepo.save(makePublishedQuestion('q-1', 'disc-1'));
    await service.createManualSimulation({
      id: 'sim-sql',
      title: 'Inicial SQL',
      questionIds: ['q-1'],
    });
    await service.updateSimulation('sim-sql', {
      title: 'Atualizado SQL',
      timeLimitSeconds: 1800,
    });

    const updatedEntity = await simRepoMem.findById('sim-sql');
    expect(updatedEntity).not.toBeNull();
    await sqliteRepo.save(updatedEntity!);

    expect(mockConn.execute).toHaveBeenCalledTimes(1);
    expect(executed[0].sql).toContain('ON CONFLICT(id) DO UPDATE SET');
    expect(executed[0].params[1]).toBe('Atualizado SQL');
    expect(executed[0].params[6]).toBe(1800);
  });

  it('exposes updateSimulation in createCoreStudyStore and updates simulations slice', async () => {
    const simRepo = new InMemorySimulationRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(new InProcessEventBus(), [simRepo, qRepo]);
    const simulationApp = new SimulationApplicationService(simRepo, qRepo, uow);

    await qRepo.save(makePublishedQuestion('q-1', 'disc-1'));
    await qRepo.save(makePublishedQuestion('q-2', 'disc-1'));

    const store = createCoreStudyStore({
      knowledgeApp: {} as any,
      questionApp: {} as any,
      simulationApp,
      analyticsApp: {} as any,
    });

    const created = await store.getState().createSimulation({
      id: 'sim-store',
      title: 'Store Inicial',
      mode: 'manual',
      questionIds: ['q-1'],
    });
    expect(store.getState().simulations).toHaveLength(1);

    const updated = await store.getState().updateSimulation(created.id, {
      title: 'Store Atualizado',
      questionIds: ['q-1', 'q-2'],
      correctionTiming: 'after_each_question',
    });

    expect(updated.title).toBe('Store Atualizado');
    expect(store.getState().simulations).toHaveLength(1);
    expect(store.getState().simulations[0].title).toBe('Store Atualizado');
    expect(store.getState().simulations[0].questionIds).toEqual(['q-1', 'q-2']);
  });
});
