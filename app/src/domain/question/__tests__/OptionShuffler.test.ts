import { describe, it, expect } from 'vitest';
import {
  buildAttemptOptionSeed,
  createStandaloneOptionOrder,
  orderOptionsByIds,
  shuffleOptions,
} from '../OptionShuffler';
import { Question } from '../Question';
import { SingleChoiceContent } from '../QuestionContent';
import { ThematicClassification } from '../ThematicClassification';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { SelectionCriteria } from '../../simulation/SelectionCriteria';
import { QuestionSelectionService } from '../../simulation/QuestionSelectionService';

function createEligibleQuestion(id: string): Question {
  const sync = SyncMetadata.createInitial(`rev-${id}`, `hash-${id}`, '2026-11-21T12:00:00.000Z');
  const q = Question.createDraft({
    id,
    originKind: 'manual',
    difficulty: 'medium',
    statement: `Enunciado ${id}`,
    content: new SingleChoiceContent(
      [
        { id: 'A', text: 'Alt A' },
        { id: 'B', text: 'Alt B' },
        { id: 'C', text: 'Alt C' },
        { id: 'D', text: 'Alt D' },
      ],
      'A'
    ),
    classifications: [
      new ThematicClassification({
        disciplineId: 'disc-1',
        subjectId: null,
        subtopicId: null,
        isPrimary: true,
      }),
    ],
    syncMetadata: sync,
  });
  q.publish(q.classifications, sync);
  return q;
}

describe('OptionShuffler & SeededPrng (Issue #27)', () => {
  it('returns an exact permutation of optionIds without duplicates', () => {
    const ids = ['A', 'B', 'C', 'D'];
    const result = shuffleOptions(ids, new Set(), 'att-1:q-1');
    expect(result).toHaveLength(ids.length);
    expect(new Set(result).size).toBe(ids.length);
    expect([...result].sort()).toEqual([...ids].sort());
  });

  it('is deterministic for the same seed and varies across distinct seeds', () => {
    const ids = ['A', 'B', 'C', 'D'];
    const first = shuffleOptions(ids, new Set(), 'att-1:q-1');
    const second = shuffleOptions(ids, new Set(), 'att-1:q-1');
    expect(first).toEqual(second);

    const seenOrders = new Set<string>();
    for (let i = 1; i <= 10; i++) {
      seenOrders.add(shuffleOptions(ids, new Set(), buildAttemptOptionSeed(`att-${i}`, 'q-1')).join(','));
    }
    expect(seenOrders.size).toBeGreaterThan(1);
  });

  it('distributes options uniformly across position 0 without positional bias', () => {
    const ids = ['A', 'B', 'C', 'D'];
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < 400; i++) {
      const shuffled = shuffleOptions(ids, new Set(), `attempt-${i}:question-bias`);
      counts[shuffled[0]] += 1;
    }
    for (const id of ids) {
      expect(counts[id]).toBeGreaterThanOrEqual(60);
      expect(counts[id]).toBeLessThanOrEqual(140);
    }
  });

  it('keeps pinned options fixed at their original indices', () => {
    const ids = ['A', 'B', 'C', 'D'];
    for (let i = 0; i < 50; i++) {
      const result = shuffleOptions(ids, new Set(['D']), `seed-pinned-${i}`);
      expect(result[3]).toBe('D');
      expect([...result].sort()).toEqual(['A', 'B', 'C', 'D']);
    }

    for (let i = 0; i < 30; i++) {
      const multiPinned = shuffleOptions(ids, new Set(['A', 'D']), `seed-multi-${i}`);
      expect(multiPinned[0]).toBe('A');
      expect(multiPinned[3]).toBe('D');
      expect([multiPinned[1], multiPinned[2]].sort()).toEqual(['B', 'C']);
    }
  });

  it('handles edge cases: empty, single option, and all options pinned', () => {
    expect(shuffleOptions([], new Set(), 's1')).toEqual([]);
    expect(shuffleOptions(['A'], new Set(), 's1')).toEqual(['A']);
    expect(shuffleOptions(['A', 'B', 'C'], new Set(['A', 'B', 'C']), 's1')).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('orders options by orderedIds and safely falls back when orderedIds is absent or invalid', () => {
    const opts = [
      { id: 'A', text: 'One' },
      { id: 'B', text: 'Two' },
      { id: 'C', text: 'Three' },
    ];
    expect(orderOptionsByIds(opts, ['C', 'A', 'B']).map((o) => o.id)).toEqual(['C', 'A', 'B']);
    expect(orderOptionsByIds(opts, undefined).map((o) => o.id)).toEqual(['A', 'B', 'C']);
    expect(orderOptionsByIds(opts, ['C', 'A']).map((o) => o.id)).toEqual(['A', 'B', 'C']);
    expect(orderOptionsByIds(opts, ['C', 'X', 'B']).map((o) => o.id)).toEqual(['A', 'B', 'C']);
  });

  it('creates standalone option order respecting pinned items', () => {
    const order = createStandaloneOptionOrder(['A', 'B', 'C', 'D'], new Set(['D']), 'session-1');
    expect(order).toHaveLength(4);
    expect(order[3]).toBe('D');
  });

  it('QuestionSelectionService.selectEligibleQuestions is deterministic when randomize=true and seed is provided', () => {
    const candidates = Array.from({ length: 12 }, (_, idx) =>
      createEligibleQuestion(`q-${idx + 1}`)
    );
    const criteria = SelectionCriteria.create({
      nodeRefs: [],
      requestedCount: 8,
      randomize: true,
      seed: 'sim-seed-42',
    });

    const run1 = QuestionSelectionService.selectEligibleQuestions(candidates, criteria).map(
      (q) => q.id
    );
    const run2 = QuestionSelectionService.selectEligibleQuestions(candidates, criteria).map(
      (q) => q.id
    );
    expect(run1).toEqual(run2);
    expect(run1).toHaveLength(8);
  });
});
