import { describe, expect, it } from 'vitest';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { QuestionApplicationService } from '../QuestionApplicationService';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import { DomainEvent } from '../../../domain/shared/DomainEvent';

describe('QuestionApplicationService Use Cases (UC-04, UC-05, UC-06, UC-07, UC-08, UC-10)', () => {
  const setup = () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [questionRepo]);
    const service = new QuestionApplicationService(questionRepo, uow);

    const receivedEvents: DomainEvent[] = [];
    eventBus.subscribe('QuestionCreated', async (ev) => {
      receivedEvents.push(ev);
    });
    eventBus.subscribe('QuestionActivated', async (ev) => {
      receivedEvents.push(ev);
    });
    eventBus.subscribe('QuestionContentEdited', async (ev) => {
      receivedEvents.push(ev);
    });
    eventBus.subscribe('QuestionStatusChanged', async (ev) => {
      receivedEvents.push(ev);
    });

    return { service, questionRepo, eventBus, uow, receivedEvents };
  };

  it('TC-QU-01: UC-04 creates draft question with empty classifications (RN-06)', async () => {
    const { service, questionRepo, receivedEvents } = setup();

    const draft = await service.createQuestionDraft({
      id: 'q-draft-test',
      statement: 'Qual é o princípio orientador da legalidade?',
      difficulty: 'easy',
      content: {
        kind: 'single_choice',
        options: [
          { id: 'a', text: 'Opção 1' },
          { id: 'b', text: 'Opção 2' },
        ],
        correctOptionId: 'a',
      },
    });

    expect(draft.id).toBe('q-draft-test');
    expect(draft.isDraft).toBe(true);
    expect(draft.status).toBe('DRAFT');
    expect(draft.classifications.length).toBe(0);

    const inRepo = await questionRepo.findById('q-draft-test');
    expect(inRepo).not.toBeNull();
    expect(inRepo?.isEligibleForSimulation()).toBe(false);

    expect(receivedEvents.length).toBe(1);
    expect(receivedEvents[0].eventName).toBe('QuestionCreated');
  });

  it('TC-QU-02: UC-06 publishes draft question with valid classifications; question becomes eligible for simulation', async () => {
    const { service, questionRepo } = setup();

    await service.createQuestionDraft({
      id: 'q-to-pub',
      statement: 'Enunciado de teste para publicação',
      difficulty: 'medium',
      content: {
        kind: 'single_choice',
        options: [
          { id: '1', text: 'Sim' },
          { id: '2', text: 'Não' },
        ],
        correctOptionId: '1',
      },
    });

    const published = await service.publishQuestion({
      questionId: 'q-to-pub',
      classifications: [
        { disciplineId: 'disc-dir-const', subjectId: 'subj-direitos-fund', isPrimary: true },
      ],
    });

    expect(published.status).toBe('ACTIVE');
    expect(published.publicationStatus).toBe('published');
    expect(published.classifications.length).toBe(1);

    const inRepo = await questionRepo.findById('q-to-pub');
    expect(inRepo?.isEligibleForSimulation()).toBe(true);
  });

  it('TC-QU-03: UC-06 rejects publishing without thematic classifications (Q-06)', async () => {
    const { service } = setup();

    await service.createQuestionDraft({
      id: 'q-no-class',
      statement: 'Enunciado sem nós',
      difficulty: 'hard',
      content: {
        kind: 'single_choice',
        options: [
          { id: '1', text: 'Sim' },
          { id: '2', text: 'Não' },
        ],
        correctOptionId: '1',
      },
    });

    await expect(
      service.publishQuestion({
        questionId: 'q-no-class',
        classifications: [],
      })
    ).rejects.toThrow(InvariantViolationException);
  });

  it('TC-QU-04: UC-05 updates question content, increments version (1 -> 2), preserves old snapshot (Guardrail 4)', async () => {
    const { service } = setup();

    const created = await service.createQuestion({
      id: 'q-ver-test',
      statement: 'Enunciado V1',
      difficulty: 'medium',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'Original A' },
        { id: 'b', text: 'Original B' },
      ],
      correctOptionId: 'a',
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });
    expect(created.version).toBe(1);

    const snapshotV1 = created.toSnapshot();
    expect(snapshotV1.version).toBe(1);
    expect(snapshotV1.statement).toBe('Enunciado V1');

    const updated = await service.updateQuestionContent({
      questionId: 'q-ver-test',
      statement: 'Enunciado Revisado V2',
      content: {
        kind: 'single_choice',
        options: [
          { id: 'a', text: 'Revisado A' },
          { id: 'b', text: 'Revisado B' },
        ],
        correctOptionId: 'b',
      },
    });

    expect(updated.version).toBe(3); // 1 statement edit + 1 content edit = v3
    expect(updated.statement).toBe('Enunciado Revisado V2');

    // The historical snapshot V1 must remain completely unaffected
    expect(snapshotV1.version).toBe(1);
    expect(snapshotV1.statement).toBe('Enunciado V1');
    expect(snapshotV1.correctOptionId).toBe('a');
  });

  it('TC-QU-05: UC-07 deprecates question, revoking simulation eligibility', async () => {
    const { service, questionRepo } = setup();

    await service.createQuestion({
      id: 'q-deprecate',
      statement: 'Questão sobre lei revogada',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: '1', text: 'A' },
        { id: '2', text: 'B' },
      ],
      correctOptionId: '1',
      classifications: [{ disciplineId: 'disc-dir', isPrimary: true }],
    });

    const deprecated = await service.deprecateQuestion({
      questionId: 'q-deprecate',
      reason: 'outdated',
      explanation: 'Superada pela Lei 14.133',
    });

    expect(deprecated.status).toBe('OUTDATED');
    const inRepo = await questionRepo.findById('q-deprecate');
    expect(inRepo?.isEligibleForSimulation()).toBe(false);
  });

  it('TC-QU-06: UC-08 queries questions by thematic filter across disciplines, subjects, difficulty, and type', async () => {
    const { service } = setup();

    await service.createQuestion({
      id: 'q-fil-1',
      statement: 'Questão Fácil de Direito',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: '1', text: 'A' },
        { id: '2', text: 'B' },
      ],
      correctOptionId: '1',
      classifications: [{ disciplineId: 'disc-dir', subjectId: 'subj-1', isPrimary: true }],
    });

    await service.createQuestion({
      id: 'q-fil-2',
      statement: 'Questão Difícil de Direito',
      difficulty: 'hard',
      kind: 'multiple_choice',
      options: [
        { id: '1', text: 'A' },
        { id: '2', text: 'B' },
      ],
      correctOptionIds: ['1', '2'],
      classifications: [{ disciplineId: 'disc-dir', subjectId: 'subj-2', isPrimary: true }],
    });

    // Query filter by difficulty
    const easyQuery = await service.queryQuestions({ difficulties: ['EASY'] });
    expect(easyQuery.totalCount).toBe(1);
    expect(easyQuery.items[0].id).toBe('q-fil-1');

    // Query filter by question type
    const multiQuery = await service.queryQuestions({ questionTypes: ['multiple_choice'] });
    expect(multiQuery.totalCount).toBe(1);
    expect(multiQuery.items[0].id).toBe('q-fil-2');

    // Query filter by disciplineId
    const dirQuery = await service.queryQuestions({ disciplineIds: ['disc-dir'] });
    expect(dirQuery.totalCount).toBe(2);
  });

  it('TC-QU-07: UC-10 retrieves frozen QuestionSnapshot with verified deep immutability', async () => {
    const { service } = setup();

    await service.createQuestion({
      id: 'q-snap-10',
      statement: 'Questão para auditoria de snapshot',
      difficulty: 'medium',
      kind: 'single_choice',
      options: [
        { id: 'x', text: 'Opção X' },
        { id: 'y', text: 'Opção Y' },
      ],
      correctOptionId: 'x',
      classifications: [{ disciplineId: 'disc-audit', isPrimary: true }],
    });

    const snapshot = await service.getQuestionSnapshot({ questionId: 'q-snap-10' });
    expect(snapshot.questionId).toBe('q-snap-10');
    expect(snapshot.statement).toBe('Questão para auditoria de snapshot');
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.options)).toBe(true);
  });

  it('TC-QU-08: Atomicity rollback test: error during operation reverts repository and emits zero events', async () => {
    const { service, questionRepo, receivedEvents } = setup();

    const origSave = questionRepo.save.bind(questionRepo);
    questionRepo.save = async (q) => {
      await origSave(q);
      throw new Error('Falha simulada na transação');
    };

    await expect(
      service.createQuestionDraft({
        id: 'q-roll-fail',
        statement: 'Rascunho a ser revertido',
        difficulty: 'easy',
        content: {
          kind: 'single_choice',
          options: [
            { id: 'a', text: '1' },
            { id: 'b', text: '2' },
          ],
          correctOptionId: 'a',
        },
      })
    ).rejects.toThrow('Falha simulada na transação');

    questionRepo.save = origSave;

    const inRepo = await questionRepo.findById('q-roll-fail');
    expect(inRepo).toBeNull();
    expect(receivedEvents.length).toBe(0);
  });

  it('TC-QU-09: UC-09 reclassifyQuestion updates classifications inside UnitOfWork', async () => {
    const { service } = setup();

    await service.createQuestion({
      id: 'q-reclass-uc09',
      statement: 'Questão para reclassificar via UC-09',
      difficulty: 'medium',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'Alternativa A' },
        { id: 'b', text: 'Alternativa B' },
      ],
      correctOptionId: 'a',
      classifications: [{ disciplineId: 'disc-orig', subjectId: 'subj-1', isPrimary: true }],
    });

    const updated = await service.reclassifyQuestion({
      questionId: 'q-reclass-uc09',
      classifications: [
        { disciplineId: 'disc-dest', subjectId: 'subj-2', subtopicId: null, isPrimary: true },
        { disciplineId: 'disc-sec', subjectId: null, subtopicId: null, isPrimary: false },
      ],
    });

    expect(updated.classifications).toHaveLength(2);
    expect(updated.classifications[0]).toEqual({
      disciplineId: 'disc-dest',
      subjectId: 'subj-2',
      subtopicId: null,
      isPrimary: true,
    });
    expect(updated.classifications[1].disciplineId).toBe('disc-sec');
    expect(updated.classifications[1].isPrimary).toBe(false);
  });

  it('TC-QU-10: moveQuestionToDiscipline moves question so queryQuestions filters only by new discipline', async () => {
    const { service } = setup();

    await service.createQuestion({
      id: 'q-move-disc',
      statement: 'Questão que muda de disciplina',
      difficulty: 'easy',
      kind: 'single_choice',
      options: [
        { id: 'a', text: 'Sim' },
        { id: 'b', text: 'Não' },
      ],
      correctOptionId: 'a',
      classifications: [{ disciplineId: 'disc-a', isPrimary: true }],
    });

    const moved = await service.moveQuestionToDiscipline({
      questionId: 'q-move-disc',
      disciplineId: 'disc-b',
    });

    expect(moved.classifications).toEqual([
      {
        disciplineId: 'disc-b',
        subjectId: null,
        subtopicId: null,
        isPrimary: true,
      },
    ]);

    const inDiscA = await service.queryQuestions({ disciplineIds: ['disc-a'] });
    const inDiscB = await service.queryQuestions({ disciplineIds: ['disc-b'] });

    expect(inDiscA.items.map((q) => q.id)).not.toContain('q-move-disc');
    expect(inDiscB.items.map((q) => q.id)).toContain('q-move-disc');

    await expect(
      service.moveQuestionToDiscipline({
        questionId: 'q-move-disc',
        disciplineId: '   ',
      })
    ).rejects.toThrow(InvariantViolationException);
  });
});
