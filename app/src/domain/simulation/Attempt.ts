import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import { Question } from '../question/Question';
import { buildAttemptOptionSeed } from '../question/OptionShuffler';
import { QuestionSnapshot } from '../question/QuestionSnapshot';
import { AnswerRevision } from './AnswerRevision';
import {
  OpenAnswerEvaluation,
  QuestionResponse,
  SubmittedAnswer,
} from './QuestionResponse';
import {
  AttemptFinishedEvent,
  AttemptPausedEvent,
  AttemptResumedEvent,
  AttemptScoreAmendedEvent,
  AttemptStartedEvent,
  AttemptTrashedEvent,
} from './events/SimulationEvents';

export type AttemptStatus = 'in_progress' | 'paused' | 'finished' | 'abandoned';

export interface StartAttemptProps {
  readonly id: string;
  readonly simulationId: string;
  readonly questions: ReadonlyArray<Question | QuestionSnapshot>;
  readonly startedAt?: string;
  readonly syncMetadata: SyncMetadata;
}

export interface ReconstituteAttemptProps {
  readonly id: string;
  readonly simulationId: string;
  readonly status: AttemptStatus;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly elapsedSeconds: number;
  readonly scorePercentage: number | null;
  readonly correctCount: number;
  readonly totalQuestions: number;
  readonly responses: ReadonlyArray<QuestionResponse>;
  readonly revisions: ReadonlyArray<AnswerRevision>;
  readonly lifecycle: LifecycleState;
  readonly syncMetadata: SyncMetadata;
}

export class Attempt extends AggregateRoot<string> {
  private readonly _simulationId: string;
  private _status: AttemptStatus;
  private readonly _startedAt: string;
  private _finishedAt: string | null;
  private _elapsedSeconds: number;
  private _scorePercentage: number | null;
  private _correctCount: number;
  private readonly _totalQuestions: number;
  private _responses: QuestionResponse[];
  private _revisions: AnswerRevision[];
  private _lifecycle: LifecycleState;
  private _syncMetadata: SyncMetadata;

  private constructor(props: ReconstituteAttemptProps) {
    super(props.id);
    this._simulationId = props.simulationId;
    this._status = props.status;
    this._startedAt = props.startedAt;
    this._finishedAt = props.finishedAt;
    this._elapsedSeconds = props.elapsedSeconds;
    this._scorePercentage = props.scorePercentage;
    this._correctCount = props.correctCount;
    this._totalQuestions = props.totalQuestions;
    this._responses = props.responses.map((r) => r.clone());
    this._revisions = [...props.revisions];
    this._lifecycle = props.lifecycle;
    this._syncMetadata = props.syncMetadata;
  }

  public static start(props: StartAttemptProps): Attempt {
    if (!props.questions || props.questions.length === 0) {
      throw new InvariantViolationException(
        'A-01',
        'Cannot start an attempt with zero questions.'
      );
    }

    const responses: QuestionResponse[] = [];
    for (let i = 0; i < props.questions.length; i++) {
      const q = props.questions[i];
      let snapshot: QuestionSnapshot;

      if (q instanceof Question) {
        if (!q.isEligibleForSimulation()) {
          throw new InvariantViolationException(
            'A-03',
            `Question ${q.id} is not eligible for simulation (must be ACTIVE and not trashed).`
          );
        }
        snapshot = q.toSnapshot({
          optionSeed: buildAttemptOptionSeed(props.id, q.id),
        });
      } else {
        snapshot = q;
      }

      responses.push(
        new QuestionResponse({
          questionId: snapshot.questionId,
          positionIndex: i,
          snapshot,
          submittedAnswer: null,
          isCorrect: null,
          scoreAwarded: 0.0,
          timeSpentSeconds: 0,
          flaggedForReview: false,
          answeredAt: null,
        })
      );
    }

    const startedAt = props.startedAt ?? new Date().toISOString();
    const attempt = new Attempt({
      id: props.id,
      simulationId: props.simulationId,
      status: 'in_progress',
      startedAt,
      finishedAt: null,
      elapsedSeconds: 0,
      scorePercentage: 0,
      correctCount: 0,
      totalQuestions: responses.length,
      responses,
      revisions: [],
      lifecycle: LifecycleState.active(),
      syncMetadata: props.syncMetadata,
    });

    const event: AttemptStartedEvent = {
      eventId: `evt-att-started-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptStartedEvent',
      aggregateId: attempt.id,
      occurredAt: startedAt,
      payload: {
        attemptId: attempt.id,
        simulationId: attempt.simulationId,
        totalQuestions: attempt.totalQuestions,
        startedAt,
      },
    };
    attempt.addDomainEvent(event);

    return attempt;
  }

  public static reconstitute(props: ReconstituteAttemptProps): Attempt {
    return new Attempt(props);
  }

  public clone(): Attempt {
    return Attempt.reconstitute({
      id: this.id,
      simulationId: this._simulationId,
      status: this._status,
      startedAt: this._startedAt,
      finishedAt: this._finishedAt,
      elapsedSeconds: this._elapsedSeconds,
      scorePercentage: this._scorePercentage,
      correctCount: this._correctCount,
      totalQuestions: this._totalQuestions,
      responses: this._responses.map((r) => r.clone()),
      revisions: [...this._revisions],
      lifecycle: this._lifecycle,
      syncMetadata: this._syncMetadata,
    });
  }

  public get simulationId(): string {
    return this._simulationId;
  }

  public get status(): AttemptStatus {
    return this._status;
  }

  public get startedAt(): string {
    return this._startedAt;
  }

  public get finishedAt(): string | null {
    return this._finishedAt;
  }

  public get elapsedSeconds(): number {
    return this._elapsedSeconds;
  }

  public get scorePercentage(): number | null {
    return this._scorePercentage;
  }

  public get correctCount(): number {
    return this._correctCount;
  }

  public get totalQuestions(): number {
    return this._totalQuestions;
  }

  public get responses(): ReadonlyArray<QuestionResponse> {
    return this._responses;
  }

  public get revisions(): ReadonlyArray<AnswerRevision> {
    return this._revisions;
  }

  public get snapshots(): ReadonlyArray<QuestionSnapshot> {
    return this._responses.map((r) => r.snapshot);
  }

  public get lifecycle(): LifecycleState {
    return this._lifecycle;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  private ensureActive(): void {
    if (!this._lifecycle.isActive()) {
      throw new InvariantViolationException(
        'A-12',
        `Cannot mutate trashed attempt ${this.id}.`
      );
    }
  }

  public submitAnswer(
    questionId: string,
    answer: SubmittedAnswer,
    deltaSeconds: number,
    answeredAt?: string
  ): void {
    this.ensureActive();
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot submit answers when attempt status is '${this._status}'.`
      );
    }

    if (deltaSeconds < 0) {
      throw new InvariantViolationException(
        'A-05',
        `deltaTimeSeconds cannot be negative, got ${deltaSeconds}.`
      );
    }

    const response = this._responses.find((r) => r.questionId === questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${questionId} does not belong to attempt ${this.id}.`
      );
    }

    response.submitAnswer(answer, deltaSeconds, answeredAt);
    this._elapsedSeconds += deltaSeconds;
  }

  public recordTimeSpent(additionalSeconds: number): void {
    this.ensureActive();
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot record time spent when attempt status is '${this._status}'.`
      );
    }
    if (additionalSeconds < 0) {
      throw new InvariantViolationException(
        'A-05',
        `additionalSeconds cannot be negative, got ${additionalSeconds}.`
      );
    }
    this._elapsedSeconds += additionalSeconds;
  }

  public flagQuestion(questionId: string, flagged: boolean): void {
    this.ensureActive();
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot flag questions when attempt status is '${this._status}'.`
      );
    }

    const response = this._responses.find((r) => r.questionId === questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${questionId} does not belong to attempt ${this.id}.`
      );
    }

    response.setFlaggedForReview(flagged);
  }

  public pause(pausedAt?: string): void {
    this.ensureActive();
    if (this._status !== 'in_progress') {
      throw new InvariantViolationException(
        'A-06',
        `Only in_progress attempts can be paused, current status is '${this._status}'.`
      );
    }

    this._status = 'paused';
    const now = pausedAt ?? new Date().toISOString();
    const event: AttemptPausedEvent = {
      eventId: `evt-att-paused-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptPausedEvent',
      aggregateId: this.id,
      occurredAt: now,
      payload: {
        attemptId: this.id,
        elapsedSeconds: this._elapsedSeconds,
      },
    };
    this.addDomainEvent(event);
  }

  public resume(resumedAt?: string): void {
    this.ensureActive();
    if (this._status !== 'paused') {
      throw new InvariantViolationException(
        'A-07',
        `Only paused attempts can be resumed, current status is '${this._status}'.`
      );
    }

    this._status = 'in_progress';
    const now = resumedAt ?? new Date().toISOString();
    const event: AttemptResumedEvent = {
      eventId: `evt-att-resumed-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptResumedEvent',
      aggregateId: this.id,
      occurredAt: now,
      payload: {
        attemptId: this.id,
        resumedAt: now,
      },
    };
    this.addDomainEvent(event);
  }

  public finish(elapsedSeconds?: number, finishedAt?: string): void {
    this.ensureActive();
    if (this._status === 'finished') {
      throw new InvariantViolationException(
        'A-08',
        `Attempt ${this.id} is already finished.`
      );
    }
    if (this._status === 'abandoned') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot finish an abandoned attempt.`
      );
    }

    if (elapsedSeconds !== undefined) {
      if (elapsedSeconds < 0) {
        throw new InvariantViolationException(
          'A-05',
          `elapsedSeconds cannot be negative, got ${elapsedSeconds}.`
        );
      }
      if (elapsedSeconds < this._elapsedSeconds) {
        throw new InvariantViolationException(
          'A-05',
          `elapsedSeconds cannot decrease (current: ${this._elapsedSeconds}, received: ${elapsedSeconds}).`
        );
      }
      this._elapsedSeconds = elapsedSeconds;
    }

    // Invariant A-11: Unanswered questions count as wrong
    let correct = 0;
    for (const r of this._responses) {
      if (r.isCorrect === true) {
        correct++;
      }
    }

    this._status = 'finished';
    this._finishedAt = finishedAt ?? new Date().toISOString();
    this._correctCount = correct;
    this._scorePercentage = (correct / this._totalQuestions) * 100;

    const event: AttemptFinishedEvent = {
      eventId: `evt-att-finished-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptFinishedEvent',
      aggregateId: this.id,
      occurredAt: this._finishedAt,
      payload: {
        attemptId: this.id,
        simulationId: this._simulationId,
        scorePercentage: this._scorePercentage,
        correctCount: this._correctCount,
        totalQuestions: this._totalQuestions,
        elapsedSeconds: this._elapsedSeconds,
        finishedAt: this._finishedAt,
      },
    };
    this.addDomainEvent(event);
  }

  public abandon(abandonedAt?: string): void {
    this.ensureActive();
    if (this._status === 'finished') {
      throw new InvariantViolationException(
        'A-08',
        `Cannot abandon an already finished attempt.`
      );
    }

    this._status = 'abandoned';
    this._finishedAt = abandonedAt ?? new Date().toISOString();
  }

  public amendResponseScore(props: {
    revisionId: string;
    questionId: string;
    newAnswer?: SubmittedAnswer | null;
    newIsCorrect: boolean;
    newScore: number;
    reason: string;
    amendedAt?: string;
  }): AnswerRevision {
    this.ensureActive();
    if (this._status !== 'finished') {
      throw new InvariantViolationException(
        'A-10',
        `AnswerRevision is strictly permitted only on 'finished' attempts, current status is '${this._status}'.`
      );
    }

    const response = this._responses.find((r) => r.questionId === props.questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${props.questionId} does not belong to attempt ${this.id}.`
      );
    }

    const previousAnswer = response.submittedAnswer;
    const nextAnswer = props.newAnswer !== undefined ? props.newAnswer : previousAnswer;
    if (props.newAnswer !== undefined && props.newAnswer !== null) {
      response.updateSubmittedAnswer(props.newAnswer);
    }

    const previousIsCorrect = response.isCorrect ?? false;
    const previousScore = response.scoreAwarded;
    const amendedAt = props.amendedAt ?? new Date().toISOString();

    const revision = AnswerRevision.create({
      id: props.revisionId,
      attemptId: this.id,
      questionId: props.questionId,
      previousAnswer,
      newAnswer: nextAnswer,
      previousIsCorrect,
      newIsCorrect: props.newIsCorrect,
      previousScore,
      newScore: props.newScore,
      reason: props.reason,
      amendedAt,
    });

    this._revisions.push(revision);
    response.overrideScore(props.newIsCorrect, props.newScore);
    this.recalculateTotals();

    const event: AttemptScoreAmendedEvent = {
      eventId: `evt-att-score-amended-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptScoreAmendedEvent',
      aggregateId: this.id,
      occurredAt: amendedAt,
      payload: {
        attemptId: this.id,
        revisionId: revision.id,
        questionId: props.questionId,
        previousIsCorrect,
        newIsCorrect: props.newIsCorrect,
        previousScore,
        newScore: props.newScore,
        scorePercentage: this._scorePercentage ?? 0,
        reason: props.reason,
        amendedAt,
      },
    };
    this.addDomainEvent(event);

    return revision;
  }

  public evaluateOpenAnswer(questionId: string, evaluation: OpenAnswerEvaluation): void {
    this.ensureActive();
    const response = this._responses.find((r) => r.questionId === questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${questionId} does not belong to attempt ${this.id}.`
      );
    }
    response.applyOpenEvaluation(evaluation);
    if (this._status === 'finished') {
      this.recalculateTotals();
    }
  }

  public reviewOpenEvaluation(props: {
    revisionId: string;
    questionId: string;
    updatedEvaluation: OpenAnswerEvaluation;
    reason?: string;
    reviewedAt?: string;
  }): AnswerRevision | null {
    this.ensureActive();
    if (this._status !== 'finished') {
      throw new InvariantViolationException(
        'A-10',
        `Open evaluation review is only permitted on 'finished' attempts, current status is '${this._status}'.`
      );
    }
    const response = this._responses.find((r) => r.questionId === props.questionId);
    if (!response) {
      throw new InvariantViolationException(
        'A-04',
        `Question ${props.questionId} does not belong to attempt ${this.id}.`
      );
    }

    const previousIsCorrect = response.isCorrect ?? false;
    const previousScore = response.scoreAwarded;
    const previousAnswer = response.submittedAnswer;

    response.applyOpenEvaluation(props.updatedEvaluation);
    this.recalculateTotals();

    if (
      previousIsCorrect !== props.updatedEvaluation.isCorrect ||
      previousScore !== props.updatedEvaluation.scoreRatio
    ) {
      const amendedAt = props.reviewedAt ?? props.updatedEvaluation.evaluatedAt ?? new Date().toISOString();
      const reason = props.reason?.trim() || `Open evaluation review (${props.updatedEvaluation.reviewStatus})`;
      const revision = AnswerRevision.create({
        id: props.revisionId,
        attemptId: this.id,
        questionId: props.questionId,
        previousAnswer,
        newAnswer: previousAnswer,
        previousIsCorrect,
        newIsCorrect: props.updatedEvaluation.isCorrect,
        previousScore,
        newScore: props.updatedEvaluation.scoreRatio,
        reason,
        amendedAt,
      });
      this._revisions.push(revision);

      const event: AttemptScoreAmendedEvent = {
        eventId: `evt-att-score-amended-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        eventName: 'AttemptScoreAmendedEvent',
        aggregateId: this.id,
        occurredAt: amendedAt,
        payload: {
          attemptId: this.id,
          revisionId: revision.id,
          questionId: props.questionId,
          previousIsCorrect,
          newIsCorrect: props.updatedEvaluation.isCorrect,
          previousScore,
          newScore: props.updatedEvaluation.scoreRatio,
          scorePercentage: this._scorePercentage ?? 0,
          reason,
          amendedAt,
        },
      };
      this.addDomainEvent(event);
      return revision;
    }

    return null;
  }

  public recalculateTotals(): void {
    let totalScore = 0;
    let correct = 0;
    for (const r of this._responses) {
      totalScore += r.scoreAwarded;
      if (r.isCorrect === true) {
        correct++;
      }
    }
    this._correctCount = correct;
    this._scorePercentage = (totalScore / this._totalQuestions) * 100;
  }

  public moveToTrash(deletedAt: string, trashBatchId: string): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, trashBatchId);
    const event: AttemptTrashedEvent = {
      eventId: `evt-att-trashed-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'AttemptTrashedEvent',
      aggregateId: this.id,
      occurredAt: deletedAt,
      payload: {
        attemptId: this.id,
        trashBatchId,
        deletedAt,
      },
    };
    this.addDomainEvent(event);
  }

  public restore(): void {
    this._lifecycle = this._lifecycle.restore();
  }
}
