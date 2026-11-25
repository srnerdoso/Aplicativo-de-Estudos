import { describe, expect, it } from 'vitest';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { InvariantViolationException } from '../../shared/DomainException';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../../question/Question';
import { SingleChoiceContent } from '../../question/QuestionContent';
import { QuestionSnapshot } from '../../question/QuestionSnapshot';
import { ThematicClassification } from '../../question/ThematicClassification';
import { Attempt } from '../Attempt';
import { AttemptComparisonService } from '../AttemptComparisonService';
import { OpenAnswerEvaluation, QuestionResponse } from '../QuestionResponse';
import { QuestionSelectionService } from '../QuestionSelectionService';
import { SelectionCriteria } from '../SelectionCriteria';

const sync = SyncMetadata.createInitial('hlc-1', 'hash-1');

function makeQuestion(
  id: string,
  disciplineId: string,
  subjectId: string | null = 'sub-1'
): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: 'Option A' },
      { id: 'opt-b', text: 'Option B' },
    ],
    'opt-a'
  );
  return Question.createPublished({
    id,
    statement: `Statement for ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty: DifficultyLevelVo.medium(),
    classifications: [
      new ThematicClassification({
        disciplineId,
        subjectId,
        subtopicId: null,
        isPrimary: true,
      }),
    ],
    originKind: 'manual',
    syncMetadata: sync,
  });
}

function makeOpenEndedSnapshot(id: string): QuestionSnapshot {
  return QuestionSnapshot.create({
    questionId: id,
    version: 1,
    questionType: 'open_ended',
    statement: 'Explain DDD.',
    statementFormat: 'PLAIN_TEXT',
    difficulty: 'HARD',
    openEndedRubric: { expectedKeywords: ['aggregate', 'domain'], maxScore: 1.0 },
    contentData: {},
    classifications: [
      { disciplineId: 'disc-1', subjectId: 'sub-1', subtopicId: null, isPrimary: true },
    ],
    capturedAt: '2026-11-25T10:00:00Z',
  });
}

function makeSingleChoiceSnapshot(id: string): QuestionSnapshot {
  return QuestionSnapshot.create({
    questionId: id,
    version: 1,
    questionType: 'single_choice',
    statement: '2 + 2 = ?',
    statementFormat: 'PLAIN_TEXT',
    difficulty: 'EASY',
    options: [
      { id: 'opt-1', text: '4' },
      { id: 'opt-2', text: '5' },
    ],
    correctOptionId: 'opt-1',
    contentData: {},
    classifications: [
      { disciplineId: 'disc-1', subjectId: 'sub-1', subtopicId: null, isPrimary: true },
    ],
    capturedAt: '2026-11-25T10:00:00Z',
  });
}

describe('BC-02 Domain Invariants & Features', () => {
  describe('QuestionSelectionService (S-03, S-04, DS-05)', () => {
    it('enforces S-03 when allowMixedDisciplines is false and multiple disciplines in nodeRefs', () => {
      const q1 = makeQuestion('q-1', 'disc-1', 'sub-1');
      const q2 = makeQuestion('q-2', 'disc-2', 'sub-2');
      const criteria = SelectionCriteria.create({
        nodeRefs: [
          new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: null, subtopicId: null }),
          new KnowledgeNodeRef({ disciplineId: 'disc-2', subjectId: null, subtopicId: null }),
        ],
        requestedCount: 2,
        allowMixedDisciplines: false,
        randomize: false,
      });

      expect(() =>
        QuestionSelectionService.selectEligibleQuestions([q1, q2], criteria)
      ).toThrow(InvariantViolationException);
    });

    it('enforces S-03 by restricting pool to a single discipline when nodeRefs is empty and allowMixedDisciplines is false', () => {
      const q1 = makeQuestion('q-1', 'disc-1', 'sub-1');
      const q2 = makeQuestion('q-2', 'disc-2', 'sub-2');
      const q3 = makeQuestion('q-3', 'disc-1', 'sub-3');
      const criteria = SelectionCriteria.create({
        nodeRefs: [],
        requestedCount: 5,
        allowMixedDisciplines: false,
        randomize: false,
      });

      const selected = QuestionSelectionService.selectEligibleQuestions([q1, q2, q3], criteria);
      expect(selected.map((q) => q.id)).toEqual(['q-1', 'q-3']);
    });

    it('enforces S-04 when allowMixedSubjects is false and multiple subjects in nodeRefs', () => {
      const q1 = makeQuestion('q-1', 'disc-1', 'sub-1');
      const q2 = makeQuestion('q-2', 'disc-1', 'sub-2');
      const criteria = SelectionCriteria.create({
        nodeRefs: [
          new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: 'sub-1', subtopicId: null }),
          new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: 'sub-2', subtopicId: null }),
        ],
        requestedCount: 2,
        allowMixedSubjects: false,
        randomize: false,
      });

      expect(() =>
        QuestionSelectionService.selectEligibleQuestions([q1, q2], criteria)
      ).toThrow(InvariantViolationException);
    });

    it('enforces S-04 by restricting pool to a single subject when allowMixedSubjects is false', () => {
      const q1 = makeQuestion('q-1', 'disc-1', 'sub-1');
      const q2 = makeQuestion('q-2', 'disc-1', 'sub-2');
      const q3 = makeQuestion('q-3', 'disc-1', 'sub-1');
      const criteria = SelectionCriteria.create({
        nodeRefs: [
          new KnowledgeNodeRef({ disciplineId: 'disc-1', subjectId: null, subtopicId: null }),
        ],
        requestedCount: 5,
        allowMixedSubjects: false,
        randomize: false,
      });

      const selected = QuestionSelectionService.selectEligibleQuestions([q1, q2, q3], criteria);
      expect(selected.map((q) => q.id)).toEqual(['q-1', 'q-3']);
    });

    it('applies prioritized union when multiple history filters are enabled (DS-05)', () => {
      const qWeak = makeQuestion('q-weak', 'disc-1', 'sub-weak');
      const qWrong = makeQuestion('q-wrong', 'disc-1', 'sub-ok');
      const qUnanswered = makeQuestion('q-new', 'disc-1', 'sub-ok');
      const qAnsweredCorrect = makeQuestion('q-done', 'disc-1', 'sub-ok');

      const criteria = SelectionCriteria.create({
        nodeRefs: [],
        requestedCount: 3,
        weakPointsOnly: true,
        previouslyWrong: true,
        onlyUnanswered: true,
        randomize: false,
      });

      const selected = QuestionSelectionService.selectEligibleQuestions(
        [qAnsweredCorrect, qUnanswered, qWrong, qWeak],
        criteria,
        {
          weakPointNodeIds: new Set(['sub-weak']),
          previouslyWrongQuestionIds: new Set(['q-wrong']),
          previouslyAnsweredQuestionIds: new Set(['q-weak', 'q-wrong', 'q-done']),
        }
      );

      expect(selected.map((q) => q.id)).toEqual(['q-weak', 'q-wrong', 'q-new']);
    });
  });

  describe('QuestionResponse snapshot compatibility (A-03)', () => {
    it('throws A-03 when submitted answer kind does not match snapshot.questionType', () => {
      const snap = makeSingleChoiceSnapshot('q-1');
      const resp = new QuestionResponse({
        questionId: 'q-1',
        positionIndex: 0,
        snapshot: snap,
        submittedAnswer: null,
        isCorrect: null,
        scoreAwarded: 0,
        timeSpentSeconds: 0,
        flaggedForReview: false,
        answeredAt: null,
      });

      expect(() =>
        resp.submitAnswer({ kind: 'true_false', value: true }, 5)
      ).toThrow(InvariantViolationException);
    });

    it('throws A-03 when selectedOptionId does not belong to snapshot.options', () => {
      const snap = makeSingleChoiceSnapshot('q-1');
      const resp = new QuestionResponse({
        questionId: 'q-1',
        positionIndex: 0,
        snapshot: snap,
        submittedAnswer: null,
        isCorrect: null,
        scoreAwarded: 0,
        timeSpentSeconds: 0,
        flaggedForReview: false,
        answeredAt: null,
      });

      expect(() =>
        resp.submitAnswer({ kind: 'single_choice', selectedOptionId: 'opt-nonexistent' }, 5)
      ).toThrow(InvariantViolationException);
    });
  });

  describe('OpenAnswerEvaluation (A-09, UC-16, UC-17)', () => {
    it('throws A-09 when evaluatedBy is ai and aiModel is empty', () => {
      expect(() =>
        OpenAnswerEvaluation.create({
          isCorrect: true,
          scoreRatio: 0.9,
          feedback: 'Great answer',
          evaluatedBy: 'ai',
          aiModel: '   ',
          reviewStatus: 'pending_review',
          evaluatedAt: '2026-11-25T10:05:00Z',
        })
      ).toThrow(InvariantViolationException);
    });

    it('evaluates and reviews open_ended response on Attempt and recalculates totals', () => {
      const snap = makeOpenEndedSnapshot('q-open');
      const attempt = Attempt.start({
        id: 'att-open-1',
        simulationId: 'sim-1',
        questions: [snap],
        syncMetadata: sync,
      });

      attempt.submitAnswer('q-open', { kind: 'open_ended', text: 'DDD uses aggregates' }, 30);
      attempt.finish(30);
      expect(attempt.scorePercentage).toBe(0);

      const aiEval = OpenAnswerEvaluation.create({
        isCorrect: true,
        scoreRatio: 0.8,
        feedback: 'Good coverage of aggregates',
        evaluatedBy: 'ai',
        aiModel: 'gemini-2.5-flash',
        reviewStatus: 'pending_review',
        evaluatedAt: '2026-11-25T10:06:00Z',
      });
      attempt.evaluateOpenAnswer('q-open', aiEval);
      expect(attempt.correctCount).toBe(1);
      expect(attempt.scorePercentage).toBeCloseTo(80);
      expect(attempt.responses[0].openEvaluation?.aiModel).toBe('gemini-2.5-flash');

      const userReview = OpenAnswerEvaluation.create({
        isCorrect: true,
        scoreRatio: 1.0,
        feedback: 'Accepted and upgraded by user',
        evaluatedBy: 'user',
        aiModel: 'gemini-2.5-flash',
        reviewStatus: 'edited_by_user',
        evaluatedAt: '2026-11-25T10:07:00Z',
      });
      const rev = attempt.reviewOpenEvaluation({
        revisionId: 'rev-open-1',
        questionId: 'q-open',
        updatedEvaluation: userReview,
        reason: 'User accepted full credit',
      });
      expect(rev).not.toBeNull();
      expect(attempt.scorePercentage).toBeCloseTo(100);
      expect(attempt.revisions).toHaveLength(1);
    });
  });

  describe('Attempt.amendResponseScore previousAnswer/newAnswer (A-07, RN-04)', () => {
    it('records previousAnswer and newAnswer in AnswerRevision and updates response answer', () => {
      const snap = makeSingleChoiceSnapshot('q-1');
      const attempt = Attempt.start({
        id: 'att-amend-1',
        simulationId: 'sim-1',
        questions: [snap],
        syncMetadata: sync,
      });

      attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-2' }, 15);
      attempt.finish(15);
      expect(attempt.correctCount).toBe(0);

      const rev = attempt.amendResponseScore({
        revisionId: 'rev-1',
        questionId: 'q-1',
        newAnswer: { kind: 'single_choice', selectedOptionId: 'opt-1' },
        newIsCorrect: true,
        newScore: 1.0,
        reason: 'Corrected misclick after finish',
      });

      expect(rev.previousAnswer).toEqual({ kind: 'single_choice', selectedOptionId: 'opt-2' });
      expect(rev.newAnswer).toEqual({ kind: 'single_choice', selectedOptionId: 'opt-1' });
      expect(attempt.responses[0].submittedAnswer).toEqual({
        kind: 'single_choice',
        selectedOptionId: 'opt-1',
      });
      expect(attempt.elapsedSeconds).toBe(15);
      expect(attempt.correctCount).toBe(1);
      expect(attempt.scorePercentage).toBe(100);
    });
  });

  describe('Trashed Attempt mutation blocking & comparison exclusion (A-12)', () => {
    it('blocks all domain mutations on a trashed attempt', () => {
      const snap = makeSingleChoiceSnapshot('q-1');
      const attempt = Attempt.start({
        id: 'att-trash-1',
        simulationId: 'sim-1',
        questions: [snap],
        syncMetadata: sync,
      });

      attempt.moveToTrash('2026-11-25T10:10:00Z', 'batch-1');

      expect(() =>
        attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-1' }, 5)
      ).toThrow(InvariantViolationException);
      expect(() => attempt.recordTimeSpent(5)).toThrow(InvariantViolationException);
      expect(() => attempt.flagQuestion('q-1', true)).toThrow(InvariantViolationException);
      expect(() => attempt.pause()).toThrow(InvariantViolationException);
      expect(() => attempt.finish()).toThrow(InvariantViolationException);
      expect(() => attempt.abandon()).toThrow(InvariantViolationException);
    });

    it('blocks AttemptComparisonService.compare when either attempt is trashed', () => {
      const snap = makeSingleChoiceSnapshot('q-1');
      const a1 = Attempt.start({ id: 'a1', simulationId: 'sim-1', questions: [snap], syncMetadata: sync });
      a1.finish(10);
      const a2 = Attempt.start({ id: 'a2', simulationId: 'sim-1', questions: [snap], syncMetadata: sync });
      a2.finish(10);
      a2.moveToTrash('2026-11-25T10:10:00Z', 'batch-1');

      expect(() => AttemptComparisonService.compare(a1, a2)).toThrow(InvariantViolationException);
    });
  });
});
