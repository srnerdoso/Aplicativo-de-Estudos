import { InvariantViolationException } from '../shared/DomainException';
import { SubmittedAnswer } from './QuestionResponse';

export interface AnswerRevisionProps {
  readonly id: string;
  readonly attemptId: string;
  readonly questionId: string;
  readonly previousAnswer?: SubmittedAnswer | null;
  readonly newAnswer?: SubmittedAnswer | null;
  readonly previousIsCorrect: boolean;
  readonly newIsCorrect: boolean;
  readonly previousScore: number;
  readonly newScore: number;
  readonly reason: string;
  readonly amendedAt: string;
}

export class AnswerRevision {
  public readonly id: string;
  public readonly attemptId: string;
  public readonly questionId: string;
  public readonly previousAnswer: SubmittedAnswer | null;
  public readonly newAnswer: SubmittedAnswer | null;
  public readonly previousIsCorrect: boolean;
  public readonly newIsCorrect: boolean;
  public readonly previousScore: number;
  public readonly newScore: number;
  public readonly reason: string;
  public readonly amendedAt: string;

  constructor(props: AnswerRevisionProps) {
    if (!props.id || typeof props.id !== 'string') {
      throw new InvariantViolationException('A-10', 'AnswerRevision id cannot be empty.');
    }
    if (!props.attemptId || typeof props.attemptId !== 'string') {
      throw new InvariantViolationException('A-10', 'AnswerRevision attemptId cannot be empty.');
    }
    if (!props.questionId || typeof props.questionId !== 'string') {
      throw new InvariantViolationException('A-10', 'AnswerRevision questionId cannot be empty.');
    }
    const trimmedReason = props.reason ? props.reason.trim() : '';
    if (!trimmedReason) {
      throw new InvariantViolationException(
        'A-10',
        'AnswerRevision requires a valid, non-empty audit reason.'
      );
    }
    if (props.newScore < 0.0 || props.newScore > 1.0) {
      throw new InvariantViolationException(
        'A-11',
        `newScore must be between 0.0 and 1.0, got ${props.newScore}.`
      );
    }

    this.id = props.id;
    this.attemptId = props.attemptId;
    this.questionId = props.questionId;
    this.previousAnswer = props.previousAnswer ?? null;
    this.newAnswer = props.newAnswer ?? null;
    this.previousIsCorrect = props.previousIsCorrect;
    this.newIsCorrect = props.newIsCorrect;
    this.previousScore = props.previousScore;
    this.newScore = props.newScore;
    this.reason = trimmedReason;
    this.amendedAt = props.amendedAt;

    Object.freeze(this);
  }

  public get amendedIsCorrect(): boolean {
    return this.newIsCorrect;
  }

  public static create(props: AnswerRevisionProps): AnswerRevision {
    return new AnswerRevision(props);
  }
}
