import { DifficultyLevelType } from '../shared/DifficultyLevel';
import { orderOptionsByIds } from './OptionShuffler';

export type StatementFormat = 'PLAIN_TEXT' | 'MARKDOWN' | 'HTML';
export type QuestionStatus = 'DRAFT' | 'ACTIVE' | 'OUTDATED' | 'CANCELLED';
export type QuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'assertion_reasoning'
  | 'open_ended';

export interface QuestionSnapshotOption {
  readonly id: string;
  readonly text: string;
  readonly explanation?: string;
  readonly pinned?: boolean;
}

export interface QuestionSnapshotClassification {
  readonly disciplineId: string;
  readonly subjectId: string | null;
  readonly subtopicId: string | null;
  readonly isPrimary: boolean;
}

export interface QuestionSnapshotProps {
  readonly questionId: string;
  readonly version: number;
  readonly questionType: QuestionType;
  readonly statement: string;
  readonly statementFormat: StatementFormat;
  readonly difficulty: DifficultyLevelType;
  readonly explanation?: string;
  readonly options?: ReadonlyArray<QuestionSnapshotOption>;
  readonly optionOrder?: ReadonlyArray<string>;
  readonly shuffleLocked?: boolean;
  readonly correctOptionId?: string;
  readonly correctOptionIds?: ReadonlyArray<string>;
  readonly trueFalseValue?: boolean;
  readonly assertionReasoning?: {
    readonly assertion: string;
    readonly reason: string;
    readonly relationType: string;
  };
  readonly openEndedRubric?: {
    readonly expectedKeywords: ReadonlyArray<string>;
    readonly maxScore: number;
  };
  readonly contentData: Readonly<Record<string, unknown>>;
  readonly classifications: ReadonlyArray<QuestionSnapshotClassification>;
  readonly capturedAt: string;
}

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  // Freeze current object/array
  Object.freeze(obj);

  // Recursively freeze all property values
  const propNames = Object.getOwnPropertyNames(obj);
  for (const name of propNames) {
    const value = (obj as Record<string, unknown>)[name];
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
      deepFreeze(value);
    }
  }

  return obj;
}

export class QuestionSnapshot {
  public readonly questionId: string;
  public readonly version: number;
  public readonly questionType: QuestionType;
  public readonly statement: string;
  public readonly statementFormat: StatementFormat;
  public readonly difficulty: DifficultyLevelType;
  public readonly explanation?: string;
  public readonly options: ReadonlyArray<QuestionSnapshotOption>;
  public readonly optionOrder?: ReadonlyArray<string>;
  public readonly shuffleLocked?: boolean;
  public readonly correctOptionId?: string;
  public readonly correctOptionIds?: ReadonlyArray<string>;
  public readonly trueFalseValue?: boolean;
  public readonly assertionReasoning?: {
    readonly assertion: string;
    readonly reason: string;
    readonly relationType: string;
  };
  public readonly openEndedRubric?: {
    readonly expectedKeywords: ReadonlyArray<string>;
    readonly maxScore: number;
  };
  public readonly contentData: Readonly<Record<string, unknown>>;
  public readonly classifications: ReadonlyArray<QuestionSnapshotClassification>;
  public readonly capturedAt: string;

  constructor(props: QuestionSnapshotProps) {
    this.questionId = props.questionId;
    this.version = props.version;
    this.questionType = props.questionType;
    this.statement = props.statement;
    this.statementFormat = props.statementFormat;
    this.difficulty = props.difficulty;
    this.explanation = props.explanation;
    this.options = props.options ? props.options.map((o) => ({ ...o })) : [];
    this.optionOrder = props.optionOrder ? [...props.optionOrder] : undefined;
    this.shuffleLocked = props.shuffleLocked;
    this.correctOptionId = props.correctOptionId;
    this.correctOptionIds = props.correctOptionIds ? [...props.correctOptionIds] : undefined;
    this.trueFalseValue = props.trueFalseValue;
    this.assertionReasoning = props.assertionReasoning ? { ...props.assertionReasoning } : undefined;
    this.openEndedRubric = props.openEndedRubric
      ? {
          expectedKeywords: [...props.openEndedRubric.expectedKeywords],
          maxScore: props.openEndedRubric.maxScore,
        }
      : undefined;
    this.contentData = { ...props.contentData };
    this.classifications = props.classifications.map((c) => ({ ...c }));
    this.capturedAt = props.capturedAt;

    // Enforce Guardrail 4: Deep recursive freezing of this instance and all nested objects
    deepFreeze(this);
  }

  public getOrderedOptions(): ReadonlyArray<QuestionSnapshotOption> {
    return orderOptionsByIds(this.options, this.optionOrder);
  }

  public static create(props: QuestionSnapshotProps): QuestionSnapshot {
    return new QuestionSnapshot(props);
  }
}
