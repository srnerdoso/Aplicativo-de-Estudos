import { DomainEvent } from '../../shared/DomainEvent';

export interface DisciplineCreatedEvent extends DomainEvent {
  readonly eventName: 'DisciplineCreated';
  readonly name: string;
  readonly code: string;
}

export interface DisciplineUpdatedEvent extends DomainEvent {
  readonly eventName: 'DisciplineUpdated';
  readonly name: string;
  readonly code: string;
}

export interface DisciplineTrashedEvent extends DomainEvent {
  readonly eventName: 'DisciplineTrashed';
  readonly trashBatchId: string;
  readonly deletedAt: string;
}

export interface DisciplineRestoredEvent extends DomainEvent {
  readonly eventName: 'DisciplineRestored';
}

export interface SubjectCreatedEvent extends DomainEvent {
  readonly eventName: 'SubjectCreated';
  readonly disciplineId: string;
  readonly name: string;
  readonly code: string;
}

export interface SubjectUpdatedEvent extends DomainEvent {
  readonly eventName: 'SubjectUpdated';
  readonly disciplineId: string;
  readonly name: string;
  readonly code: string;
}

export interface SubjectTrashedEvent extends DomainEvent {
  readonly eventName: 'SubjectTrashed';
  readonly disciplineId: string;
  readonly trashBatchId: string;
  readonly deletedAt: string;
}

export interface SubjectRestoredEvent extends DomainEvent {
  readonly eventName: 'SubjectRestored';
  readonly disciplineId: string;
}

export interface SubtopicCreatedEvent extends DomainEvent {
  readonly eventName: 'SubtopicCreated';
  readonly subjectId: string;
  readonly parentSubtopicId: string | null;
  readonly name: string;
  readonly code: string;
}

export interface SubtopicUpdatedEvent extends DomainEvent {
  readonly eventName: 'SubtopicUpdated';
  readonly subjectId: string;
  readonly parentSubtopicId: string | null;
  readonly name: string;
  readonly code: string;
}

export interface SubtopicTrashedEvent extends DomainEvent {
  readonly eventName: 'SubtopicTrashed';
  readonly subjectId: string;
  readonly trashBatchId: string;
  readonly deletedAt: string;
}

export interface SubtopicRestoredEvent extends DomainEvent {
  readonly eventName: 'SubtopicRestored';
  readonly subjectId: string;
}
