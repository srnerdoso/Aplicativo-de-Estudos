import { describe, expect, it, vi } from 'vitest';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { DifficultyLevelVo } from '../../../domain/shared/DifficultyLevel';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { Question } from '../../../domain/question/Question';
import { SingleChoiceContent } from '../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../domain/question/ThematicClassification';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryKnowledgeRepository } from '../../../infrastructure/repositories/InMemoryKnowledgeRepository';
import { Discipline } from '../../../domain/knowledge/Discipline';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { ApproveStagedSimulationUseCase } from '../ApproveStagedSimulationUseCase';

function createExistingQuestion(id: string, disciplineId: string): Question {
  return Question.createPublished({
    id,
    statement: 'Questão já existente no banco',
    difficulty: DifficultyLevelVo.from('medium'),
    content: new SingleChoiceContent(
      [
        { id: 'a', text: 'Opção A' },
        { id: 'b', text: 'Opção B' },
      ],
      'a',
    ),
    classifications: [
      new ThematicClassification({
        disciplineId,
        subjectId: null,
        subtopicId: null,
        isPrimary: true,
      }),
    ],
    originKind: 'manual',
    syncMetadata: SyncMetadata.createInitial('2026-11-22T10:00:00.000Z#0001#dev', 'hash-q'),
  });
}

describe('ApproveStagedSimulationUseCase — Atomic Simulation + New Questions (Issue #29)', () => {
  it('atomically creates published ai_staged questions and simulation in a single UnitOfWork', async () => {
    const bus = new InProcessEventBus();
    const publishSpy = vi.spyOn(bus, 'publish');

    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const disciplineRepo = new InMemoryKnowledgeRepository();
    const uow = new InMemoryUnitOfWork(bus, [questionRepo, simulationRepo, disciplineRepo]);
    const executeSpy = vi.spyOn(uow, 'execute');
    const clock = new HybridLogicalClock('device-atomic');

    await disciplineRepo.save(
      Discipline.create({
        id: 'disc-1',
        name: 'Direito Constitucional',
        syncMetadata: SyncMetadata.createInitial(clock.now().toString(), 'hash-disc-1'),
      }),
    );

    const existing = createExistingQuestion('q-existing', 'disc-1');
    await questionRepo.save(existing);

    const useCase = new ApproveStagedSimulationUseCase(
      uow,
      questionRepo,
      simulationRepo,
      disciplineRepo,
      clock,
    );

    const result = await useCase.execute({
      title: 'Simulado Misto Atômico',
      questionIds: ['q-existing'],
      newQuestions: [
        {
          statement: 'Nova questão 1',
          kind: 'single_choice',
          difficulty: 'easy',
          options: [
            { id: 'a', text: 'Correta 1' },
            { id: 'b', text: 'Errada 1' },
          ],
          correctOptionId: 'a',
        },
        {
          statement: 'Nova questão 2',
          kind: 'single_choice',
          difficulty: 'hard',
          disciplineId: 'disc-1',
          options: [
            { id: 'a', text: 'Errada 2' },
            { id: 'b', text: 'Correta 2' },
          ],
          correctOptionId: 'b',
        },
      ],
    });

    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(result.createdQuestionIds).toHaveLength(2);

    for (const qId of result.createdQuestionIds) {
      const savedQ = await questionRepo.findById(qId);
      expect(savedQ).not.toBeNull();
      expect(savedQ!.status).toBe('ACTIVE');
      expect(savedQ!.isDraft).toBe(false);
      expect(savedQ!.originKind).toBe('ai_staged');
      expect(savedQ!.classifications.length).toBeGreaterThan(0);
    }

    const sim = await simulationRepo.findById(result.simulationId);
    expect(sim).not.toBeNull();
    expect(sim!.fixedQuestionIds).toEqual(['q-existing', ...result.createdQuestionIds]);
    expect(publishSpy).toHaveBeenCalled();
  });

  it('rolls back all questions and simulation and dispatches zero events when 2nd question or simulation fails', async () => {
    const bus = new InProcessEventBus();
    const publishSpy = vi.spyOn(bus, 'publish');

    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const disciplineRepo = new InMemoryKnowledgeRepository();
    const uow = new InMemoryUnitOfWork(bus, [questionRepo, simulationRepo, disciplineRepo]);
    const clock = new HybridLogicalClock('device-rollback');

    await disciplineRepo.save(
      Discipline.create({
        id: 'disc-1',
        name: 'Direito Constitucional',
        syncMetadata: SyncMetadata.createInitial(clock.now().toString(), 'hash-disc-1'),
      }),
    );

    const useCase = new ApproveStagedSimulationUseCase(
      uow,
      questionRepo,
      simulationRepo,
      disciplineRepo,
      clock,
    );

    // 2nd question has invalid correctOptionId (Q-09 / Q-02)
    await expect(
      useCase.execute({
        title: 'Simulado que deve falhar',
        newQuestions: [
          {
            statement: 'Questão 1 válida',
            kind: 'single_choice',
            difficulty: 'easy',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correctOptionId: 'a',
          },
          {
            statement: 'Questão 2 inválida',
            kind: 'single_choice',
            difficulty: 'easy',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correctOptionId: 'z',
          },
        ],
      }),
    ).rejects.toThrowError(InvariantViolationException);

    expect(await questionRepo.countByFilter()).toBe(0);
    expect(await simulationRepo.listAll()).toHaveLength(0);
    expect(publishSpy).not.toHaveBeenCalled();

    // Simulation title empty (S-01)
    await expect(
      useCase.execute({
        title: '   ',
        newQuestions: [
          {
            statement: 'Questão 1 válida',
            kind: 'single_choice',
            difficulty: 'easy',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correctOptionId: 'a',
          },
        ],
      }),
    ).rejects.toThrowError(InvariantViolationException);

    expect(await questionRepo.countByFilter()).toBe(0);
    expect(await simulationRepo.listAll()).toHaveLength(0);
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('auto-creates proposedDiscipline atomically when no disciplines exist and dispatches events post-commit (Issue #38)', async () => {
    const bus = new InProcessEventBus();
    const publishedNames: string[] = [];
    bus.subscribe('DisciplineCreated', (evt) => {
      publishedNames.push(evt.eventName);
    });
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const disciplineRepo = new InMemoryKnowledgeRepository();
    const uow = new InMemoryUnitOfWork(bus, [questionRepo, simulationRepo, disciplineRepo]);
    const clock = new HybridLogicalClock('device-autocreate');

    const useCase = new ApproveStagedSimulationUseCase(
      uow,
      questionRepo,
      simulationRepo,
      disciplineRepo,
      clock,
    );

    const result = await useCase.execute({
      title: 'Simulado Direito Administrativo',
      proposedDiscipline: { name: 'Direito Administrativo' },
      newQuestions: [
        {
          statement: 'Questão sem disciplineId',
          kind: 'single_choice',
          difficulty: 'medium',
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          correctOptionId: 'a',
        },
      ],
    });

    expect(result.createdDisciplineId).toBeTruthy();
    expect(result.createdDisciplineName).toBe('Direito Administrativo');
    expect(result.createdQuestionIds).toHaveLength(1);
    const savedDisciplines = await disciplineRepo.listAll(false);
    expect(savedDisciplines).toHaveLength(1);
    expect(savedDisciplines[0].name).toBe('Direito Administrativo');
    expect(publishedNames).toContain('DisciplineCreated');
  });

  it('reuses existing active discipline with same case-insensitive name (K-02) without duplicating (Issue #38)', async () => {
    const bus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const disciplineRepo = new InMemoryKnowledgeRepository();
    const uow = new InMemoryUnitOfWork(bus, [questionRepo, simulationRepo, disciplineRepo]);
    const clock = new HybridLogicalClock('device-reuse');

    await disciplineRepo.save(
      Discipline.create({
        id: 'disc-existing',
        name: 'Direito Administrativo',
        syncMetadata: SyncMetadata.createInitial(clock.now().toString(), 'hash-disc-existing'),
      }),
    );

    const useCase = new ApproveStagedSimulationUseCase(
      uow,
      questionRepo,
      simulationRepo,
      disciplineRepo,
      clock,
    );

    const result = await useCase.execute({
      title: 'Simulado Reuso',
      proposedDiscipline: { name: '  direito administrativo  ' },
      newQuestions: [
        {
          statement: 'Questão reutilizando disciplina',
          kind: 'single_choice',
          difficulty: 'easy',
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          correctOptionId: 'a',
        },
      ],
    });

    expect(result.createdDisciplineId).toBeUndefined();
    const savedDisciplines = await disciplineRepo.listAll(false);
    expect(savedDisciplines).toHaveLength(1);
    const savedQ = await questionRepo.findById(result.createdQuestionIds[0]);
    expect(savedQ?.classifications[0].disciplineId).toBe('disc-existing');
  });

  it('falls back to creating Geral and rolls back discipline + events on mid-tx failure (Issue #38)', async () => {
    const bus = new InProcessEventBus();
    const publishSpy = vi.spyOn(bus, 'publish');
    const questionRepo = new InMemoryQuestionRepository();
    const simulationRepo = new InMemorySimulationRepository();
    const disciplineRepo = new InMemoryKnowledgeRepository();
    const uow = new InMemoryUnitOfWork(bus, [questionRepo, simulationRepo, disciplineRepo]);
    const clock = new HybridLogicalClock('device-fallback-rollback');

    const useCase = new ApproveStagedSimulationUseCase(
      uow,
      questionRepo,
      simulationRepo,
      disciplineRepo,
      clock,
    );

    // Failure mid-tx (empty simulation title) must roll back auto-created discipline
    await expect(
      useCase.execute({
        title: '   ',
        newQuestions: [
          {
            statement: 'Questão válida mas simulado inválido',
            kind: 'single_choice',
            difficulty: 'easy',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correctOptionId: 'a',
          },
        ],
      }),
    ).rejects.toThrowError(InvariantViolationException);

    expect(await disciplineRepo.listAll(false)).toHaveLength(0);
    expect(await questionRepo.countByFilter()).toBe(0);
    expect(await simulationRepo.listAll()).toHaveLength(0);
    expect(publishSpy).not.toHaveBeenCalled();

    // Valid execution without proposedDiscipline creates "Geral"
    const ok = await useCase.execute({
      title: 'Simulado Fallback Geral',
      newQuestions: [
        {
          statement: 'Questão sem disciplina',
          kind: 'single_choice',
          difficulty: 'easy',
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          correctOptionId: 'a',
        },
      ],
    });
    expect(ok.createdDisciplineName).toBe('Geral');
    expect(await disciplineRepo.listAll(false)).toHaveLength(1);
  });

  it('does not persist questions or simulation when staged operation is rejected (AI-05)', async () => {
    const root = createTestingCompositionRoot();
    await root.knowledgeApp.createDiscipline({ id: 'disc-1', name: 'Direito Constitucional' });
    await root.aiApp.startConversation('conv-reject', 'Teste rejeição');

    await root.aiApp.generateSimulationDraft({
      conversationId: 'conv-reject',
      operationId: 'op-sim-reject',
      summary: 'Simulado com questões inéditas',
      simulationDataJson: JSON.stringify({
        title: 'Simulado Rejeitado',
        newQuestions: [
          {
            statement: 'Questão rejeitada',
            kind: 'single_choice',
            difficulty: 'easy',
            disciplineId: 'disc-1',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            correctOptionId: 'a',
          },
        ],
      }),
    });

    await root.aiApp.resolveStagedOperation('conv-reject', 'op-sim-reject', 'rejected');

    const questions = await root.questionApp.queryQuestions();
    const simulations = await root.simulationApp.listSimulations();
    expect(questions.totalCount).toBe(0);
    expect(simulations).toHaveLength(0);
  });
});
