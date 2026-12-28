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
import { TrashBatchId } from "./trash-batch-id";

export interface DisciplineProps {
  readonly id: DisciplineId;
  readonly name: NodeName;
  readonly lifecycle: LifecycleState;
}

export class Discipline {
  private readonly _id: DisciplineId;
  private _name: NodeName;
  private _lifecycle: LifecycleState;
  private readonly domainEvents: KnowledgeDomainEvent[] = [];

  private constructor(props: DisciplineProps) {
    this._id = props.id;
    this._name = props.name;
    this._lifecycle = props.lifecycle;
  }

  public static create(id: DisciplineId, name: NodeName): Discipline {
    const discipline = new Discipline({
      id,
      name,
      lifecycle: createActiveState(),
    });
    discipline.domainEvents.push({
      type: "discipline.created",
      disciplineId: id.value,
      name: name.value,
    });
    return discipline;
  }

  public static rehydrate(props: DisciplineProps): Discipline {
    return new Discipline(props);
  }

  public get id(): DisciplineId {
    return this._id;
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
        "DISCIPLINE_NOT_ACTIVE",
        "Only active disciplines can be renamed.",
      );
    }
    if (this._name.value === name.value) {
      return;
    }
    const previousName = this._name.value;
    this._name = name;
    this.domainEvents.push({
      type: "discipline.renamed",
      disciplineId: this._id.value,
      previousName,
      newName: name.value,
    });
  }

  public moveToTrash(batchId: TrashBatchId, trashedAt: string): void {
    const nextState = transitionToTrashed(this._lifecycle, batchId, trashedAt);
    this._lifecycle = nextState;
    this.domainEvents.push({
      type: "discipline.trashed",
      disciplineId: this._id.value,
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
      type: "discipline.restored",
      disciplineId: this._id.value,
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
