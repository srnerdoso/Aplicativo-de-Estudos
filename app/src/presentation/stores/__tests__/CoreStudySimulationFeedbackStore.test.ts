import { describe, it, expect, vi } from 'vitest';
import {
  createCoreStudyStore,
  resolveAttemptResponse,
  resolveSubmittedAnswer,
} from '../createCoreStudyStore';
import { AttemptDto, QuestionResponseDto } from '../../../application/simulation/AttemptApplicationService';
import { QuestionSnapshot } from '../../../domain/question/QuestionSnapshot';
import { SubmittedAnswer } from '../../../domain/simulation/QuestionResponse';

function makeSnapshot(
  questionId: string,
  questionType: 'single_choice' | 'true_false' = 'single_choice'
): QuestionSnapshot {
  if (questionType === 'true_false') {
    return QuestionSnapshot.create({
      questionId,
      version: 1,
      questionType: 'true_false',
      statement: `Statement for ${questionId}`,
      statementFormat: 'PLAIN_TEXT',
      trueFalseValue: true,
      explanation: 'TF explanation',
      difficulty: 'MEDIUM',
      contentData: {},
      classifications: [],
      capturedAt: '2026-11-22T10:00:00.000Z',
    });
  }
  return QuestionSnapshot.create({
    questionId,
    version: 1,
    questionType: 'single_choice',
    statement: `Statement for ${questionId}`,
    statementFormat: 'PLAIN_TEXT',
    options: [
      { id: 'opt-1', text: 'Option A' },
      { id: 'opt-2', text: 'Option B' },
    ],
    correctOptionId: 'opt-1',
    explanation: 'SC explanation',
    difficulty: 'EASY',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });
}

function makeAttemptDto(overrides: Partial<AttemptDto> = {}): AttemptDto {
  const snap1 = makeSnapshot('q-1', 'single_choice');
  const snap2 = makeSnapshot('q-2', 'true_false');
  const responses = new Map<string, QuestionResponseDto>([
    [
      'q-1',
      {
        questionId: 'q-1',
        positionIndex: 0,
        snapshot: snap1,
        submittedAnswer: null,
        isCorrect: null,
        scoreAwarded: 0,
        elapsedSeconds: 0,
        timeSpentSeconds: 0,
        flaggedForReview: false,
        answeredAt: null,
      },
    ],
    [
      'q-2',
      {
        questionId: 'q-2',
        positionIndex: 1,
        snapshot: snap2,
        submittedAnswer: null,
        isCorrect: null,
        scoreAwarded: 0,
        elapsedSeconds: 0,
        timeSpentSeconds: 0,
        flaggedForReview: false,
        answeredAt: null,
      },
    ],
  ]);

  return {
    id: 'att-1',
    simulationId: 'sim-1',
    status: 'in_progress',
    startedAt: '2026-11-22T10:00:00.000Z',
    finishedAt: null,
    elapsedSeconds: 0,
    scorePercentage: null,
    correctCount: 0,
    totalQuestions: 2,
    snapshots: [snap1, snap2],
    responses,
    revisions: [],
    lifecycleStatus: 'active',
    ...overrides,
  };
}

function createDeps(attemptAppOverrides: Record<string, any> = {}, analyticsOverrides: Record<string, any> = {}) {
  const attemptApp = {
    startAttempt: vi.fn(async () => makeAttemptDto()),
    submitAnswer: vi.fn(async (attemptId: string, questionId: string, answer: SubmittedAnswer) => {
      const dto = makeAttemptDto({ id: attemptId });
      const prev = dto.responses.get(questionId)!;
      dto.responses.set(questionId, {
        ...prev,
        submittedAnswer: answer,
        isCorrect: true,
        scoreAwarded: 1,
        answeredAt: '2026-11-22T10:01:00.000Z',
      });
      return dto;
    }),
    finishAttempt: vi.fn(async (attemptId: string, elapsedSeconds: number) =>
      makeAttemptDto({
        id: attemptId,
        status: 'finished',
        finishedAt: '2026-11-22T10:05:00.000Z',
        elapsedSeconds,
        scorePercentage: 50,
        correctCount: 1,
      })
    ),
    pauseAttempt: vi.fn(),
    resumeAttempt: vi.fn(),
    getAttempt: vi.fn(),
    ...attemptAppOverrides,
  };

  const analyticsApp = {
    listWeakPoints: vi.fn(async () => []),
    getDashboardSummary: vi.fn(async () => ({
      totalAttempts: 1,
      averageScorePercentage: 50,
      totalQuestionsAnswered: 2,
      activeWeakPointsCount: 0,
    })),
    ...analyticsOverrides,
  };

  return {
    deps: {
      knowledgeApp: {} as any,
      questionApp: {} as any,
      simulationApp: {} as any,
      attemptApp: attemptApp as any,
      analyticsApp: analyticsApp as any,
    },
    attemptApp,
    analyticsApp,
  };
}

describe('CoreStudyStore — Simulation Feedback & Results (#28)', () => {
  it('immediately reflects submittedAnswer in activeAttempt.responses for single_choice and true_false', async () => {
    const { deps } = createDeps();
    const store = createCoreStudyStore(deps);

    await store.getState().startAttempt('sim-1');

    const scAnswer: SubmittedAnswer = { kind: 'single_choice', selectedOptionId: 'opt-2' };
    await store.getState().submitAnswer('q-1', scAnswer);
    expect(store.getState().activeAttempt?.responses.get('q-1')?.submittedAnswer).toEqual(scAnswer);

    const tfAnswer: SubmittedAnswer = { kind: 'true_false', value: false };
    await store.getState().submitAnswer('q-2', tfAnswer);
    expect(store.getState().activeAttempt?.responses.get('q-2')?.submittedAnswer).toEqual(tfAnswer);
  });

  it('stores finished AttemptDto in lastFinishedAttempt, sets activeAttempt to null, and refreshes dashboardSummary', async () => {
    const { deps, analyticsApp } = createDeps();
    const store = createCoreStudyStore(deps);

    await store.getState().startAttempt('sim-1');
    await store.getState().finishAttempt(120);

    const state = store.getState();
    expect(state.activeAttempt).toBeNull();
    expect(state.lastFinishedAttempt).not.toBeNull();
    expect(state.lastFinishedAttempt?.status).toBe('finished');
    expect(state.lastFinishedAttempt?.scorePercentage).toBe(50);
    expect(state.lastFinishedAttempt?.correctCount).toBe(1);
    expect(analyticsApp.getDashboardSummary).toHaveBeenCalledTimes(1);
    expect(state.dashboardSummary).toEqual({
      totalAttempts: 1,
      averageScorePercentage: 50,
      totalQuestionsAnswered: 2,
      activeWeakPointsCount: 0,
    });
  });

  it('clears lastFinishedAttempt when starting a new attempt or calling clearLastFinishedAttempt()', async () => {
    const { deps } = createDeps();
    const store = createCoreStudyStore(deps);

    await store.getState().startAttempt('sim-1');
    await store.getState().finishAttempt(90);
    expect(store.getState().lastFinishedAttempt).not.toBeNull();

    store.getState().clearLastFinishedAttempt();
    expect(store.getState().lastFinishedAttempt).toBeNull();

    await store.getState().startAttempt('sim-1');
    await store.getState().finishAttempt(90);
    expect(store.getState().lastFinishedAttempt).not.toBeNull();

    await store.getState().startAttempt('sim-1');
    expect(store.getState().lastFinishedAttempt).toBeNull();
  });

  it('propagates real submitAnswer errors without duplicate fallback retry', async () => {
    const submitAnswer = vi.fn(async () => {
      throw new Error('DB locked');
    });
    const { deps } = createDeps({ submitAnswer });
    const store = createCoreStudyStore(deps);

    await store.getState().startAttempt('sim-1');

    await expect(
      store.getState().submitAnswer('q-1', { kind: 'single_choice', selectedOptionId: 'opt-1' })
    ).rejects.toThrow('DB locked');
    expect(submitAnswer).toHaveBeenCalledTimes(1);
  });

  it('propagates real finishAttempt errors without duplicate fallback retry', async () => {
    const finishAttempt = vi.fn(async () => {
      throw new Error('DB locked');
    });
    const { deps } = createDeps({ finishAttempt });
    const store = createCoreStudyStore(deps);

    await store.getState().startAttempt('sim-1');

    await expect(store.getState().finishAttempt(60)).rejects.toThrow('DB locked');
    expect(finishAttempt).toHaveBeenCalledTimes(1);
  });

  it('resolveAttemptResponse and resolveSubmittedAnswer support both Map and plain Record responses', () => {
    const attempt = makeAttemptDto();
    const scAnswer: SubmittedAnswer = { kind: 'single_choice', selectedOptionId: 'opt-1' };
    const resp = attempt.responses.get('q-1')!;
    attempt.responses.set('q-1', { ...resp, submittedAnswer: scAnswer });

    expect(resolveAttemptResponse(attempt, 'q-1')?.submittedAnswer).toEqual(scAnswer);
    expect(resolveSubmittedAnswer(attempt, 'q-1')).toEqual(scAnswer);

    const recordAttempt = {
      ...attempt,
      responses: Object.fromEntries(attempt.responses.entries()) as any,
    };
    expect(resolveAttemptResponse(recordAttempt, 'q-1')?.submittedAnswer).toEqual(scAnswer);
    expect(resolveSubmittedAnswer(recordAttempt, 'q-1')).toEqual(scAnswer);
    expect(resolveSubmittedAnswer(null, 'q-1')).toBeNull();
  });
});
