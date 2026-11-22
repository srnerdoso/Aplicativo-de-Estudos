import { describe, it, expect } from 'vitest';
import { Question } from '../Question';
import {
  MultipleChoiceContent,
  SingleChoiceContent,
  TrueFalseContent,
} from '../QuestionContent';
import { QuestionSnapshot } from '../QuestionSnapshot';
import { ThematicClassification } from '../ThematicClassification';
import { Attempt } from '../../simulation/Attempt';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { buildAttemptOptionSeed } from '../OptionShuffler';

function makeSync(id: string): SyncMetadata {
  return SyncMetadata.createInitial('1000-0001-dev1', `hash-${id}`);
}

function makeClassification(): ThematicClassification {
  return new ThematicClassification({
    disciplineId: 'disc-1',
    subjectId: null,
    subtopicId: null,
    isPrimary: true,
  });
}

describe('QuestionSnapshot Shuffling & Attempt Evaluation Invariance (Issue #27)', () => {
  it('shuffles single_choice options deterministically while keeping pinned options at their original index', () => {
    const q = Question.createPublished({
      id: 'q-pin-1',
      statement: 'Qual a capital?',
      content: new SingleChoiceContent(
        [
          { id: 'A', text: 'Brasília' },
          { id: 'B', text: 'Rio de Janeiro' },
          { id: 'C', text: 'São Paulo' },
          { id: 'D', text: 'Nenhuma das anteriores', pinned: true },
        ],
        'A'
      ),
      difficulty: 'easy',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-pin-1'),
    });

    const snap = q.toSnapshot({ optionSeed: 'att-1:q-pin-1' });
    expect(snap.optionOrder).toBeDefined();
    expect(snap.optionOrder).toHaveLength(4);
    expect(snap.optionOrder?.[3]).toBe('D');
    expect(snap.options[3].id).toBe('D');
    expect(snap.getOrderedOptions().map((o) => o.id)).toEqual(snap.optionOrder);
  });

  it('does not shuffle true_false questions or questions with shuffleLocked: true', () => {
    const lockedQ = Question.createPublished({
      id: 'q-lock-1',
      statement: 'Ordem cronológica:',
      content: new SingleChoiceContent(
        [
          { id: 'A', text: '1900' },
          { id: 'B', text: '1950' },
          { id: 'C', text: '2000' },
          { id: 'D', text: '2020' },
        ],
        'B',
        true
      ),
      difficulty: 'medium',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-lock-1'),
    });

    const lockedSnap = lockedQ.toSnapshot({ optionSeed: 'att-1:q-lock-1' });
    expect(lockedSnap.shuffleLocked).toBe(true);
    expect(lockedSnap.options.map((o) => o.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(lockedSnap.getOrderedOptions().map((o) => o.id)).toEqual(['A', 'B', 'C', 'D']);

    const tfQ = Question.createPublished({
      id: 'q-tf-1',
      statement: 'Julgue o item:',
      content: new TrueFalseContent([
        { id: 'item-1', statement: 'A Terra é redonda.', isTrue: true },
      ]),
      difficulty: 'easy',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-tf-1'),
    });

    const tfSnap = tfQ.toSnapshot({ optionSeed: 'att-1:q-tf-1' });
    expect(tfSnap.optionOrder).toBeUndefined();
    expect(tfSnap.trueFalseValue).toBe(true);
  });

  it('evaluates single_choice and multiple_choice identically by optionId regardless of optionOrder', () => {
    const scQ = Question.createPublished({
      id: 'q-sc-eval',
      statement: 'Single choice eval',
      content: new SingleChoiceContent(
        [
          { id: 'opt-1', text: 'Um' },
          { id: 'opt-2', text: 'Dois' },
          { id: 'opt-3', text: 'Três' },
          { id: 'opt-4', text: 'Quatro' },
        ],
        'opt-3'
      ),
      difficulty: 'medium',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-sc-eval'),
    });

    const mcQ = Question.createPublished({
      id: 'q-mc-eval',
      statement: 'Multiple choice eval',
      content: new MultipleChoiceContent(
        [
          { id: 'm1', text: 'M1' },
          { id: 'm2', text: 'M2' },
          { id: 'm3', text: 'M3' },
          { id: 'm4', text: 'M4' },
        ],
        ['m2', 'm4']
      ),
      difficulty: 'medium',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-mc-eval'),
    });

    const attempt = Attempt.start({
      id: 'att-eval-1',
      simulationId: 'sim-1',
      questions: [scQ, mcQ],
      syncMetadata: makeSync('att-eval-1'),
    });

    expect(attempt.responses[0].snapshot.optionOrder).toBeDefined();
    expect(attempt.responses[1].snapshot.optionOrder).toBeDefined();

    attempt.submitAnswer('q-sc-eval', { kind: 'single_choice', selectedOptionId: 'opt-3' });
    attempt.submitAnswer('q-mc-eval', { kind: 'multiple_choice', selectedOptionIds: ['m4', 'm2'] });
    attempt.finish(makeSync('att-eval-1-fin'));

    expect(attempt.scorePercentage).toBe(100);
    expect(attempt.responses[0].isCorrect).toBe(true);
    expect(attempt.responses[1].isCorrect).toBe(true);
  });

  it('produces independent option orders across distinct attempts while preserving order on same seed', () => {
    const q = Question.createPublished({
      id: 'q-multi-att',
      statement: 'Multi attempt',
      content: new SingleChoiceContent(
        [
          { id: 'A', text: 'Alt A' },
          { id: 'B', text: 'Alt B' },
          { id: 'C', text: 'Alt C' },
          { id: 'D', text: 'Alt D' },
        ],
        'A'
      ),
      difficulty: 'medium',
      classifications: [makeClassification()],
      syncMetadata: makeSync('q-multi-att'),
    });

    const orders = new Set<string>();
    for (let i = 1; i <= 8; i++) {
      const snap = q.toSnapshot({ optionSeed: buildAttemptOptionSeed(`att-${i}`, q.id) });
      orders.add(snap.optionOrder?.join(',') ?? '');
    }
    expect(orders.size).toBeGreaterThan(1);

    const snapA = q.toSnapshot({ optionSeed: buildAttemptOptionSeed('att-same', q.id) });
    const snapB = q.toSnapshot({ optionSeed: buildAttemptOptionSeed('att-same', q.id) });
    expect(snapA.optionOrder).toEqual(snapB.optionOrder);
  });

  it('supports legacy QuestionSnapshot without optionOrder via getOrderedOptions()', () => {
    const legacySnap = QuestionSnapshot.create({
      questionId: 'q-legacy',
      version: 1,
      questionType: 'single_choice',
      statement: 'Legacy',
      statementFormat: 'PLAIN_TEXT',
      difficulty: 'EASY',
      options: [
        { id: 'A', text: 'Alpha' },
        { id: 'B', text: 'Beta' },
        { id: 'C', text: 'Gamma' },
      ],
      correctOptionId: 'B',
      contentData: {},
      classifications: [],
      capturedAt: new Date().toISOString(),
    });

    expect(legacySnap.optionOrder).toBeUndefined();
    expect(legacySnap.getOrderedOptions().map((o) => o.id)).toEqual(['A', 'B', 'C']);
  });
});
