import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

export interface ThematicClassificationProps {
  readonly disciplineId: string;
  readonly subjectId: string | null;
  readonly subtopicId: string | null;
  readonly isPrimary: boolean;
}

export class ThematicClassification extends ValueObject<ThematicClassificationProps> {
  constructor(props: ThematicClassificationProps) {
    if (!props.disciplineId || typeof props.disciplineId !== 'string' || props.disciplineId.trim().length === 0) {
      throw new InvariantViolationException('K-01', 'ThematicClassification disciplineId cannot be empty');
    }
    const subjectId = props.subjectId && props.subjectId.trim().length > 0 ? props.subjectId.trim() : null;
    const subtopicId = props.subtopicId && props.subtopicId.trim().length > 0 ? props.subtopicId.trim() : null;

    if (subtopicId !== null && subjectId === null) {
      throw new InvariantViolationException(
        'K-01',
        'ThematicClassification subtopicId requires a valid, non-empty subjectId'
      );
    }

    super({
      disciplineId: props.disciplineId.trim(),
      subjectId,
      subtopicId,
      isPrimary: Boolean(props.isPrimary),
    });
  }

  public get isPrimary(): boolean {
    return this.props.isPrimary;
  }

  public get disciplineId(): string {
    return this.props.disciplineId;
  }

  public get subjectId(): string | null {
    return this.props.subjectId;
  }

  public get subtopicId(): string | null {
    return this.props.subtopicId;
  }

  public toKey(): string {
    return `${this.props.disciplineId}:${this.props.subjectId ?? ''}:${this.props.subtopicId ?? ''}`;
  }
}
