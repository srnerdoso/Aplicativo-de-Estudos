import { InvariantViolationException } from '../shared/DomainException';
import { QuestionSnapshot } from '../question/QuestionSnapshot';

export type SubmittedAnswer =
  | { readonly kind: 'single_choice'; readonly selectedOptionId: string }
  | { readonly kind: 'multiple_choice'; readonly selectedOptionIds: ReadonlyArray<string> }
  | { readonly kind: 'true_false'; readonly value?: boolean; readonly booleanValue?: boolean }
  | { readonly kind: 'assertion_reasoning'; readonly selectedRelation: string }
  | { readonly kind: 'open_ended'; readonly text: string };

export interface QuestionResponseProps {
  readonly questionId: string;
  readonly positionIndex: number;
  readonly snapshot: QuestionSnapshot;
  submittedAnswer: SubmittedAnswer | null;
  isCorrect: boolean | null;
  scoreAwarded: number;
  timeSpentSeconds: number;
  flaggedForReview: boolean;
  answeredAt: string | null;
}

export class ObjectiveAnswerEvaluator {
  public static evaluate(
    snapshot: QuestionSnapshot,
    answer: SubmittedAnswer
  ): { isCorrect: boolean; scoreAwarded: number } {
    if (answer.kind === 'single_choice') {
      const isCorrect = Boolean(
        snapshot.correctOptionId && snapshot.correctOptionId === answer.selectedOptionId
      );
      return { isCorrect, scoreAwarded: isCorrect ? 1.0 : 0.0 };
    }

    if (answer.kind === 'multiple_choice') {
      if (!snapshot.correctOptionIds || !answer.selectedOptionIds) {
        return { isCorrect: false, scoreAwarded: 0.0 };
      }
      const setCorrect = new Set(snapshot.correctOptionIds);
      const setSelected = new Set(answer.selectedOptionIds);
      const isCorrect =
        setCorrect.size === setSelected.size &&
        [...setCorrect].every((id) => setSelected.has(id));
      return { isCorrect, scoreAwarded: isCorrect ? 1.0 : 0.0 };
    }

    if (answer.kind === 'true_false') {
      const val = answer.value !== undefined ? answer.value : answer.booleanValue;
      const isCorrect = Boolean(
        snapshot.trueFalseValue !== undefined && snapshot.trueFalseValue === val
      );
      return { isCorrect, scoreAwarded: isCorrect ? 1.0 : 0.0 };
    }

    if (answer.kind === 'assertion_reasoning') {
      const isCorrect = Boolean(
        snapshot.assertionReasoning?.relationType &&
          snapshot.assertionReasoning.relationType === answer.selectedRelation
      );
      return { isCorrect, scoreAwarded: isCorrect ? 1.0 : 0.0 };
    }

    if (answer.kind === 'open_ended') {
      // Open ended questions default to 0.0 until manual/AI grading
      return { isCorrect: false, scoreAwarded: 0.0 };
    }

    return { isCorrect: false, scoreAwarded: 0.0 };
  }
}

export class QuestionResponse {
  public readonly questionId: string;
  public readonly positionIndex: number;
  public readonly snapshot: QuestionSnapshot;
  private _submittedAnswer: SubmittedAnswer | null;
  private _isCorrect: boolean | null;
  private _scoreAwarded: number;
  private _timeSpentSeconds: number;
  private _flaggedForReview: boolean;
  private _answeredAt: string | null;

  constructor(props: QuestionResponseProps) {
    this.questionId = props.questionId;
    this.positionIndex = props.positionIndex;
    this.snapshot = props.snapshot;
    this._submittedAnswer = props.submittedAnswer;
    this._isCorrect = props.isCorrect;
    this._scoreAwarded = props.scoreAwarded;
    this._timeSpentSeconds = props.timeSpentSeconds;
    this._flaggedForReview = props.flaggedForReview;
    this._answeredAt = props.answeredAt;
  }

  public get submittedAnswer(): SubmittedAnswer | null {
    return this._submittedAnswer;
  }

  public get isCorrect(): boolean | null {
    return this._isCorrect;
  }

  public get scoreAwarded(): number {
    return this._scoreAwarded;
  }

  public get timeSpentSeconds(): number {
    return this._timeSpentSeconds;
  }

  public get elapsedSeconds(): number {
    return this._timeSpentSeconds;
  }

  public get flaggedForReview(): boolean {
    return this._flaggedForReview;
  }

  public get answeredAt(): string | null {
    return this._answeredAt;
  }

  public submitAnswer(answer: SubmittedAnswer, deltaSeconds: number, answeredAt?: string): void {
    this._submittedAnswer = answer;
    this._timeSpentSeconds += deltaSeconds;
    this._answeredAt = answeredAt ?? new Date().toISOString();

    const result = ObjectiveAnswerEvaluator.evaluate(this.snapshot, answer);
    this._isCorrect = result.isCorrect;
    this._scoreAwarded = result.scoreAwarded;
  }

  public setFlaggedForReview(flagged: boolean): void {
    this._flaggedForReview = flagged;
  }

  public recordTimeSpent(deltaSeconds: number): void {
    if (deltaSeconds < 0) {
      throw new InvariantViolationException(
        'A-05',
        `deltaSeconds cannot be negative, got ${deltaSeconds}.`
      );
    }
    this._timeSpentSeconds += deltaSeconds;
  }

  public overrideScore(isCorrect: boolean, score: number): void {
    this._isCorrect = isCorrect;
    this._scoreAwarded = score;
  }

  public clone(): QuestionResponse {
    return new QuestionResponse({
      questionId: this.questionId,
      positionIndex: this.positionIndex,
      snapshot: this.snapshot, // immutable and deepFrozen
      submittedAnswer: this._submittedAnswer ? JSON.parse(JSON.stringify(this._submittedAnswer)) : null,
      isCorrect: this._isCorrect,
      scoreAwarded: this._scoreAwarded,
      timeSpentSeconds: this._timeSpentSeconds,
      flaggedForReview: this._flaggedForReview,
      answeredAt: this._answeredAt,
    });
  }
}
