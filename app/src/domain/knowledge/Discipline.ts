import { AggregateRoot } from '../shared/AggregateRoot';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import {
  KnowledgeHierarchyPolicy,
  KnowledgeNodeType,
  NamedKnowledgeNode,
} from './KnowledgeHierarchyPolicy';
import {
  DisciplineCreatedEvent,
  DisciplineRestoredEvent,
  DisciplineTrashedEvent,
  DisciplineUpdatedEvent,
} from './events/KnowledgeEvents';

export interface DisciplineProps {
  id: string;
  name: string;
  code: string;
  orderIndex: number;
  description: string;
  prerequisiteIds: string[];
  lifecycle: LifecycleState;
  syncMetadata: SyncMetadata;
  createdAt: string;
}

export class Discipline extends AggregateRoot<string> implements NamedKnowledgeNode {
  public readonly nodeType: KnowledgeNodeType = 'discipline';
  private _name: string;
  private _code: string;
  private _orderIndex: number;
  private _description: string;
  private _prerequisiteIds: string[];
  private _lifecycle: LifecycleState;
  private _syncMetadata: SyncMetadata;
  private readonly _createdAt: string;

  private constructor(props: DisciplineProps) {
    super(props.id);
    this._name = props.name;
    this._code = props.code;
    this._orderIndex = props.orderIndex;
    this._description = props.description;
    this._prerequisiteIds = [...props.prerequisiteIds];
    this._lifecycle = props.lifecycle;
    this._syncMetadata = props.syncMetadata;
    this._createdAt = props.createdAt;
  }

  public static create(params: {
    id: string;
    name: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
    syncMetadata: SyncMetadata;
    createdAt?: string;
  }): Discipline {
    KnowledgeHierarchyPolicy.assertValidId(params.id, 'Discipline id');
    const validName = KnowledgeHierarchyPolicy.assertValidName(params.name, 'Discipline name');
    const nowIso = params.createdAt ?? new Date().toISOString();

    const discipline = new Discipline({
      id: params.id.trim(),
      name: validName,
      code: params.code?.trim() ?? '',
      orderIndex: params.orderIndex ?? 0,
      description: params.description?.trim() ?? '',
      prerequisiteIds: params.prerequisiteIds ? [...params.prerequisiteIds] : [],
      lifecycle: LifecycleState.active(),
      syncMetadata: params.syncMetadata,
      createdAt: nowIso,
    });

    const event: DisciplineCreatedEvent = {
      eventId: `evt-disc-created-${discipline.id}-${Date.now()}`,
      eventName: 'DisciplineCreated',
      aggregateId: discipline.id,
      occurredAt: nowIso,
      name: discipline._name,
      code: discipline._code,
    };
    discipline.addDomainEvent(event);

    return discipline;
  }

  public static reconstitute(props: DisciplineProps): Discipline {
    return new Discipline(props);
  }

  public get name(): string {
    return this._name;
  }

  public get code(): string {
    return this._code;
  }

  public get orderIndex(): number {
    return this._orderIndex;
  }

  public get description(): string {
    return this._description;
  }

  public get prerequisiteIds(): ReadonlyArray<string> {
    return this._prerequisiteIds;
  }

  public get lifecycle(): LifecycleState {
    return this._lifecycle;
  }

  public get lifecycleStatus(): string {
    return this._lifecycle.status;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  public get createdAt(): string {
    return this._createdAt;
  }

  public get isActive(): boolean {
    return this._lifecycle.isActive();
  }

  public rename(newName: string, nextSync: SyncMetadata): void {
    const validName = KnowledgeHierarchyPolicy.assertValidName(newName, 'Discipline name');
    this._name = validName;
    this._syncMetadata = nextSync;

    const event: DisciplineUpdatedEvent = {
      eventId: `evt-disc-updated-${this.id}-${Date.now()}`,
      eventName: 'DisciplineUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      name: this._name,
      code: this._code,
    };
    this.addDomainEvent(event);
  }

  public updateCode(newCode: string, nextSync: SyncMetadata): void {
    this._code = newCode.trim();
    this._syncMetadata = nextSync;
  }

  public reorder(newOrderIndex: number, nextSync: SyncMetadata): void {
    this._orderIndex = Math.max(0, newOrderIndex);
    this._syncMetadata = nextSync;
  }

  public updateDescription(newDescription: string, nextSync: SyncMetadata): void {
    this._description = newDescription.trim();
    this._syncMetadata = nextSync;
  }

  public setPrerequisites(prerequisiteIds: string[], nextSync: SyncMetadata): void {
    // Check self-dependency
    if (prerequisiteIds.includes(this.id)) {
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(this.id, prerequisiteIds, [this]);
    }
    this._prerequisiteIds = [...prerequisiteIds];
    this._syncMetadata = nextSync;
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;

    const event: DisciplineTrashedEvent = {
      eventId: `evt-disc-trashed-${this.id}-${Date.now()}`,
      eventName: 'DisciplineTrashed',
      aggregateId: this.id,
      occurredAt: deletedAt,
      trashBatchId: batchId,
      deletedAt,
    };
    this.addDomainEvent(event);
  }

  public restoreFromTrash(nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.restore();
    this._syncMetadata = nextSync;

    const event: DisciplineRestoredEvent = {
      eventId: `evt-disc-restored-${this.id}-${Date.now()}`,
      eventName: 'DisciplineRestored',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
    };
    this.addDomainEvent(event);
  }
}
