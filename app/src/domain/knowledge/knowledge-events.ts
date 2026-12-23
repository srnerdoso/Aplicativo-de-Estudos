export interface DisciplineCreatedEvent {
  readonly type: "discipline.created";
  readonly disciplineId: string;
  readonly name: string;
}

export interface DisciplineRenamedEvent {
  readonly type: "discipline.renamed";
  readonly disciplineId: string;
  readonly previousName: string;
  readonly newName: string;
}

export interface DisciplineTrashedEvent {
  readonly type: "discipline.trashed";
  readonly disciplineId: string;
  readonly batchId: string;
  readonly trashedAt: string;
}

export interface DisciplineRestoredEvent {
  readonly type: "discipline.restored";
  readonly disciplineId: string;
  readonly batchId: string;
}

export type KnowledgeDomainEvent =
  | DisciplineCreatedEvent
  | DisciplineRenamedEvent
  | DisciplineTrashedEvent
  | DisciplineRestoredEvent;
