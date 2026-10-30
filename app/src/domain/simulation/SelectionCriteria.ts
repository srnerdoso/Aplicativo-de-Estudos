import { DifficultyLevelType } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { ValueObject } from '../shared/ValueObject';
import { QuestionType } from '../question/QuestionSnapshot';

export interface SelectionCriteriaProps {
  readonly nodeRefs: ReadonlyArray<KnowledgeNodeRef>;
  readonly difficulties?: ReadonlyArray<DifficultyLevelType>;
  readonly questionTypes?: ReadonlyArray<QuestionType>;
  readonly requestedCount: number;
  readonly targetWeakPointNodeId?: string;
  readonly allowMixedDisciplines?: boolean;
  readonly allowMixedSubjects?: boolean;
  readonly onlyUnanswered?: boolean;
  readonly previouslyWrong?: boolean;
  readonly weakPointsOnly?: boolean;
  readonly randomize?: boolean;
  readonly seed?: string;
}

export class SelectionCriteria extends ValueObject<SelectionCriteriaProps> {
  constructor(props: SelectionCriteriaProps) {
    if (props.requestedCount < 1 || props.requestedCount > 200) {
      throw new InvariantViolationException(
        'S-03',
        `Criteria requestedCount must be between 1 and 200, got ${props.requestedCount}.`
      );
    }
    super({
      nodeRefs: props.nodeRefs ? [...props.nodeRefs] : [],
      difficulties: props.difficulties ? [...props.difficulties] : undefined,
      questionTypes: props.questionTypes ? [...props.questionTypes] : undefined,
      requestedCount: props.requestedCount,
      targetWeakPointNodeId: props.targetWeakPointNodeId,
      allowMixedDisciplines: props.allowMixedDisciplines ?? true,
      allowMixedSubjects: props.allowMixedSubjects ?? true,
      onlyUnanswered: props.onlyUnanswered ?? false,
      previouslyWrong: props.previouslyWrong ?? false,
      weakPointsOnly: props.weakPointsOnly ?? false,
      randomize: props.randomize ?? true,
      seed: props.seed,
    });
  }

  public get nodeRefs(): ReadonlyArray<KnowledgeNodeRef> {
    return this.props.nodeRefs;
  }

  public get difficulties(): ReadonlyArray<DifficultyLevelType> | undefined {
    return this.props.difficulties;
  }

  public get questionTypes(): ReadonlyArray<QuestionType> | undefined {
    return this.props.questionTypes;
  }

  public get requestedCount(): number {
    return this.props.requestedCount;
  }

  public get targetWeakPointNodeId(): string | undefined {
    return this.props.targetWeakPointNodeId;
  }

  public get allowMixedDisciplines(): boolean {
    return this.props.allowMixedDisciplines ?? true;
  }

  public get allowMixedSubjects(): boolean {
    return this.props.allowMixedSubjects ?? true;
  }

  public get onlyUnanswered(): boolean {
    return this.props.onlyUnanswered ?? false;
  }

  public get previouslyWrong(): boolean {
    return this.props.previouslyWrong ?? false;
  }

  public get weakPointsOnly(): boolean {
    return this.props.weakPointsOnly ?? false;
  }

  public get randomize(): boolean {
    return this.props.randomize ?? true;
  }

  public get seed(): string | undefined {
    return this.props.seed;
  }

  public static create(props: SelectionCriteriaProps): SelectionCriteria {
    return new SelectionCriteria(props);
  }

  public toSnapshot(): Record<string, unknown> {
    return {
      nodeRefs: this.props.nodeRefs.map((n) => ({
        disciplineId: n.disciplineId,
        subjectId: n.subjectId,
        subtopicId: n.subtopicId,
      })),
      difficulties: this.props.difficulties,
      questionTypes: this.props.questionTypes,
      requestedCount: this.props.requestedCount,
      targetWeakPointNodeId: this.props.targetWeakPointNodeId,
      allowMixedDisciplines: this.props.allowMixedDisciplines,
      allowMixedSubjects: this.props.allowMixedSubjects,
      onlyUnanswered: this.props.onlyUnanswered,
      previouslyWrong: this.props.previouslyWrong,
      weakPointsOnly: this.props.weakPointsOnly,
      randomize: this.props.randomize,
      seed: this.props.seed,
    };
  }
}
