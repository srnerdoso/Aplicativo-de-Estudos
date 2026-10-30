import { describe, it, expect } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../../question/Question';
import { SingleChoiceContent } from '../../question/QuestionContent';
import { ThematicClassification } from '../../question/ThematicClassification';
import { DifficultyLevelVo } from '../../shared/DifficultyLevel';
import { Simulation } from '../Simulation';
import { SelectionCriteria } from '../SelectionCriteria';
import { Attempt } from '../Attempt';
import { AttemptComparisonService } from '../AttemptComparisonService';
import { QuestionSelectionService } from '../QuestionSelectionService';

function makeSyncMetadata(): SyncMetadata {
  return SyncMetadata.createInitial('1', 'hash-1', new Date().toISOString());
}

function makeEligibleQuestion(id: string, correctOptionId = 'opt-a'): Question {
  const content = new SingleChoiceContent(
    [
      { id: 'opt-a', text: 'Option A' },
      { id: 'opt-b', text: 'Option B' },
    ],
    correctOptionId
  );

  const classification = new ThematicClassification({
    disciplineId: 'disc-1',
    subjectId: 'subj-1',
    subtopicId: null,
    isPrimary: true,
  });

  return Question.createPublished({
    id,
    statement: `Statement for ${id}`,
    statementFormat: 'PLAIN_TEXT',
    content,
    difficulty: DifficultyLevelVo.easy(),
    classifications: [classification],
    originKind: 'manual',
    explanation: 'Explanation',
    tags: ['test'],
    syncMetadata: makeSyncMetadata(),
  });
}

describe('BC-02 Domain: Simulation and Attempt', () => {
  describe('Simulation Aggregate Root (S-01..S-06)', () => {
    it('creates a valid manual simulation', () => {
      const sim = Simulation.createManual({
        id: 'sim-1',
        title: 'Simulado Constitucional',
        questionIds: ['q-1', 'q-2'],
        timeLimitSeconds: 1800,
        syncMetadata: makeSyncMetadata(),
      });

      expect(sim.id).toBe('sim-1');
      expect(sim.title).toBe('Simulado Constitucional');
      expect(sim.mode).toBe('manual');
      expect(sim.fixedQuestionIds).toEqual(['q-1', 'q-2']);
      expect(sim.timeLimitSeconds).toBe(1800);
      expect(sim.peekDomainEvents().length).toBe(1);
    });

    it('rejects empty title (S-01)', () => {
      expect(() => {
        Simulation.createManual({
          id: 'sim-err',
          title: '   ',
          questionIds: ['q-1'],
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('rejects manual simulation with zero questions (S-02)', () => {
      expect(() => {
        Simulation.createManual({
          id: 'sim-err',
          title: 'Empty Sim',
          questionIds: [],
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('rejects manual simulation with duplicate question IDs (S-01)', () => {
      expect(() => {
        Simulation.createManual({
          id: 'sim-err',
          title: 'Duplicate Qs',
          questionIds: ['q-1', 'q-1'],
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('rejects negative or zero timeLimitSeconds (S-04)', () => {
      expect(() => {
        Simulation.createManual({
          id: 'sim-err',
          title: 'Invalid Time',
          questionIds: ['q-1'],
          timeLimitSeconds: 0,
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);

      expect(() => {
        Simulation.createManual({
          id: 'sim-err',
          title: 'Invalid Time',
          questionIds: ['q-1'],
          timeLimitSeconds: -10,
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('validates SelectionCriteria bounds (S-03)', () => {
      expect(() => {
        new SelectionCriteria({
          nodeRefs: [],
          requestedCount: 0,
        });
      }).toThrow(InvariantViolationException);

      expect(() => {
        new SelectionCriteria({
          nodeRefs: [],
          requestedCount: 201,
        });
      }).toThrow(InvariantViolationException);

      const criteria = new SelectionCriteria({
        nodeRefs: [],
        requestedCount: 50,
      });
      expect(criteria.requestedCount).toBe(50);
    });

    it('QuestionSelectionService throws S-05 when no eligible questions match', () => {
      const q = makeEligibleQuestion('q-1');
      q.moveToTrash(new Date().toISOString(), 'trash-1', q.syncMetadata.advance('2', 'hash-trash'));

      const criteria = new SelectionCriteria({
        nodeRefs: [],
        requestedCount: 10,
      });

      expect(() => {
        QuestionSelectionService.selectEligibleQuestions([q], criteria);
      }).toThrow(InvariantViolationException);
    });

    it('soft deletes simulation and supports restoration (S-06)', () => {
      const sim = Simulation.createManual({
        id: 'sim-trash',
        title: 'To Trash',
        questionIds: ['q-1'],
        syncMetadata: makeSyncMetadata(),
      });

      sim.moveToTrash('2026-10-30T10:00:00Z', 'batch-123');
      expect(sim.lifecycle.isTrashed()).toBe(true);
      expect(sim.lifecycle.trashBatchId).toBe('batch-123');

      sim.restore();
      expect(sim.lifecycle.isActive()).toBe(true);
    });
  });

  describe('Attempt Aggregate Root (A-01..A-12 & Guardrail 4)', () => {
    it('rejects starting attempt with zero questions (A-01)', () => {
      expect(() => {
        Attempt.start({
          id: 'att-1',
          simulationId: 'sim-1',
          questions: [],
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('rejects starting attempt with ineligible/draft question (A-03)', () => {
      const q = makeEligibleQuestion('q-trashed');
      q.moveToTrash(new Date().toISOString(), 'batch-1', q.syncMetadata.advance('2', 'hash-trash'));

      expect(() => {
        Attempt.start({
          id: 'att-1',
          simulationId: 'sim-1',
          questions: [q],
          syncMetadata: makeSyncMetadata(),
        });
      }).toThrow(InvariantViolationException);
    });

    it('starts attempt and freezes immutable QuestionSnapshots (Guardrail 4)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const q2 = makeEligibleQuestion('q-2');

      const attempt = Attempt.start({
        id: 'att-freeze',
        simulationId: 'sim-1',
        questions: [q1, q2],
        syncMetadata: makeSyncMetadata(),
      });

      expect(attempt.status).toBe('in_progress');
      expect(attempt.totalQuestions).toBe(2);
      expect(attempt.snapshots.length).toBe(2);
      expect(Object.isFrozen(attempt.snapshots[0])).toBe(true);

      // Guardrail 4 Verification: Mutating the original question statement does NOT affect attempt snapshot
      q1.updateStatement('Statement modified after attempt started', q1.syncMetadata.advance('2', 'hash-mod'));
      expect(attempt.responses[0].snapshot.statement).toBe('Statement for q-1');
    });

    it('tracks pause and resume lifecycle (A-06, A-07)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const attempt = Attempt.start({
        id: 'att-pause',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });

      attempt.pause();
      expect(attempt.status).toBe('paused');

      // Cannot pause already paused attempt (A-06)
      expect(() => attempt.pause()).toThrow(InvariantViolationException);

      attempt.resume();
      expect(attempt.status).toBe('in_progress');

      // Cannot resume already in_progress attempt (A-07)
      expect(() => attempt.resume()).toThrow(InvariantViolationException);
    });

    it('submits answers and computes correctness and time spent (A-04, A-05)', () => {
      const q1 = makeEligibleQuestion('q-1', 'opt-a');
      const attempt = Attempt.start({
        id: 'att-submit',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });

      // Reject negative delta time (A-05)
      expect(() => {
        attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, -5);
      }).toThrow(InvariantViolationException);

      // Reject unknown question (A-04)
      expect(() => {
        attempt.submitAnswer('q-999', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      }).toThrow(InvariantViolationException);

      // Submit correct answer
      attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 35);
      expect(attempt.responses[0].isCorrect).toBe(true);
      expect(attempt.responses[0].scoreAwarded).toBe(1.0);
      expect(attempt.responses[0].timeSpentSeconds).toBe(35);
      expect(attempt.elapsedSeconds).toBe(35);
    });

    it('rejects answer submission after attempt is finished (A-08)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const attempt = Attempt.start({
        id: 'att-finished',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });

      attempt.finish(40);
      expect(attempt.status).toBe('finished');

      expect(() => {
        attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      }).toThrow(InvariantViolationException);
    });

    it('records immutable AnswerRevision on finished attempt and recalculates score (A-10, A-11)', () => {
      const q1 = makeEligibleQuestion('q-1', 'opt-a');
      const attempt = Attempt.start({
        id: 'att-revise',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });

      // Submit incorrect answer
      attempt.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 20);
      attempt.finish(20);

      expect(attempt.scorePercentage).toBe(0);
      expect(attempt.correctCount).toBe(0);

      // Try amending before finish would fail (tested below)
      // Amend score post-finish
      const rev = attempt.amendResponseScore({
        revisionId: 'rev-1',
        questionId: 'q-1',
        newIsCorrect: true,
        newScore: 1.0,
        reason: 'Recurso deferido pela banca examinadora.',
      });

      expect(rev.previousIsCorrect).toBe(false);
      expect(rev.newIsCorrect).toBe(true);
      expect(rev.reason).toBe('Recurso deferido pela banca examinadora.');
      expect(attempt.scorePercentage).toBe(100);
      expect(attempt.correctCount).toBe(1);
      expect(attempt.revisions.length).toBe(1);
    });

    it('rejects AnswerRevision with empty reason or invalid score (A-10, A-11)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const attempt = Attempt.start({
        id: 'att-rev-invalid',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });
      attempt.finish(10);

      expect(() => {
        attempt.amendResponseScore({
          revisionId: 'rev-err',
          questionId: 'q-1',
          newIsCorrect: true,
          newScore: 1.0,
          reason: '   ',
        });
      }).toThrow(InvariantViolationException);

      expect(() => {
        attempt.amendResponseScore({
          revisionId: 'rev-err',
          questionId: 'q-1',
          newIsCorrect: true,
          newScore: 1.5,
          reason: 'Score too high',
        });
      }).toThrow(InvariantViolationException);
    });

    it('compares performance of two finished attempts (A-12)', () => {
      const q1 = makeEligibleQuestion('q-1', 'opt-a');
      const q2 = makeEligibleQuestion('q-2', 'opt-b');

      // Baseline: 50%
      const attBaseline = Attempt.start({
        id: 'att-base',
        simulationId: 'sim-comp',
        questions: [q1, q2],
        syncMetadata: makeSyncMetadata(),
      });
      attBaseline.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 30); // correct
      attBaseline.submitAnswer('q-2', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 30); // wrong
      attBaseline.finish(60);

      // Target: 100%
      const attTarget = Attempt.start({
        id: 'att-tgt',
        simulationId: 'sim-comp',
        questions: [q1, q2],
        syncMetadata: makeSyncMetadata(),
      });
      attTarget.submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 20); // correct
      attTarget.submitAnswer('q-2', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 25); // correct
      attTarget.finish(45);

      const report = AttemptComparisonService.compare(attBaseline, attTarget);
      expect(report.baselineScorePercentage).toBe(50);
      expect(report.targetScorePercentage).toBe(100);
      expect(report.scoreDeltaPercentage).toBe(50);
      expect(report.improvedCount).toBe(1);
      expect(report.regressedCount).toBe(0);
      expect(report.elapsedSecondsDelta).toBe(-15);
    });

    it('rejects comparison if either attempt is not finished (A-12)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const att1 = Attempt.start({
        id: 'att-1',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });
      const att2 = Attempt.start({
        id: 'att-2',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });
      att1.finish(10);

      expect(() => {
        AttemptComparisonService.compare(att1, att2);
      }).toThrow(InvariantViolationException);
    });

    it('rejects simulation title exceeding 100 characters (S-01)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const longTitle = 'a'.repeat(101);
      expect(() =>
        Simulation.createManual({
          id: 'sim-long',
          title: longTitle,
          questionIds: [q1.id],
          syncMetadata: makeSyncMetadata(),
        })
      ).toThrow(InvariantViolationException);
    });

    it('validates recordTimeSpent non-negativity and finish non-decreasing elapsed time (A-04, A-05)', () => {
      const q1 = makeEligibleQuestion('q-1');
      const att = Attempt.start({
        id: 'att-time',
        simulationId: 'sim-1',
        questions: [q1],
        syncMetadata: makeSyncMetadata(),
      });

      // Attempt.recordTimeSpent negative check
      expect(() => att.recordTimeSpent(-5)).toThrow(InvariantViolationException);
      att.recordTimeSpent(30);
      expect(att.elapsedSeconds).toBe(30);

      // QuestionResponse.recordTimeSpent negative check
      const qr = att.responses[0];
      expect(() => qr.recordTimeSpent(-1)).toThrow(InvariantViolationException);
      qr.recordTimeSpent(15);
      expect(qr.timeSpentSeconds).toBe(15);

      // finish cannot decrease accumulated elapsed time
      expect(() => att.finish(20)).toThrow(InvariantViolationException);
      att.finish(40);
      expect(att.elapsedSeconds).toBe(40);
    });
  });
});
