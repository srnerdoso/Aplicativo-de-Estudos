import { describe, expect, it } from 'vitest';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../Question';
import {
  AssertionReasoningContent,
  AssertionReasonRelation,
  MultipleChoiceContent,
  OpenEndedContent,
  SingleChoiceContent,
  TrueFalseContent,
} from '../QuestionContent';
import { QuestionSnapshot } from '../QuestionSnapshot';
import { ThematicClassification } from '../ThematicClassification';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryDisciplineRepository } from '../../../infrastructure/repositories/InMemoryDisciplineRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { QuestionApplicationService } from '../../../application/question/QuestionApplicationService';
import { Discipline } from '../../knowledge/Discipline';
import { DomainEvent } from '../../shared/DomainEvent';

describe('CHALLENGER: Question Domain, Polymorphic Evaluation, QuestionSnapshot & UoW Adversarial Suite', () => {
  const clock = new HybridLogicalClock('adv-tester');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'hash-adv');

  const makeClassification = (isPrimary = true) =>
    new ThematicClassification({
      disciplineId: 'disc-dir-adm',
      subjectId: 'subj-licitacoes',
      subtopicId: null,
      isPrimary,
    });

  // =========================================================================
  // SECTION 1: QuestionSnapshot Deep Freeze Immutability Attacks (Guardrail 4)
  // =========================================================================
  describe('1. QuestionSnapshot Immutability & Deep Freeze Attacks (Guardrail 4)', () => {
    it('ADV-SNAP-01: Direct mutation attempts on top-level primitive properties throw TypeError', () => {
      const q = Question.createPublished({
        id: 'q-snap-attack-1',
        statement: 'Enunciado Intocável',
        content: new SingleChoiceContent(
          [
            { id: 'opt-1', text: 'Opção 1' },
            { id: 'opt-2', text: 'Opção 2' },
          ],
          'opt-1'
        ),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = q.toSnapshot();

      expect(Object.isFrozen(snapshot)).toBe(true);

      // Attempt mutating statement
      expect(() => {
        (snapshot as unknown as Record<string, unknown>).statement = 'Statement Hacked!';
      }).toThrow(TypeError);
      expect(snapshot.statement).toBe('Enunciado Intocável');

      // Attempt mutating version
      expect(() => {
        (snapshot as unknown as Record<string, unknown>).version = 999;
      }).toThrow(TypeError);
      expect(snapshot.version).toBe(1);

      // Attempt mutating difficulty
      expect(() => {
        (snapshot as unknown as Record<string, unknown>).difficulty = 'HARD';
      }).toThrow(TypeError);
      expect(snapshot.difficulty).toBe('MEDIUM');

      // Attempt mutating questionId
      expect(() => {
        (snapshot as unknown as Record<string, unknown>).questionId = 'hacked-id';
      }).toThrow(TypeError);
      expect(snapshot.questionId).toBe('q-snap-attack-1');
    });

    it('ADV-SNAP-02: Deep mutation attempts on options array and nested option items throw TypeError', () => {
      const q = Question.createPublished({
        id: 'q-snap-attack-2',
        statement: 'Questão para teste de opções imutáveis',
        content: new SingleChoiceContent(
          [
            { id: 'opt-a', text: 'Texto A', explanation: 'Explicação A' },
            { id: 'opt-b', text: 'Texto B', explanation: 'Explicação B' },
          ],
          'opt-a'
        ),
        difficulty: 'easy',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = q.toSnapshot();

      // Options array itself must be frozen
      expect(Object.isFrozen(snapshot.options)).toBe(true);

      expect(() => {
        (snapshot.options as unknown as unknown[]).push({ id: 'opt-c', text: 'Injetado' });
      }).toThrow(TypeError);
      expect(snapshot.options.length).toBe(2);

      // Each individual option item must be deeply frozen
      expect(Object.isFrozen(snapshot.options[0])).toBe(true);
      expect(Object.isFrozen(snapshot.options[1])).toBe(true);

      expect(() => {
        (snapshot.options[0] as unknown as Record<string, unknown>).text = 'Texto Mutado!';
      }).toThrow(TypeError);
      expect(snapshot.options[0].text).toBe('Texto A');

      expect(() => {
        (snapshot.options[0] as unknown as Record<string, unknown>).id = 'hacked-opt-id';
      }).toThrow(TypeError);
      expect(snapshot.options[0].id).toBe('opt-a');
    });

    it('ADV-SNAP-03: Deep mutation attempts on classifications array and nested classification objects throw TypeError', () => {
      const q = Question.createPublished({
        id: 'q-snap-attack-3',
        statement: 'Questão Classificação Imutável',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        difficulty: 'hard',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = q.toSnapshot();

      expect(Object.isFrozen(snapshot.classifications)).toBe(true);
      expect(Object.isFrozen(snapshot.classifications[0])).toBe(true);

      expect(() => {
        (snapshot.classifications as unknown as unknown[]).push({
          disciplineId: 'disc-hacked',
          subjectId: null,
          subtopicId: null,
          isPrimary: false,
        });
      }).toThrow(TypeError);
      expect(snapshot.classifications.length).toBe(1);

      expect(() => {
        (snapshot.classifications[0] as unknown as Record<string, unknown>).disciplineId =
          'disc-corrompida';
      }).toThrow(TypeError);
      expect(snapshot.classifications[0].disciplineId).toBe('disc-dir-adm');
    });

    it('ADV-SNAP-04: Deep mutation attempts on contentData and nested content structures throw TypeError', () => {
      const q = Question.createPublished({
        id: 'q-snap-attack-4',
        statement: 'Questão Content Data Imutável',
        content: new SingleChoiceContent(
          [
            { id: 'x', text: 'X' },
            { id: 'y', text: 'Y' },
          ],
          'x'
        ),
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = q.toSnapshot();

      expect(Object.isFrozen(snapshot.contentData)).toBe(true);

      // Attempt adding new property to contentData
      expect(() => {
        (snapshot.contentData as unknown as Record<string, unknown>).injectedKey = 'malicious';
      }).toThrow(TypeError);
      expect((snapshot.contentData as Record<string, unknown>).injectedKey).toBeUndefined();

      // If contentData contains options array, it must also be frozen
      const nestedOptions = (snapshot.contentData as Record<string, unknown>).options;
      if (Array.isArray(nestedOptions)) {
        expect(Object.isFrozen(nestedOptions)).toBe(true);
        expect(() => {
          (nestedOptions as unknown[]).push({ id: 'z', text: 'Z' });
        }).toThrow(TypeError);
      }
    });

    it('ADV-SNAP-05: Deep mutation on assertionReasoning and openEndedRubric throws TypeError', () => {
      // 1. Assertion Reasoning snapshot
      const ar = new AssertionReasoningContent('Asserção A', 'Razão R', 'BOTH_TRUE_REASON_EXPLAINS');
      const qAr = Question.createPublished({
        id: 'q-snap-ar',
        statement: 'Enunciado AR',
        content: ar,
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      const snapAr = qAr.toSnapshot();

      expect(snapAr.assertionReasoning).toBeDefined();
      expect(Object.isFrozen(snapAr.assertionReasoning)).toBe(true);
      expect(() => {
        (snapAr.assertionReasoning as unknown as Record<string, unknown>).relationType = 'BOTH_FALSE';
      }).toThrow(TypeError);
      expect(snapAr.assertionReasoning?.relationType).toBe('BOTH_TRUE_REASON_EXPLAINS');

      // 2. Open Ended Rubric snapshot
      const oe = new OpenEndedContent('Gabarito Oficial', {
        expectedKeywords: ['transparência', 'publicidade'],
        maxScore: 10,
      });
      const qOe = Question.createPublished({
        id: 'q-snap-oe',
        statement: 'Enunciado OE',
        content: oe,
        difficulty: 'hard',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      const snapOe = qOe.toSnapshot();

      expect(snapOe.openEndedRubric).toBeDefined();
      expect(Object.isFrozen(snapOe.openEndedRubric)).toBe(true);
      expect(Object.isFrozen(snapOe.openEndedRubric?.expectedKeywords)).toBe(true);

      expect(() => {
        (snapOe.openEndedRubric?.expectedKeywords as unknown as string[]).push('fraude');
      }).toThrow(TypeError);
      expect(snapOe.openEndedRubric?.expectedKeywords.length).toBe(2);

      expect(() => {
        (snapOe.openEndedRubric as unknown as Record<string, unknown>).maxScore = 9999;
      }).toThrow(TypeError);
      expect(snapOe.openEndedRubric?.maxScore).toBe(10);
    });

    it('ADV-SNAP-06: Deep mutation on correctOptionIds array in MultipleChoice snapshot throws TypeError', () => {
      const mc = new MultipleChoiceContent(
        [
          { id: '1', text: 'A' },
          { id: '2', text: 'B' },
          { id: '3', text: 'C' },
        ],
        ['1', '3']
      );
      const qMc = Question.createPublished({
        id: 'q-snap-mc',
        statement: 'Questão Multipla Escolha',
        content: mc,
        difficulty: 'medium',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = qMc.toSnapshot();
      expect(snapshot.correctOptionIds).toBeDefined();
      expect(Object.isFrozen(snapshot.correctOptionIds)).toBe(true);

      expect(() => {
        (snapshot.correctOptionIds as unknown as string[]).push('2');
      }).toThrow(TypeError);
      expect(snapshot.correctOptionIds).toEqual(['1', '3']);
    });

    it('ADV-SNAP-07: External mutation of input props does NOT contaminate created QuestionSnapshot', () => {
      const mutableOptions = [
        { id: 'opt-1', text: 'Original 1' },
        { id: 'opt-2', text: 'Original 2' },
      ];
      const mutableKeywords = ['palavra1', 'palavra2'];
      const mutableClassifications = [
        { disciplineId: 'disc-1', subjectId: null, subtopicId: null, isPrimary: true },
      ];

      const snapshot = QuestionSnapshot.create({
        questionId: 'q-external-prop-test',
        version: 1,
        questionType: 'open_ended',
        statement: 'Enunciado Teste',
        statementFormat: 'PLAIN_TEXT',
        difficulty: 'MEDIUM',
        options: mutableOptions,
        openEndedRubric: {
          expectedKeywords: mutableKeywords,
          maxScore: 10,
        },
        classifications: mutableClassifications,
        contentData: { key: 'value' },
        capturedAt: new Date().toISOString(),
      });

      // Mutate external arrays
      mutableOptions.push({ id: 'opt-3', text: 'Mutated!' });
      mutableKeywords.push('mutated_keyword');
      mutableClassifications.push({
        disciplineId: 'disc-injected',
        subjectId: null,
        subtopicId: null,
        isPrimary: false,
      });

      // Snapshot internal collections must be isolated and intact
      expect(snapshot.options.length).toBe(2);
      expect(snapshot.openEndedRubric?.expectedKeywords.length).toBe(2);
      expect(snapshot.classifications.length).toBe(1);
      expect(snapshot.classifications[0].disciplineId).toBe('disc-1');
    });

    it('ADV-SNAP-08: Monotonic question mutation attack: mutating originating Question leaves prior snapshot completely intact', () => {
      const q = Question.createPublished({
        id: 'q-ver-snapshot-attack',
        statement: 'Versão 1 Original',
        content: new SingleChoiceContent(
          [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          'a'
        ),
        difficulty: 'easy',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapV1 = q.toSnapshot();
      expect(snapV1.version).toBe(1);
      expect(snapV1.statement).toBe('Versão 1 Original');

      // Perform multiple aggressive mutations on question
      q.updateStatement('Versão 2 Alterada', makeSync());
      q.updateContent(
        new SingleChoiceContent(
          [
            { id: 'x', text: 'X' },
            { id: 'y', text: 'Y' },
          ],
          'y'
        ),
        makeSync()
      );
      q.markOutdated('Obsoleta', makeSync());
      q.cancel('Anulada', makeSync());

      expect(q.version).toBe(3);
      expect(q.status).toBe('CANCELLED');
      expect(q.statement).toBe('Versão 2 Alterada');

      // The historical snapshot V1 must remain identical to its captured state
      expect(snapV1.version).toBe(1);
      expect(snapV1.statement).toBe('Versão 1 Original');
      expect(snapV1.options[0].id).toBe('a');
      expect(snapV1.correctOptionId).toBe('a');
    });
  });

  // =========================================================================
  // SECTION 2: Polymorphic Grading Corner Cases & Stress Testing
  // =========================================================================
  describe('2. Polymorphic Grading Corner Cases & Stress Testing', () => {
    describe('2.1 SingleChoiceContent Adversarial Tests', () => {
      const content = new SingleChoiceContent(
        [
          { id: 'opt-a', text: 'Opção Alpha' },
          { id: 'opt-b', text: 'Opção Beta' },
          { id: 'opt-c', text: 'Opção Gamma' },
        ],
        'opt-b'
      );

      it('ADV-SC-01: Invalid option ID returns isCorrect: false and earnedScoreRatio: 0.0', () => {
        const res = content.evaluate('non-existent-opt-id');
        expect(res.isCorrect).toBe(false);
        expect(res.earnedScoreRatio).toBe(0.0);
        expect(res.feedback).toBe('Resposta incorreta.');
      });

      it('ADV-SC-02: Malformed submitted answers (empty string, whitespace, null, undefined, number, object) safely return 0.0', () => {
        const malformed = ['', '   ', '\t\n', null, undefined, 0, 42, -1, {}, { id: 'opt-b' }, ['opt-b']];
        for (const input of malformed) {
          const res = content.evaluate(input);
          expect(res.isCorrect).toBe(false);
          expect(res.earnedScoreRatio).toBe(0.0);
        }
      });

      it('ADV-SC-03: Whitespace trimming in submitted answer correctly matches', () => {
        const res = content.evaluate('   opt-b   \n');
        expect(res.isCorrect).toBe(true);
        expect(res.earnedScoreRatio).toBe(1.0);
      });

      it('ADV-SC-04: Strict case sensitivity: uppercase submission does NOT match lowercase option ID', () => {
        const res = content.evaluate('OPT-B');
        expect(res.isCorrect).toBe(false);
        expect(res.earnedScoreRatio).toBe(0.0);
      });

      it('ADV-SC-05: Construction invariant stress testing (Q-09, Q-11)', () => {
        // Less than 2 options
        expect(() => new SingleChoiceContent([{ id: '1', text: 'Solo' }], '1')).toThrow(
          InvariantViolationException
        );

        // Duplicate option ID
        expect(
          () =>
            new SingleChoiceContent(
              [
                { id: 'dup', text: 'Text 1' },
                { id: 'dup', text: 'Text 2' },
              ],
              'dup'
            )
        ).toThrow(InvariantViolationException);

        // Empty option text
        expect(
          () =>
            new SingleChoiceContent(
              [
                { id: '1', text: 'Valido' },
                { id: '2', text: '   ' },
              ],
              '1'
            )
        ).toThrow(InvariantViolationException);

        // correctOptionId not present in options
        expect(
          () =>
            new SingleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              'ghost-option'
            )
        ).toThrow(InvariantViolationException);
      });
    });

    describe('2.2 MultipleChoiceContent Adversarial Tests', () => {
      // 4 options: A, B, C, D. Correct are A and C.
      const mc = new MultipleChoiceContent(
        [
          { id: 'opt-a', text: 'Opção A' },
          { id: 'opt-b', text: 'Opção B' },
          { id: 'opt-c', text: 'Opção C' },
          { id: 'opt-d', text: 'Opção D' },
        ],
        ['opt-a', 'opt-c']
      );

      it('ADV-MC-01: Full match awards isCorrect: true and earnedScoreRatio: 1.0', () => {
        const res = mc.evaluate(['opt-a', 'opt-c']);
        expect(res.isCorrect).toBe(true);
        expect(res.earnedScoreRatio).toBe(1.0);
        expect(res.detailedResults).toEqual({
          'opt-a': true,
          'opt-b': true,
          'opt-c': true,
          'opt-d': true,
        });
      });

      it('ADV-MC-02: Partial scoring: subset of correct options receives partial credit', () => {
        // Selecting only 'opt-a':
        // opt-a: marked & expected -> correct (1)
        // opt-b: not marked & not expected -> correct (1)
        // opt-c: not marked & expected -> incorrect (0)
        // opt-d: not marked & not expected -> correct (1)
        // Total: 3/4 = 0.75
        const res = mc.evaluate(['opt-a']);
        expect(res.isCorrect).toBe(false);
        expect(res.earnedScoreRatio).toBe(0.75);
        expect(res.detailedResults?.['opt-a']).toBe(true);
        expect(res.detailedResults?.['opt-c']).toBe(false);
      });

      it('ADV-MC-03: Penalization for wrong options: incorrect selections reduce score', () => {
        // Selecting 'opt-a' (correct) and 'opt-b' (wrong):
        // opt-a: marked & expected -> 1
        // opt-b: marked & not expected -> 0 (penalized!)
        // opt-c: not marked & expected -> 0
        // opt-d: not marked & not expected -> 1
        // Total: 2/4 = 0.50
        const res = mc.evaluate(['opt-a', 'opt-b']);
        expect(res.isCorrect).toBe(false);
        expect(res.earnedScoreRatio).toBe(0.5);
      });

      it('ADV-MC-04: Select-all vs Select-none attacks', () => {
        // Select all 4 options:
        // opt-a: marked (1)
        // opt-b: marked (0)
        // opt-c: marked (1)
        // opt-d: marked (0)
        // Total: 2/4 = 0.50, isCorrect: false
        const selectAll = mc.evaluate(['opt-a', 'opt-b', 'opt-c', 'opt-d']);
        expect(selectAll.isCorrect).toBe(false);
        expect(selectAll.earnedScoreRatio).toBe(0.5);

        // Select none ([]):
        // opt-a: not marked (0)
        // opt-b: not marked (1)
        // opt-c: not marked (0)
        // opt-d: not marked (1)
        // Total: 2/4 = 0.50, isCorrect: false
        const selectNone = mc.evaluate([]);
        expect(selectNone.isCorrect).toBe(false);
        expect(selectNone.earnedScoreRatio).toBe(0.5);

        // Completely inverted selection: choose all wrong ones ('opt-b', 'opt-d')
        // opt-a: 0, opt-b: 0, opt-c: 0, opt-d: 0
        // Total: 0/4 = 0.0
        const inverted = mc.evaluate(['opt-b', 'opt-d']);
        expect(inverted.isCorrect).toBe(false);
        expect(inverted.earnedScoreRatio).toBe(0.0);
      });

      it('ADV-MC-05: Submitting duplicates is cleanly deduplicated without inflating score', () => {
        const res = mc.evaluate(['opt-a', 'opt-a', 'opt-c', 'opt-c']);
        expect(res.isCorrect).toBe(true);
        expect(res.earnedScoreRatio).toBe(1.0);
      });

      it('ADV-MC-06: Malformed inputs (null, undefined, string, numbers) handled safely without throwing', () => {
        const malformed = [null, undefined, 'opt-a', 42, { 0: 'opt-a' }];
        for (const input of malformed) {
          const res = mc.evaluate(input);
          expect(res.isCorrect).toBe(false);
          // Treats as empty array: 2/4 options correctly unmarked
          expect(res.earnedScoreRatio).toBe(0.5);
        }
      });

      it('ADV-MC-07: Construction invariant stress testing (Q-10, Q-11)', () => {
        // Empty correctOptionIds
        expect(
          () =>
            new MultipleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              []
            )
        ).toThrow(InvariantViolationException);

        // Correct ID not in options
        expect(
          () =>
            new MultipleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              ['ghost-id']
            )
        ).toThrow(InvariantViolationException);

        // Duplicate correct option ID
        expect(
          () =>
            new MultipleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              ['1', '1']
            )
        ).toThrow(InvariantViolationException);
      });
    });

    describe('2.3 TrueFalseContent Adversarial Tests', () => {
      it('ADV-TF-01: Single-item true/false boolean evaluation and malformed inputs', () => {
        const tf = new TrueFalseContent([
          { id: 'tf-1', statement: 'O princípio da impessoalidade veda promoção pessoal.', isTrue: true },
        ]);

        // Exact boolean
        expect(tf.evaluate(true).isCorrect).toBe(true);
        expect(tf.evaluate(true).earnedScoreRatio).toBe(1.0);
        expect(tf.evaluate(false).isCorrect).toBe(false);
        expect(tf.evaluate(false).earnedScoreRatio).toBe(0.0);

        // Object format for single item
        expect(tf.evaluate({ 'tf-1': true }).isCorrect).toBe(true);
        expect(tf.evaluate({ 'tf-1': false }).isCorrect).toBe(false);

        // Non-boolean malformed inputs: "true", 1, null, undefined
        const malformed = ['true', 'false', 1, 0, null, undefined, [], {}];
        for (const val of malformed) {
          const res = tf.evaluate(val);
          expect(res.isCorrect).toBe(false);
          expect(res.earnedScoreRatio).toBe(0.0);
        }
      });

      it('ADV-TF-02: Multi-item assertivas: partial grading, missing keys, and inverted responses', () => {
        const tf = new TrueFalseContent([
          { id: 'item-1', statement: 'Assertiva 1', isTrue: true },
          { id: 'item-2', statement: 'Assertiva 2', isTrue: false },
          { id: 'item-3', statement: 'Assertiva 3', isTrue: true },
          { id: 'item-4', statement: 'Assertiva 4', isTrue: true },
        ]);

        // 100% Correct
        const full = tf.evaluate({
          'item-1': true,
          'item-2': false,
          'item-3': true,
          'item-4': true,
        });
        expect(full.isCorrect).toBe(true);
        expect(full.earnedScoreRatio).toBe(1.0);

        // 50% Partial: only 2 correct
        const half = tf.evaluate({
          'item-1': true,
          'item-2': false,
          'item-3': false, // wrong
          'item-4': false, // wrong
        });
        expect(half.isCorrect).toBe(false);
        expect(half.earnedScoreRatio).toBe(0.5);

        // Incomplete dictionary (missing keys for item-3 and item-4)
        const missing = tf.evaluate({
          'item-1': true,
          'item-2': false,
        });
        expect(missing.isCorrect).toBe(false);
        expect(missing.earnedScoreRatio).toBe(0.5);

        // Inverted: all 4 answers opposite
        const inverted = tf.evaluate({
          'item-1': false,
          'item-2': true,
          'item-3': false,
          'item-4': false,
        });
        expect(inverted.isCorrect).toBe(false);
        expect(inverted.earnedScoreRatio).toBe(0.0);

        // Extra keys do not break evaluation
        const extraKeys = tf.evaluate({
          'item-1': true,
          'item-2': false,
          'item-3': true,
          'item-4': true,
          'injected-key': true,
        });
        expect(extraKeys.isCorrect).toBe(true);
        expect(extraKeys.earnedScoreRatio).toBe(1.0);
      });

      it('ADV-TF-03: Construction invariant stress testing (Q-02)', () => {
        // Empty items
        expect(() => new TrueFalseContent([])).toThrow(InvariantViolationException);

        // Empty ID
        expect(
          () => new TrueFalseContent([{ id: '', statement: 'Valid statement', isTrue: true }])
        ).toThrow(InvariantViolationException);

        // Duplicate IDs
        expect(
          () =>
            new TrueFalseContent([
              { id: 'dup', statement: 'Stmt 1', isTrue: true },
              { id: 'dup', statement: 'Stmt 2', isTrue: false },
            ])
        ).toThrow(InvariantViolationException);

        // Empty statement
        expect(
          () => new TrueFalseContent([{ id: 'id-1', statement: '   ', isTrue: true }])
        ).toThrow(InvariantViolationException);
      });
    });

    describe('2.4 AssertionReasoningContent Adversarial Tests', () => {
      const permutations: AssertionReasonRelation[] = [
        'BOTH_TRUE_REASON_EXPLAINS',
        'BOTH_TRUE_REASON_DOES_NOT_EXPLAIN',
        'ASSERTION_TRUE_REASON_FALSE',
        'ASSERTION_FALSE_REASON_TRUE',
        'BOTH_FALSE',
      ];

      it.each(permutations)(
        'ADV-AR-01: Verifies permutation %s evaluates correctly against itself and rejects others',
        (relation) => {
          const ar = new AssertionReasoningContent('Asserção Proposição', 'Razão Proposição', relation);

          // Matching relation
          const ok = ar.evaluate(relation);
          expect(ok.isCorrect).toBe(true);
          expect(ok.earnedScoreRatio).toBe(1.0);
          expect(ok.feedback).toBe('Relação causal identificada corretamente!');

          // Trimming should also work
          const okTrimmed = ar.evaluate(`  ${relation}  \n`);
          expect(okTrimmed.isCorrect).toBe(true);

          // All other permutations must fail
          for (const other of permutations) {
            if (other !== relation) {
              const fail = ar.evaluate(other);
              expect(fail.isCorrect).toBe(false);
              expect(fail.earnedScoreRatio).toBe(0.0);
              expect(fail.feedback).toBe('Relação causal incorreta.');
            }
          }
        }
      );

      it('ADV-AR-02: Malformed and case-divergent submissions safely fail', () => {
        const ar = new AssertionReasoningContent(
          'Asserção',
          'Razão',
          'BOTH_TRUE_REASON_EXPLAINS'
        );

        // Lowercase should fail (strict enum relation)
        expect(ar.evaluate('both_true_reason_explains').isCorrect).toBe(false);

        // Malformed inputs
        const malformed = ['', '   ', 'INVALID_RELATION', null, undefined, 123, {}, []];
        for (const input of malformed) {
          const res = ar.evaluate(input);
          expect(res.isCorrect).toBe(false);
          expect(res.earnedScoreRatio).toBe(0.0);
        }
      });

      it('ADV-AR-03: Construction invariant stress testing (Q-02)', () => {
        // Empty assertion
        expect(
          () =>
            new AssertionReasoningContent('', 'Razão Válida', 'BOTH_TRUE_REASON_EXPLAINS')
        ).toThrow(InvariantViolationException);

        // Empty reason
        expect(
          () =>
            new AssertionReasoningContent('Asserção Válida', '   ', 'BOTH_TRUE_REASON_EXPLAINS')
        ).toThrow(InvariantViolationException);

        // Invalid relationType
        expect(
          () =>
            new AssertionReasoningContent(
              'Asserção',
              'Razão',
              'BOGUS_RELATION' as AssertionReasonRelation
            )
        ).toThrow(InvariantViolationException);
      });
    });

    describe('2.5 OpenEndedContent Adversarial Tests', () => {
      const oe = new OpenEndedContent('Gabarito Oficial do Concurso', {
        expectedKeywords: ['legalidade', 'impessoalidade', 'moralidade', 'publicidade', 'eficiência'],
        maxScore: 10,
      });

      it('ADV-OE-01: Case insensitivity: identifies keywords regardless of casing', () => {
        const submitted =
          'Os princípios expressos no art. 37 são: LEGALIDADE, Impessoalidade, MoRaLiDaDe, PUBLICIDADE e Eficiência.';
        const res = oe.evaluate(submitted);
        expect(res.isCorrect).toBe(true);
        expect(res.earnedScoreRatio).toBe(1.0);
        expect(res.requiresManualGrading).toBe(true);
      });

      it('ADV-OE-02: Whitespace and newline tolerance in submitted answer', () => {
        const submitted = `
          \t\tPrincípio da   legalidade... \n
          E também da   moralidade, \n\t
          além da \t eficiência!
        `;
        const res = oe.evaluate(submitted);
        // 3 of 5 keywords matched (legalidade, moralidade, eficiência) = 3/5 = 0.60
        expect(res.earnedScoreRatio).toBeCloseTo(0.6);
        expect(res.isCorrect).toBe(false); // ratio 0.6 < 0.7 threshold
        expect(res.requiresManualGrading).toBe(true);
      });

      it('ADV-OE-03: Keyword matching threshold (70%): ratio >= 0.7 sets isCorrect: true', () => {
        // 4 of 5 keywords = 80% (>= 70%) -> isCorrect: true
        const res4 = oe.evaluate('legalidade impessoalidade moralidade publicidade');
        expect(res4.isCorrect).toBe(true);
        expect(res4.earnedScoreRatio).toBeCloseTo(0.8);

        // 3 of 5 keywords = 60% (< 70%) -> isCorrect: false
        const res3 = oe.evaluate('legalidade impessoalidade moralidade');
        expect(res3.isCorrect).toBe(false);
        expect(res3.earnedScoreRatio).toBeCloseTo(0.6);
      });

      it('ADV-OE-04: Empty, whitespace-only, and malformed answers safely return 0.0 with manual grading flag', () => {
        const malformed = ['', '   ', '\n\t  \r', null, undefined, 42, {}, []];
        for (const input of malformed) {
          const res = oe.evaluate(input);
          expect(res.isCorrect).toBe(false);
          expect(res.earnedScoreRatio).toBe(0.0);
          expect(res.requiresManualGrading).toBe(true);
        }
      });

      it('ADV-OE-05: Construction invariant stress testing (Q-02)', () => {
        // Empty reference answer
        expect(
          () => new OpenEndedContent('', { expectedKeywords: ['chave'], maxScore: 10 })
        ).toThrow(InvariantViolationException);

        // Rubric with empty keywords AND empty criteria
        expect(
          () => new OpenEndedContent('Gabarito', { expectedKeywords: [], maxScore: 10 })
        ).toThrow(InvariantViolationException);

        // Rubric with maxScore <= 0
        expect(
          () =>
            new OpenEndedContent('Gabarito', {
              expectedKeywords: ['chave'],
              maxScore: 0,
            })
        ).toThrow(InvariantViolationException);
      });
    });
  });

  // =========================================================================
  // SECTION 3: UnitOfWork Rollback & State Restoration Attacks (Guardrail 2)
  // =========================================================================
  describe('3. UnitOfWork Rollback Attacks & State Restoration (Guardrail 2)', () => {
    const setupUoW = () => {
      const eventBus = new InProcessEventBus();
      const questionRepo = new InMemoryQuestionRepository();
      const disciplineRepo = new InMemoryDisciplineRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [questionRepo, disciplineRepo]);
      const service = new QuestionApplicationService(questionRepo, uow);

      const publishedEvents: DomainEvent[] = [];
      eventBus.subscribe('QuestionCreated', async (ev) => {
        publishedEvents.push(ev);
      });
      eventBus.subscribe('QuestionActivated', async (ev) => {
        publishedEvents.push(ev);
      });
      eventBus.subscribe('QuestionContentEdited', async (ev) => {
        publishedEvents.push(ev);
      });
      eventBus.subscribe('QuestionStatusChanged', async (ev) => {
        publishedEvents.push(ev);
      });

      return { eventBus, questionRepo, disciplineRepo, uow, service, publishedEvents };
    };

    it('ADV-UOW-01: Question creation rollback: error thrown inside uow.execute() leaves zero ghost drafts in repository', async () => {
      const { service, questionRepo, publishedEvents, uow } = setupUoW();

      // Pre-populate with an existing question
      await service.createQuestionDraft({
        id: 'q-pre-existing',
        statement: 'Questão Pré-existente',
        difficulty: 'easy',
        content: {
          kind: 'single_choice',
          options: [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          correctOptionId: '1',
        },
      });
      expect(await questionRepo.findById('q-pre-existing')).not.toBeNull();
      publishedEvents.length = 0; // Clear setup events

      // Execute transaction that creates a new question and then throws
      await expect(
        uow.execute(async (txId) => {
          const ghostQuestion = Question.createDraft({
            id: 'q-ghost-draft',
            statement: 'Rascunho Fantasma a ser Revertido',
            difficulty: DifficultyLevelVo.easy(),
            content: new SingleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              '1'
            ),
            syncMetadata: makeSync(),
          });
          await questionRepo.save(ghostQuestion, txId);
          uow.collectEventsFrom(ghostQuestion);

          // In-flight assertion: ghost is visible during transaction
          expect(await questionRepo.findById('q-ghost-draft')).not.toBeNull();

          throw new Error('Simulated atomic transaction crash!');
        })
      ).rejects.toThrow('Simulated atomic transaction crash!');

      // Post-rollback assertions:
      // 1. Ghost question must be completely purged from repository
      expect(await questionRepo.findById('q-ghost-draft')).toBeNull();

      // 2. Pre-existing question must remain intact
      const preExisting = await questionRepo.findById('q-pre-existing');
      expect(preExisting).not.toBeNull();
      expect(preExisting?.statement).toBe('Questão Pré-existente');

      // 3. Exactly ZERO events published from failed transaction
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-UOW-02: Question update rollback: restoring original version and statement on transaction error', async () => {
      const { service, questionRepo, publishedEvents, uow } = setupUoW();

      // Pre-populate question
      await service.createQuestion({
        id: 'q-to-mutate',
        statement: 'Enunciado Original V1',
        difficulty: 'medium',
        kind: 'single_choice',
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correctOptionId: 'a',
        classifications: [{ disciplineId: 'disc-dir', isPrimary: true }],
      });
      publishedEvents.length = 0;

      const before = await questionRepo.findById('q-to-mutate');
      expect(before?.version).toBe(1);
      expect(before?.statement).toBe('Enunciado Original V1');

      // Transaction that mutates question and crashes
      await expect(
        uow.execute(async (txId) => {
          const q = await questionRepo.findById('q-to-mutate');
          expect(q).not.toBeNull();
          q!.updateStatement('Enunciado Ilegal V2', makeSync());
          await questionRepo.save(q!, txId);
          uow.collectEventsFrom(q!);

          throw new Error('Explosion before commit!');
        })
      ).rejects.toThrow('Explosion before commit!');

      // Post-rollback assertion: state restored to V1
      const after = await questionRepo.findById('q-to-mutate');
      expect(after).not.toBeNull();
      expect(after?.version).toBe(1);
      expect(after?.statement).toBe('Enunciado Original V1');

      // Zero events emitted
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-UOW-03: Question deletion rollback: restores deleted question on error', async () => {
      const { service, questionRepo, uow } = setupUoW();

      await service.createQuestion({
        id: 'q-to-delete',
        statement: 'Questão a Deletar',
        difficulty: 'easy',
        kind: 'single_choice',
        options: [
          { id: '1', text: 'A' },
          { id: '2', text: 'B' },
        ],
        correctOptionId: '1',
        classifications: [{ disciplineId: 'disc-dir', isPrimary: true }],
      });

      await expect(
        uow.execute(async (txId) => {
          await questionRepo.delete('q-to-delete', txId);
          expect(await questionRepo.findById('q-to-delete')).toBeNull();
          throw new Error('Crash after delete!');
        })
      ).rejects.toThrow('Crash after delete!');

      // Repository must restore deleted question
      const restored = await questionRepo.findById('q-to-delete');
      expect(restored).not.toBeNull();
      expect(restored?.statement).toBe('Questão a Deletar');
    });

    it('ADV-UOW-04: Multi-repository atomic rollback: simultaneously rolls back Question and Discipline repositories', async () => {
      const { questionRepo, disciplineRepo, uow, publishedEvents } = setupUoW();

      // Setup initial entities in both repos
      const disc1 = Discipline.create({
        id: 'disc-init',
        name: 'Direito Administrativo',
        syncMetadata: makeSync(),
      });
      await disciplineRepo.save(disc1);

      const q1 = Question.createDraft({
        id: 'q-init',
        statement: 'Questão Inicial',
        difficulty: DifficultyLevelVo.easy(),
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q1);

      // Attempt cross-repository transaction that fails
      await expect(
        uow.execute(async (txId) => {
          // Add discipline 2
          const disc2 = Discipline.create({
            id: 'disc-new',
            name: 'Direito Constitucional',
            syncMetadata: makeSync(),
          });
          await disciplineRepo.save(disc2, txId);
          uow.collectEventsFrom(disc2);

          // Add question 2
          const q2 = Question.createDraft({
            id: 'q-new',
            statement: 'Questão Nova',
            difficulty: DifficultyLevelVo.hard(),
            content: new SingleChoiceContent(
              [
                { id: '1', text: 'A' },
                { id: '2', text: 'B' },
              ],
              '1'
            ),
            syncMetadata: makeSync(),
          });
          await questionRepo.save(q2, txId);
          uow.collectEventsFrom(q2);

          throw new Error('Multi-repo rollback error!');
        })
      ).rejects.toThrow('Multi-repo rollback error!');

      // Assertions across BOTH repositories:
      // In disciplineRepo: 'disc-new' is purged, 'disc-init' is intact
      expect(await disciplineRepo.findById('disc-new')).toBeNull();
      expect(await disciplineRepo.findById('disc-init')).not.toBeNull();

      // In questionRepo: 'q-new' is purged, 'q-init' is intact
      expect(await questionRepo.findById('q-new')).toBeNull();
      expect(await questionRepo.findById('q-init')).not.toBeNull();

      // Zero events emitted
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-UOW-05: QuestionApplicationService rollback on publishing error prevents state transition to ACTIVE', async () => {
      const { service, questionRepo, publishedEvents } = setupUoW();

      const draft = await service.createQuestionDraft({
        id: 'q-draft-pub-fail',
        statement: 'Rascunho para falha de ativação',
        difficulty: 'medium',
        content: {
          kind: 'single_choice',
          options: [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          correctOptionId: '1',
        },
      });
      expect(draft.status).toBe('DRAFT');
      publishedEvents.length = 0;

      // Attempt publishing with empty classifications (violates Q-06)
      await expect(
        service.publishQuestion({
          questionId: 'q-draft-pub-fail',
          classifications: [],
        })
      ).rejects.toThrow(InvariantViolationException);

      // Question must still be in DRAFT state
      const inRepo = await questionRepo.findById('q-draft-pub-fail');
      expect(inRepo?.status).toBe('DRAFT');
      expect(inRepo?.isEligibleForSimulation()).toBe(false);

      // 0 QuestionActivated events emitted
      expect(publishedEvents.filter((e) => e.eventName === 'QuestionActivated').length).toBe(0);
    });

    it('ADV-UOW-06: Concurrency attack: calling uow.begin() while a transaction is active strictly throws', async () => {
      const { uow } = setupUoW();

      const tx1 = await uow.begin();
      expect(tx1).toBeDefined();

      // Calling begin again before commit/rollback must throw
      await expect(uow.begin()).rejects.toThrow(/already active/);

      await uow.rollback();
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-07: Manual rollback discards staged events: next transaction does NOT leak discarded events', async () => {
      const { uow, publishedEvents } = setupUoW();

      // Tx 1: stage events and rollback
      await uow.begin();
      uow.addDomainEvents([
        {
          eventId: 'evt-discarded-1',
          eventName: 'QuestionCreated',
          aggregateId: 'q-discarded',
          occurredAt: new Date().toISOString(),
        },
      ]);
      await uow.rollback();

      expect(publishedEvents.length).toBe(0);

      // Tx 2: clean transaction that succeeds
      await uow.execute(async () => {
        uow.addDomainEvents([
          {
            eventId: 'evt-legit-2',
            eventName: 'QuestionActivated',
            aggregateId: 'q-legit',
            occurredAt: new Date().toISOString(),
          },
        ]);
      });

      // Only the legit event from Tx 2 should have been published
      expect(publishedEvents.length).toBe(1);
      expect(publishedEvents[0].eventId).toBe('evt-legit-2');
      expect(publishedEvents[0].eventName).toBe('QuestionActivated');
    });
  });
});
