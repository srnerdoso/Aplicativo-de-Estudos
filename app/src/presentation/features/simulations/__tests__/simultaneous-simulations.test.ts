import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InProcessEventBus } from '../../../../application/common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../../infrastructure/db/InMemoryUnitOfWork';
import { InMemoryQuestionRepository } from '../../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../../../../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../../../../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { SimulationApplicationService } from '../../../../application/simulation/SimulationApplicationService';
import { AttemptApplicationService } from '../../../../application/simulation/AttemptApplicationService';
import { createCoreStudyStore } from '../../../stores/createCoreStudyStore';
import { SimulationsPanel } from '../../../components/SimulationsPanel';
import { Question } from '../../../../domain/question/Question';
import { SingleChoiceContent } from '../../../../domain/question/QuestionContent';
import { ThematicClassification } from '../../../../domain/question/ThematicClassification';
import { DifficultyLevelVo } from '../../../../domain/shared/DifficultyLevel';
import { KnowledgeNodeRef } from '../../../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../../../domain/shared/DomainException';

function makeSync(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-1', new Date().toISOString());
}

function makeQuestion(id: string, disciplineId: string, correctOptionId = 'opt-a'): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: `Option A (${id})` },
      { id: 'opt-b', text: `Option B (${id})` },
      { id: 'opt-c', text: `Option C (${id})` },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId,
    subjectId: `subj-${disciplineId}`,
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Enunciado original da questão ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty: DifficultyLevelVo.medium(),
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Explicação',
    tags: ['test'],
    syncMetadata: makeSync(),
  });
}

function createTestHarness() {
  const eventBus = new InProcessEventBus();
  const questionRepo = new InMemoryQuestionRepository();
  const simulationRepo = new InMemorySimulationRepository();
  const attemptRepo = new InMemoryAttemptRepository();
  const uow = new InMemoryUnitOfWork(eventBus, [
    questionRepo,
    simulationRepo,
    attemptRepo,
  ]);

  const simulationApp = new SimulationApplicationService(simulationRepo, questionRepo, uow);
  const attemptApp = new AttemptApplicationService(attemptRepo, simulationRepo, questionRepo, uow);

  const store = createCoreStudyStore({
    knowledgeApp: {
      listDisciplines: async () => [],
      createDiscipline: async (d: any) => d,
    } as any,
    questionApp: {
      listQuestions: async () => [],
    } as any,
    simulationApp,
    attemptApp,
    analyticsApp: {
      listWeakPoints: async () => [],
      getDashboardSummary: async () => null,
    } as any,
  });

  return { questionRepo, simulationRepo, attemptRepo, simulationApp, attemptApp, store };
}

describe('Issue #24 — Simulation Creation & Simultaneous Attempts (BC-02)', () => {
  it('enforces S-01, S-02, S-04, S-05 invariants on simulation creation', async () => {
    const { questionRepo, store } = createTestHarness();
    const q1 = makeQuestion('q-inv-1', 'disc-1');
    await questionRepo.save(q1);

    // S-01: Empty title
    await expect(
      store.getState().createSimulation({
        title: '   ',
        mode: 'manual',
        questionIds: ['q-inv-1'],
      })
    ).rejects.toThrow(InvariantViolationException);

    // S-02: Manual simulation with 0 questions
    await expect(
      store.getState().createSimulation({
        title: 'Manual Vazio',
        mode: 'manual',
        questionIds: [],
      })
    ).rejects.toThrow(/S-02/);

    // S-04: Non-positive timeLimitSeconds
    await expect(
      store.getState().createSimulation({
        title: 'Tempo Inválido',
        mode: 'manual',
        questionIds: ['q-inv-1'],
        timeLimitSeconds: 0,
      })
    ).rejects.toThrow(/S-04/);

    // S-05: Criteria simulation matching no questions
    await expect(
      store.getState().createSimulation({
        title: 'Critério Sem Questões',
        mode: 'criteria',
        criteria: {
          nodeRefs: [KnowledgeNodeRef.forDiscipline('disc-inexistente')],
          requestedCount: 3,
        },
      })
    ).rejects.toThrow(/S-05/);
  });

  it('creates manual and criteria simulations via store with correctionTiming', async () => {
    const { questionRepo, store } = createTestHarness();
    await questionRepo.save(makeQuestion('q-1', 'disc-const'));
    await questionRepo.save(makeQuestion('q-2', 'disc-const'));

    const manualSim = await store.getState().createSimulation({
      id: 'sim-manual-1',
      title: 'Simulado Manual Constitucional',
      mode: 'manual',
      questionIds: ['q-1', 'q-2'],
      correctionTiming: 'after_each_question',
      timeLimitSeconds: 1200,
    });

    const criteriaSim = await store.getState().createSimulation({
      id: 'sim-criteria-1',
      title: 'Simulado Critérios Constitucional',
      mode: 'criteria',
      criteria: {
        nodeRefs: [KnowledgeNodeRef.forDiscipline('disc-const')],
        requestedCount: 2,
      },
      correctionTiming: 'on_finish',
    });

    expect(manualSim.correctionTiming).toBe('after_each_question');
    expect(criteriaSim.correctionTiming).toBe('on_finish');
    expect(store.getState().simulations).toHaveLength(2);
  });

  it('supports multiple simultaneous attempts (in_progress + paused) and switches without losing answers', async () => {
    const { questionRepo, attemptApp, store } = createTestHarness();
    await questionRepo.save(makeQuestion('q-a1', 'disc-a', 'opt-a'));
    await questionRepo.save(makeQuestion('q-b1', 'disc-b', 'opt-b'));

    const simA = await store.getState().createSimulation({
      id: 'sim-a',
      title: 'Simulado A',
      mode: 'manual',
      questionIds: ['q-a1'],
    });
    const simB = await store.getState().createSimulation({
      id: 'sim-b',
      title: 'Simulado B',
      mode: 'manual',
      questionIds: ['q-b1'],
    });

    // 1. Start attempt on Sim A and submit answer
    await store.getState().startAttempt(simA.id, 'att-a');
    await store.getState().submitAnswer('q-a1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 15);

    // Direct start on AttemptApplicationService while att-a is in_progress still enforces A-02
    await expect(attemptApp.startAttempt(simB.id, 'att-b-blocked')).rejects.toThrow(/A-02/);

    // 2. Start attempt on Sim B via store -> automatically pauses att-a and starts att-b
    await store.getState().startAttempt(simB.id, 'att-b');
    await store.getState().submitAnswer('q-b1', { kind: 'single_choice', selectedOptionId: 'opt-c' }, 20);

    expect(store.getState().activeAttempt?.id).toBe('att-b');
    expect(store.getState().activeAttempt?.status).toBe('in_progress');
    expect(store.getState().activeAttempts).toHaveLength(2);

    const pausedA = store.getState().activeAttempts.find((a) => a.id === 'att-a');
    expect(pausedA?.status).toBe('paused');

    // 3. Switch back to att-a -> att-b is paused, att-a is resumed with its answer intact
    await store.getState().switchActiveAttempt('att-a');
    const activeAfterSwitch = store.getState().activeAttempt;
    expect(activeAfterSwitch?.id).toBe('att-a');
    expect(activeAfterSwitch?.status).toBe('in_progress');
    expect(activeAfterSwitch?.responses.get('q-a1')?.submittedAnswer).toEqual({
      kind: 'single_choice',
      selectedOptionId: 'opt-a',
    });

    // 4. Switch back to att-b -> att-b's answer is also intact
    await store.getState().switchActiveAttempt('att-b');
    const activeB = store.getState().activeAttempt;
    expect(activeB?.id).toBe('att-b');
    expect(activeB?.status).toBe('in_progress');
    expect(activeB?.responses.get('q-b1')?.submittedAnswer).toEqual({
      kind: 'single_choice',
      selectedOptionId: 'opt-c',
    });
  });

  it('preserves immutable QuestionSnapshot (Guardrail 4) across simultaneous attempts', async () => {
    const { questionRepo, store } = createTestHarness();
    const q = makeQuestion('q-snap-1', 'disc-snap', 'opt-a');
    await questionRepo.save(q);

    const sim = await store.getState().createSimulation({
      id: 'sim-snap',
      title: 'Simulado Snapshot',
      mode: 'manual',
      questionIds: ['q-snap-1'],
    });

    await store.getState().startAttempt(sim.id, 'att-snap-1');
    const originalStatement = store.getState().activeAttempt?.snapshots[0].statement;
    expect(originalStatement).toBe('Enunciado original da questão q-snap-1');

    // Mutate question in repository after attempt started
    const updatedQ = Question.createPublished({
      id: 'q-snap-1',
      statement: 'Enunciado ALTERADO após início do simulado',
      statementFormat: 'PLAIN_TEXT',
      content: new SingleChoiceContent(
        [
          { id: 'opt-a', text: 'New A' },
          { id: 'opt-b', text: 'New B' },
        ],
        'opt-b'
      ),
      difficulty: DifficultyLevelVo.hard(),
      classifications: [
        new ThematicClassification({
          disciplineId: 'disc-snap',
          subjectId: 'subj-disc-snap',
          subtopicId: null,
          isPrimary: true,
        }),
      ],
      originKind: 'manual',
      explanation: 'Nova explicação',
      tags: ['updated'],
      syncMetadata: makeSync(),
    });
    await questionRepo.save(updatedQ);

    // Start second simultaneous attempt (gets new snapshot), while first keeps original snapshot
    await store.getState().startAttempt(sim.id, 'att-snap-2');
    expect(store.getState().activeAttempt?.snapshots[0].statement).toBe(
      'Enunciado ALTERADO após início do simulado'
    );

    await store.getState().switchActiveAttempt('att-snap-1');
    expect(store.getState().activeAttempt?.snapshots[0].statement).toBe(
      'Enunciado original da questão q-snap-1'
    );
  });

  it('renders SimulationsPanel with creation form and simultaneous attempts switcher', async () => {
    const { questionRepo, store } = createTestHarness();
    await questionRepo.save(makeQuestion('q-ui-1', 'disc-ui'));

    const sim = await store.getState().createSimulation({
      id: 'sim-ui-1',
      title: 'Simulado UI Teste',
      mode: 'manual',
      questionIds: ['q-ui-1'],
    });
    await store.getState().startAttempt(sim.id, 'att-ui-1');

    const html = renderToStaticMarkup(
      createElement(SimulationsPanel, {
        simulations: store.getState().simulations,
        activeAttempt: store.getState().activeAttempt,
        activeAttempts: store.getState().activeAttempts,
        disciplines: [],
        questions: [],
        onCreateSimulation: (input) => store.getState().createSimulation(input),
        onStartAttempt: (simId) => store.getState().startAttempt(simId),
        onSwitchAttempt: (attId) => store.getState().switchActiveAttempt(attId),
      })
    );

    expect(html).toContain('Criar Novo Simulado');
    expect(html).toContain('Tentativas Simultâneas (1)');
    expect(html).toContain('Simulado UI Teste');
    expect(html).toContain('Iniciar Tentativa');
  });
});
