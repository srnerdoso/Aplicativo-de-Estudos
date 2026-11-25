import { describe, expect, it } from 'vitest';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../Question';
import {
  AssertionReasoningContent,
  MultipleChoiceContent,
  OpenEndedContent,
  SingleChoiceContent,
  TrueFalseContent,
} from '../QuestionContent';
import { ThematicClassification } from '../ThematicClassification';

describe('BC-01 Question Domain & Invariants (Q-01..Q-11)', () => {
  const clock = new HybridLogicalClock('q-test-dev');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'hash-q');

  const makeClassification = (isPrimary = true) =>
    new ThematicClassification({
      disciplineId: 'disc-dir-adm',
      subjectId: 'subj-licitacoes',
      subtopicId: null,
      isPrimary,
    });

  const validSingleChoiceContent = () =>
    new SingleChoiceContent(
      [
        { id: 'opt-a', text: 'Opção A' },
        { id: 'opt-b', text: 'Opção B' },
      ],
      'opt-a'
    );

  describe('Invariant Q-01: Statement Validation', () => {
    it('rejects empty or whitespace-only statement', () => {
      expect(() =>
        Question.createDraft({
          id: 'q-1',
          statement: '',
          content: validSingleChoiceContent(),
          difficulty: 'medium',
          syncMetadata: makeSync(),
        })
      ).toThrow(InvariantViolationException);

      expect(() =>
        Question.createDraft({
          id: 'q-1',
          statement: '   ',
          content: validSingleChoiceContent(),
          difficulty: 'medium',
          syncMetadata: makeSync(),
        })
      ).toThrow(InvariantViolationException);
    });

    it('trims valid statement upon creation', () => {
      const q = Question.createDraft({
        id: 'q-1',
        statement: '   Qual é a capital do Brasil?   ',
        content: validSingleChoiceContent(),
        difficulty: 'easy',
        syncMetadata: makeSync(),
      });
      expect(q.statement).toBe('Qual é a capital do Brasil?');
    });
  });

  describe('Invariant Q-02, Q-09, Q-10, Q-11: Content Polymorphism & Constraints', () => {
    describe('SingleChoiceContent', () => {
      it('rejects less than 2 options (Q-11)', () => {
        expect(() =>
          new SingleChoiceContent([{ id: 'opt-a', text: 'Única' }], 'opt-a')
        ).toThrow(InvariantViolationException);
      });

      it('rejects duplicate option IDs (Q-11)', () => {
        expect(() =>
          new SingleChoiceContent(
            [
              { id: 'opt-a', text: 'Opção 1' },
              { id: 'opt-a', text: 'Opção 2' },
            ],
            'opt-a'
          )
        ).toThrow(InvariantViolationException);
      });

      it('rejects correctOptionId that does not exist in options (Q-09)', () => {
        expect(() =>
          new SingleChoiceContent(
            [
              { id: 'opt-a', text: 'Opção 1' },
              { id: 'opt-b', text: 'Opção 2' },
            ],
            'opt-c'
          )
        ).toThrow(InvariantViolationException);
      });

      it('correctly evaluates submitted answer', () => {
        const sc = new SingleChoiceContent(
          [
            { id: 'opt-a', text: 'Opção 1' },
            { id: 'opt-b', text: 'Opção 2' },
          ],
          'opt-b'
        );
        expect(sc.evaluate('opt-b')).toEqual({
          isCorrect: true,
          earnedScoreRatio: 1.0,
          feedback: 'Resposta correta!',
        });
        expect(sc.evaluate('opt-a').isCorrect).toBe(false);
      });
    });

    describe('MultipleChoiceContent', () => {
      it('rejects empty correctOptionIds (Q-10)', () => {
        expect(() =>
          new MultipleChoiceContent(
            [
              { id: 'opt-a', text: 'Opção 1' },
              { id: 'opt-b', text: 'Opção 2' },
            ],
            []
          )
        ).toThrow(InvariantViolationException);
      });

      it('rejects correctOptionId not in options (Q-10)', () => {
        expect(() =>
          new MultipleChoiceContent(
            [
              { id: 'opt-a', text: 'Opção 1' },
              { id: 'opt-b', text: 'Opção 2' },
            ],
            ['opt-unknown']
          )
        ).toThrow(InvariantViolationException);
      });

      it('evaluates full match and partial scores', () => {
        const mc = new MultipleChoiceContent(
          [
            { id: 'opt-a', text: 'Opção 1' },
            { id: 'opt-b', text: 'Opção 2' },
            { id: 'opt-c', text: 'Opção 3' },
          ],
          ['opt-a', 'opt-c']
        );
        // Full match
        expect(mc.evaluate(['opt-a', 'opt-c']).isCorrect).toBe(true);
        expect(mc.evaluate(['opt-a', 'opt-c']).earnedScoreRatio).toBe(1.0);

        // Partial match
        const partial = mc.evaluate(['opt-a']);
        expect(partial.isCorrect).toBe(false);
        expect(partial.earnedScoreRatio).toBeGreaterThan(0);
      });
    });

    describe('TrueFalseContent', () => {
      it('rejects empty items (Q-02)', () => {
        expect(() => new TrueFalseContent([])).toThrow(InvariantViolationException);
      });

      it('evaluates single boolean item', () => {
        const tf = new TrueFalseContent([
          { id: 'tf-1', statement: 'O céu é azul.', isTrue: true },
        ]);
        expect(tf.evaluate(true).isCorrect).toBe(true);
        expect(tf.evaluate(false).isCorrect).toBe(false);
      });

      it('evaluates multi-item assertivas correctly', () => {
        const tf = new TrueFalseContent([
          { id: 'i1', statement: 'Item 1', isTrue: true },
          { id: 'i2', statement: 'Item 2', isTrue: false },
        ]);
        expect(tf.evaluate({ i1: true, i2: false }).isCorrect).toBe(true);
        expect(tf.evaluate({ i1: true, i2: true }).isCorrect).toBe(false);
        expect(tf.evaluate({ i1: true, i2: true }).earnedScoreRatio).toBe(0.5);
      });
    });

    describe('AssertionReasoningContent', () => {
      it('rejects empty assertion or reason (Q-02)', () => {
        expect(() =>
          new AssertionReasoningContent('', 'Razão', 'BOTH_TRUE_REASON_EXPLAINS')
        ).toThrow(InvariantViolationException);

        expect(() =>
          new AssertionReasoningContent('Asserção', '', 'BOTH_TRUE_REASON_EXPLAINS')
        ).toThrow(InvariantViolationException);
      });

      it('evaluates causal relation correctly', () => {
        const ar = new AssertionReasoningContent(
          'O ato é nulo.',
          'Foi praticado por agente incompetente.',
          'BOTH_TRUE_REASON_EXPLAINS'
        );
        expect(ar.evaluate('BOTH_TRUE_REASON_EXPLAINS').isCorrect).toBe(true);
        expect(ar.evaluate('BOTH_FALSE').isCorrect).toBe(false);
      });
    });

    describe('OpenEndedContent', () => {
      it('rejects rubric with no keywords and no criteria (Q-02)', () => {
        expect(() =>
          new OpenEndedContent('Gabarito', { expectedKeywords: [], maxScore: 10 })
        ).toThrow(InvariantViolationException);
      });

      it('evaluates keywords and signals requiresManualGrading', () => {
        const oe = new OpenEndedContent('Gabarito', {
          expectedKeywords: ['legalidade', 'moralidade', 'eficiência'],
          maxScore: 10,
        });
        const res = oe.evaluate('O princípio da legalidade e da eficiência foram observados.');
        expect(res.requiresManualGrading).toBe(true);
        expect(res.earnedScoreRatio).toBeCloseTo(2 / 3);
      });
    });
  });

  describe('Invariant Q-03 & Q-06: Thematic Classification Requirement', () => {
    it('allows DRAFT questions with 0 classifications (RN-06)', () => {
      const draft = Question.createDraft({
        id: 'q-draft-1',
        statement: 'Rascunho inicial gerado',
        content: validSingleChoiceContent(),
        difficulty: 'easy',
        classifications: [],
        syncMetadata: makeSync(),
      });
      expect(draft.isDraft).toBe(true);
      expect(draft.classifications.length).toBe(0);
      expect(draft.isEligibleForSimulation()).toBe(false);
    });

    it('allows published question with 0 classifications (RF-05 / UC-04)', () => {
      const pub = Question.createPublished({
        id: 'q-pub-unclassified',
        statement: 'Questão sem classificação',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [],
        syncMetadata: makeSync(),
      });
      expect(pub.status).toBe('ACTIVE');
      expect(pub.classifications.length).toBe(0);
    });

    it('rejects active question with no primary classification throwing Q-03', () => {
      const secondaryOnly = makeClassification(false);
      expect(() =>
        Question.createPublished({
          id: 'q-pub-no-primary',
          statement: 'Questão sem primária',
          content: validSingleChoiceContent(),
          difficulty: 'medium',
          classifications: [secondaryOnly],
          syncMetadata: makeSync(),
        })
      ).toThrow(InvariantViolationException);
    });
  });

  describe('Invariant Q-04 & Q-05: Difficulty Level Weights', () => {
    it('verifies difficulty weights: EASY=1.0, MEDIUM=1.5, HARD=2.0', () => {
      expect(DifficultyLevelVo.easy().weight).toBe(1.0);
      expect(DifficultyLevelVo.medium().weight).toBe(1.5);
      expect(DifficultyLevelVo.hard().weight).toBe(2.0);
    });

    it('rejects invalid difficulty string', () => {
      expect(() => DifficultyLevelVo.from('EXPERT')).toThrow(InvariantViolationException);
    });
  });

  describe('Invariant Q-06: Status State Machine Transitions', () => {
    it('allows valid lifecycle transitions: DRAFT -> ACTIVE -> OUTDATED -> CANCELLED', () => {
      const q = Question.createDraft({
        id: 'q-sm-1',
        statement: 'Questão para máquina de estados',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        syncMetadata: makeSync(),
      });
      expect(q.status).toBe('DRAFT');

      q.activate([makeClassification(true)], makeSync());
      expect(q.status).toBe('ACTIVE');
      expect(q.isEligibleForSimulation()).toBe(true);

      q.markOutdated('Mudança legislativa', makeSync());
      expect(q.status).toBe('OUTDATED');
      expect(q.isEligibleForSimulation()).toBe(false);

      q.cancel('Anulada pela banca', makeSync());
      expect(q.status).toBe('CANCELLED');
      expect(q.isEligibleForSimulation()).toBe(false);
    });

    it('strictly forbids reverse transition: ACTIVE -> DRAFT', () => {
      const q = Question.createPublished({
        id: 'q-active',
        statement: 'Questão publicada',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      expect(() => q.activate([makeClassification(true)], makeSync())).toThrow(
        InvariantViolationException
      );
    });

    it('strictly forbids transition out of terminal CANCELLED state', () => {
      const q = Question.createPublished({
        id: 'q-term',
        statement: 'Questão para anulação',
        content: validSingleChoiceContent(),
        difficulty: 'easy',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      q.cancel('Anulada', makeSync());

      expect(() => q.markOutdated('Tentativa', makeSync())).toThrow(InvariantViolationException);
      expect(() => q.cancel('Re-anulação', makeSync())).toThrow(InvariantViolationException);
    });
  });

  describe('Invariant Q-07 & Guardrail 4: Version Bumping & Deep Snapshot Immutability', () => {
    it('increments version monotonically (1 -> 2 -> 3) on updateContent and updateStatement', () => {
      const q = Question.createPublished({
        id: 'q-ver',
        statement: 'Enunciado Versão 1',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      expect(q.version).toBe(1);

      q.updateStatement('Enunciado Versão 2', makeSync());
      expect(q.version).toBe(2);

      const newContent = new SingleChoiceContent(
        [
          { id: 'opt-1', text: 'Novo 1' },
          { id: 'opt-2', text: 'Novo 2' },
        ],
        'opt-1'
      );
      q.updateContent(newContent, makeSync());
      expect(q.version).toBe(3);
    });

    it('Guardrail 4: toSnapshot produces recursively frozen object that remains identical when question changes', () => {
      const q = Question.createPublished({
        id: 'q-freeze',
        statement: 'Enunciado Original Congelado',
        content: validSingleChoiceContent(),
        difficulty: 'hard',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshotV1 = q.toSnapshot();
      expect(snapshotV1.version).toBe(1);
      expect(snapshotV1.statement).toBe('Enunciado Original Congelado');
      expect(Object.isFrozen(snapshotV1)).toBe(true);
      expect(Object.isFrozen(snapshotV1.options)).toBe(true);
      expect(Object.isFrozen(snapshotV1.options[0])).toBe(true);
      expect(Object.isFrozen(snapshotV1.classifications)).toBe(true);

      // Now edit the originating question
      q.updateStatement('Enunciado Mutado Versão 2', makeSync());
      expect(q.version).toBe(2);
      expect(q.statement).toBe('Enunciado Mutado Versão 2');

      // The snapshot V1 MUST remain completely unchanged
      expect(snapshotV1.version).toBe(1);
      expect(snapshotV1.statement).toBe('Enunciado Original Congelado');

      // Direct mutation on frozen snapshot must throw TypeError in strict mode
      expect(() => {
        (snapshotV1 as unknown as Record<string, unknown>).statement = 'Tentativa Hack';
      }).toThrow();
    });
  });

  describe('UC-09: Reclassify Question (Q-03, Q-06, Q-10)', () => {
    it('reclassifies an ACTIVE question and preserves existing snapshots', () => {
      const q = Question.createPublished({
        id: 'q-reclass-1',
        statement: 'Questão para reclassificação',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      const snapshotBefore = q.toSnapshot();

      const nextClassification = new ThematicClassification({
        disciplineId: 'disc-dir-const',
        subjectId: null,
        subtopicId: null,
        isPrimary: true,
      });
      const nextSync = q.syncMetadata.advance(clock.now().toString(), 'hash-reclass');
      q.reclassify([nextClassification], nextSync);

      expect(q.classifications).toHaveLength(1);
      expect(q.classifications[0].disciplineId).toBe('disc-dir-const');
      expect(q.classifications[0].isPrimary).toBe(true);
      expect(q.syncMetadata).toBe(nextSync);
      expect(snapshotBefore.classifications[0].disciplineId).toBe('disc-dir-adm');
    });

    it('rejects reclassify on trashed question (Q-10)', () => {
      const q = Question.createPublished({
        id: 'q-reclass-trash',
        statement: 'Questão na lixeira',
        content: validSingleChoiceContent(),
        difficulty: 'easy',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      q.moveToTrash(new Date().toISOString(), 'batch-1', makeSync());

      expect(() =>
        q.reclassify(
          [
            new ThematicClassification({
              disciplineId: 'disc-dir-const',
              subjectId: null,
              subtopicId: null,
              isPrimary: true,
            }),
          ],
          makeSync()
        )
      ).toThrow(InvariantViolationException);
    });

    it('rejects empty classifications (Q-06) or missing primary (Q-03) on ACTIVE question', () => {
      const q = Question.createPublished({
        id: 'q-reclass-active-req',
        statement: 'Questão ativa',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      expect(() => q.reclassify([], makeSync())).toThrow(InvariantViolationException);

      expect(() =>
        q.reclassify(
          [
            new ThematicClassification({
              disciplineId: 'disc-dir-const',
              subjectId: null,
              subtopicId: null,
              isPrimary: false,
            }),
          ],
          makeSync()
        )
      ).toThrow(InvariantViolationException);
    });

    it('rejects multiple primary classifications (Q-03)', () => {
      const q = Question.createPublished({
        id: 'q-reclass-multi-primary',
        statement: 'Questão múltiplas primárias',
        content: validSingleChoiceContent(),
        difficulty: 'hard',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      expect(() =>
        q.reclassify(
          [
            new ThematicClassification({
              disciplineId: 'disc-1',
              subjectId: null,
              subtopicId: null,
              isPrimary: true,
            }),
            new ThematicClassification({
              disciplineId: 'disc-2',
              subjectId: null,
              subtopicId: null,
              isPrimary: true,
            }),
          ],
          makeSync()
        )
      ).toThrow(InvariantViolationException);
    });

    it('rejects exact duplicate classifications (Q-03)', () => {
      const q = Question.createPublished({
        id: 'q-reclass-dup',
        statement: 'Questão classificação duplicada',
        content: validSingleChoiceContent(),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      expect(() =>
        q.reclassify(
          [
            new ThematicClassification({
              disciplineId: 'disc-1',
              subjectId: 'subj-1',
              subtopicId: null,
              isPrimary: true,
            }),
            new ThematicClassification({
              disciplineId: 'disc-1',
              subjectId: 'subj-1',
              subtopicId: null,
              isPrimary: false,
            }),
          ],
          makeSync()
        )
      ).toThrow(InvariantViolationException);
    });
  });
});
