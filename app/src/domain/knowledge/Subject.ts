import { DisciplineId } from "./discipline-id";
import { KnowledgeDomainError } from "./knowledge-errors";
import { KnowledgeDomainEvent } from "./knowledge-events";
import {
  LifecycleState,
  createActiveState,
  isActiveState,
  isTrashedState,
  transitionToActive,
  transitionToTrashed,
} from "./lifecycle-state";
import { NodeName } from "./node-name";
import { SubjectId } from "./subject-id";
import { TrashBatchId } from "./trash-batch-id";

export interface SubjectProps {
  readonly id: SubjectId;
  readonly disciplineId: DisciplineId;
  readonly name: NodeName;
  readonly lifecycle: LifecycleState;
}

export class Subject {
  private readonly _id: SubjectId;
  private readonly _disciplineId: DisciplineId;
  private _name: NodeName;
  private _lifecycle: LifecycleState;
  private readonly domainEvents: KnowledgeDomainEvent[] = [];

  private constructor(props: SubjectProps) {
    this._id = props.id;
    this._disciplineId = props.disciplineId;
    this._name = props.name;
    this._lifecycle = props.lifecycle;
  }

  public static create(
    id: SubjectId,
    disciplineId: DisciplineId,
    name: NodeName,
  ): Subject {
    const subject = new Subject({
      id,
      disciplineId,
      name,
      lifecycle: createActiveState(),
    });
    subject.domainEvents.push({
      type: "subject.created",
      subjectId: id.value,
      disciplineId: disciplineId.value,
      name: name.value,
    });
    return subject;
  }

  public static rehydrate(props: SubjectProps): Subject {
    return new Subject(props);
  }

  public get id(): SubjectId {
    return this._id;
  }

  public get disciplineId(): DisciplineId {
    return this._disciplineId;
  }

  public get name(): NodeName {
    return this._name;
  }

  public get lifecycle(): LifecycleState {
    return this._lifecycle;
  }

  public rename(name: NodeName): void {
    if (!isActiveState(this._lifecycle)) {
      throw new KnowledgeDomainError(
        "SUBJECT_NOT_ACTIVE",
        "Only active subjects can be renamed.",
      );
    }
    if (this._name.value === name.value) {
      return;
    }
    const previousName = this._name.value;
    this._name = name;
    this.domainEvents.push({
      type: "subject.renamed",
      subjectId: this._id.value,
      disciplineId: this._disciplineId.value,
      previousName,
      newName: name.value,
    });
  }

  public moveToTrash(batchId: TrashBatchId, trashedAt: string): void {
    const nextState = transitionToTrashed(this._lifecycle, batchId, trashedAt);
    this._lifecycle = nextState;
    this.domainEvents.push({
      type: "subject.trashed",
      subjectId: this._id.value,
      disciplineId: this._disciplineId.value,
      batchId: nextState.batchId.value,
      trashedAt: nextState.trashedAt,
    });
  }

  public restore(): void {
    if (!isTrashedState(this._lifecycle)) {
      transitionToActive(this._lifecycle);
      return;
    }
    const restoredFromBatch = this._lifecycle.batchId;
    this._lifecycle = transitionToActive(this._lifecycle);
    this.domainEvents.push({
      type: "subject.restored",
      subjectId: this._id.value,
      disciplineId: this._disciplineId.value,
      batchId: restoredFromBatch.value,
    });
  }

  public pullDomainEvents(): readonly KnowledgeDomainEvent[] {
    if (this.domainEvents.length === 0) {
      return [];
    }
    const events = [...this.domainEvents];
    this.domainEvents.length = 0;
    return events;
  }
}
