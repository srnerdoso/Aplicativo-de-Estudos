import { describe, it, expect } from 'vitest';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { QuestionApplicationService } from '../QuestionApplicationService';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

describe('Issue #40: Full Question Editing (UC-08 / UC-10)', () => {
  const createHarness = () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [questionRepo]);
    const service = new QuestionApplicationService(questionRepo, uow);
    return { service, questionRepo, eventBus };
  };

  it('edits statement, options, correctOptionId, difficulty, explanation, and classifications while preserving id and bumping version monotonically (Q-07)', async () => {
    const { service } = createHarness();

    const created = await service.createQuestion({
      id: 'q-edit-1',
      statement: 'Qual o prazo do recurso ordinário?',
      kind: 'single_choice',
      difficulty: 'easy',
      explanation: 'Explicação inicial',
      options: [
        { id: 'A', text: '5 dias' },
        { id: 'B', text: '15 dias' },
      ],
      correctOptionId: 'A',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    expect(created.version).toBe(1);
    const snapshotV1 = created.toSnapshot();

    const updated = await service.updateQuestion(created.id, {
      statement: 'Qual o prazo geral do recurso de apelação no CPC?',
      kind: 'single_choice',
      difficulty: 'hard',
      explanation: 'Art. 1.003, § 5º do CPC.',
      options: [
        { id: 'A', text: '10 dias' },
        { id: 'B', text: '15 dias úteis', pinned: true },
        { id: 'C', text: '30 dias' },
      ],
      shuffleLocked: true,
      correctOptionId: 'B',
      classifications: [
        { disciplineId: 'disc-2', subjectId: 'subj-9', subtopicId: 'sub-3', isPrimary: true },
      ],
    });

    expect(updated.id).toBe('q-edit-1');
    expect(updated.version).toBeGreaterThan(created.version);
    expect(updated.statement).toBe('Qual o prazo geral do recurso de apelação no CPC?');
    expect(updated.difficulty).toBe('HARD');
    expect(updated.explanation).toBe('Art. 1.003, § 5º do CPC.');
    expect(updated.correctOptionId).toBe('B');
    expect(updated.shuffleLocked).toBe(true);
    expect(updated.options).toHaveLength(3);
    expect(updated.options?.[1].pinned).toBe(true);
    expect(updated.classifications).toEqual([
      { disciplineId: 'disc-2', subjectId: 'subj-9', subtopicId: 'sub-3', isPrimary: true },
    ]);

    // D-05: Historical snapshot remains immutable
    expect(snapshotV1.statement).toBe('Qual o prazo do recurso ordinário?');
    expect(snapshotV1.difficulty).toBe('EASY');
    expect(snapshotV1.correctOptionId).toBe('A');
    expect(snapshotV1.version).toBe(1);
  });

  it('supports editing open_ended referenceAnswer and exposes it on QuestionDto', async () => {
    const { service } = createHarness();

    const created = await service.createQuestion({
      id: 'q-open-edit',
      statement: 'Explique o princípio da legalidade.',
      kind: 'open_ended',
      difficulty: 'medium',
      referenceAnswer: 'Ninguém será obrigado a fazer ou deixar de fazer algo senão em virtude de lei.',
      expectedKeywords: ['lei', 'legalidade'],
      classifications: [{ disciplineId: 'disc-const', isPrimary: true }],
    });

    expect(created.referenceAnswer).toBe(
      'Ninguém será obrigado a fazer ou deixar de fazer algo senão em virtude de lei.'
    );

    const updated = await service.updateQuestion(created.id, {
      referenceAnswer: 'Art. 5º, II da CF/88: somente a lei cria obrigações.',
      expectedKeywords: ['CF/88', 'lei'],
      difficulty: 'hard',
    });

    expect(updated.referenceAnswer).toBe('Art. 5º, II da CF/88: somente a lei cria obrigações.');
    expect(updated.expectedKeywords).toEqual(['CF/88', 'lei']);
    expect(updated.difficulty).toBe('HARD');
    expect(updated.version).toBeGreaterThan(created.version);
  });

  it('rejects editing a trashed question (Invariant Q-10)', async () => {
    const { service, questionRepo } = createHarness();

    const created = await service.createQuestion({
      id: 'q-trashed-edit',
      statement: 'Enunciado original',
      kind: 'true_false',
      difficulty: 'easy',
      trueFalseValue: true,
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    const entity = await questionRepo.findById(created.id);
    entity!.moveToTrash(new Date().toISOString(), 'batch-1', entity!.syncMetadata);
    await questionRepo.save(entity!);

    await expect(
      service.updateQuestion(created.id, { statement: 'Tentativa de edição' })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('rejects empty statement on edit (Invariant Q-01)', async () => {
    const { service } = createHarness();

    const created = await service.createQuestion({
      id: 'q-empty-stmt',
      statement: 'Enunciado válido',
      kind: 'true_false',
      difficulty: 'easy',
      trueFalseValue: true,
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    await expect(
      service.updateQuestion(created.id, { statement: '   ' })
    ).rejects.toThrow(InvariantViolationException);
  });
});
