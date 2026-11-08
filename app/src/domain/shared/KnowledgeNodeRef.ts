import { ValueObject } from './ValueObject';
import { InvariantViolationException } from './DomainException';

export type KnowledgeNodeKind = 'discipline' | 'subject' | 'subtopic';

export interface KnowledgeNodeRefProps {
  readonly disciplineId: string;
  readonly subjectId: string | null;
  readonly subtopicId: string | null;
}

export class KnowledgeNodeRef extends ValueObject<KnowledgeNodeRefProps> {
  constructor(props: KnowledgeNodeRefProps) {
    if (!props.disciplineId || typeof props.disciplineId !== 'string' || props.disciplineId.trim().length === 0) {
      throw new InvariantViolationException('K-01', 'disciplineId cannot be empty');
    }
    if (props.subtopicId !== null && typeof props.subtopicId === 'string' && props.subtopicId.trim().length > 0) {
      if (!props.subjectId || typeof props.subjectId !== 'string' || props.subjectId.trim().length === 0) {
        throw new InvariantViolationException(
          'K-01',
          'subtopicId requires a valid, non-empty subjectId in the knowledge hierarchy'
        );
      }
    }
    if (props.subjectId !== null && (typeof props.subjectId !== 'string' || props.subjectId.trim().length === 0)) {
      throw new InvariantViolationException('K-01', 'subjectId if provided cannot be empty');
    }
    if (props.subtopicId !== null && (typeof props.subtopicId !== 'string' || props.subtopicId.trim().length === 0)) {
      throw new InvariantViolationException('K-01', 'subtopicId if provided cannot be empty');
    }
    super({
      disciplineId: props.disciplineId.trim(),
      subjectId: props.subjectId ? props.subjectId.trim() : null,
      subtopicId: props.subtopicId ? props.subtopicId.trim() : null,
    });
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

  public get kind(): KnowledgeNodeKind {
    if (this.props.subtopicId !== null) {
      return 'subtopic';
    }
    if (this.props.subjectId !== null) {
      return 'subject';
    }
    return 'discipline';
  }

  public get id(): string {
    return this.props.subtopicId ?? this.props.subjectId ?? this.props.disciplineId;
  }

  public toKey(): string {
    return `${this.kind}:${this.id}`;
  }

  public static create(kind: KnowledgeNodeKind, id: string): KnowledgeNodeRef {
    if (kind === 'discipline') {
      return KnowledgeNodeRef.forDiscipline(id);
    }
    if (kind === 'subject') {
      return KnowledgeNodeRef.forSubject(id, id);
    }
    return KnowledgeNodeRef.forSubtopic(id, id, id);
  }

  public static forDiscipline(disciplineId: string): KnowledgeNodeRef {
    return new KnowledgeNodeRef({
      disciplineId,
      subjectId: null,
      subtopicId: null,
    });
  }

  public static forSubject(disciplineId: string, subjectId: string): KnowledgeNodeRef {
    return new KnowledgeNodeRef({
      disciplineId,
      subjectId,
      subtopicId: null,
    });
  }

  public static forSubtopic(
    disciplineId: string,
    subjectId: string,
    subtopicId: string
  ): KnowledgeNodeRef {
    return new KnowledgeNodeRef({
      disciplineId,
      subjectId,
      subtopicId,
    });
  }
}
