import { describe, expect, it } from 'vitest';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { QuestionApplicationService } from '../../../application/question/QuestionApplicationService';
import { createCoreStudyStore } from '../createCoreStudyStore';

describe('CoreStudyStore — Questions CRUD & Reclassification', () => {
  const setupStore = () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [questionRepo]);
    const questionApp = new QuestionApplicationService(questionRepo, uow);

    const store = createCoreStudyStore({
      knowledgeApp: {} as any,
      questionApp,
      simulationApp: {} as any,
      analyticsApp: {} as any,
    });

    return { store, questionApp, questionRepo };
  };

  it('createQuestion persists via QuestionApplicationService and prepends to state.questions without duplicates', async () => {
    const { store } = setupStore();

    const q1 = await store.getState().createQuestion({
      id: 'q-store-1',
      statement: 'Primeira questão',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'a',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    const q2 = await store.getState().createQuestion({
      id: 'q-store-2',
      statement: 'Segunda questão',
      difficulty: 'medium',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'b',
      classifications: [{ disciplineId: 'disc-2', isPrimary: true }],
    });

    const questions = store.getState().questions;
    expect(questions).toHaveLength(2);
    expect(questions[0].id).toBe(q2.id);
    expect(questions[1].id).toBe(q1.id);
  });

  it('moveQuestionToDiscipline updates target question in state.questions while preserving others', async () => {
    const { store } = setupStore();

    await store.getState().createQuestion({
      id: 'q-stay',
      statement: 'Questão que permanece',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'a',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    await store.getState().createQuestion({
      id: 'q-move',
      statement: 'Questão que será movida',
      difficulty: 'hard',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'b',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    const moved = await store.getState().moveQuestionToDiscipline('q-move', 'disc-2');

    expect(moved.classifications).toEqual([
      {
        disciplineId: 'disc-2',
        subjectId: null,
        subtopicId: null,
        isPrimary: true,
      },
    ]);

    const questions = store.getState().questions;
    expect(questions).toHaveLength(2);
    const updatedInStore = questions.find((q) => q.id === 'q-move');
    const untouchedInStore = questions.find((q) => q.id === 'q-stay');

    expect(updatedInStore?.classifications[0].disciplineId).toBe('disc-2');
    expect(untouchedInStore?.classifications[0].disciplineId).toBe('disc-1');
  });

  it('updateQuestion persists edits and reactively updates state.questions with incremented version', async () => {
    const { store } = setupStore();

    const created = await store.getState().createQuestion({
      id: 'q-edit-store',
      statement: 'Enunciado original',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: 'A', text: 'Opção A' },
        { id: 'B', text: 'Opção B' },
      ],
      correctOptionId: 'A',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    const updated = await store.getState().updateQuestion('q-edit-store', {
      statement: 'Enunciado atualizado',
      difficulty: 'hard',
      correctOptionId: 'B',
      explanation: 'Nova explicação',
      classifications: [{ disciplineId: 'disc-2', isPrimary: true }],
    });

    expect(updated.version).toBeGreaterThan(created.version);
    const inStore = store.getState().questions.find((q) => q.id === 'q-edit-store');
    expect(inStore?.statement).toBe('Enunciado atualizado');
    expect(inStore?.difficulty).toBe('HARD');
    expect(inStore?.correctOptionId).toBe('B');
    expect(inStore?.explanation).toBe('Nova explicação');
    expect(inStore?.classifications[0].disciplineId).toBe('disc-2');
  });
});
