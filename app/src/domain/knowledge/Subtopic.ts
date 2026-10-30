import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import {
  KnowledgeHierarchyPolicy,
  KnowledgeNodeType,
  NamedKnowledgeNode,
} from './KnowledgeHierarchyPolicy';
import {
  SubtopicCreatedEvent,
  SubtopicRestoredEvent,
  SubtopicTrashedEvent,
  SubtopicUpdatedEvent,
} from './events/KnowledgeEvents';

export interface SubtopicProps {
  id: string;
  subjectId: string;
  parentSubtopicId: string | null;
  name: string;
  code: string;
  orderIndex: number;
  description: string;
  prerequisiteIds: string[];
  lifecycle: LifecycleState;
  syncMetadata: SyncMetadata;
  createdAt: string;
}

export class Subtopic extends AggregateRoot<string> implements NamedKnowledgeNode {
  public readonly nodeType: KnowledgeNodeType = 'subtopic';
  public readonly subjectId: string;
  public readonly parentSubtopicId: string | null;
  private _name: string;
  private _code: string;
  private _orderIndex: number;
  private _description: string;
  private _prerequisiteIds: string[];
  private _lifecycle: LifecycleState;
  private _syncMetadata: SyncMetadata;
  private readonly _createdAt: string;

  private constructor(props: SubtopicProps) {
    super(props.id);
    this.subjectId = props.subjectId;
    this.parentSubtopicId = props.parentSubtopicId;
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
    subjectId: string;
    parentSubtopicId?: string | null;
    name: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
    syncMetadata: SyncMetadata;
    createdAt?: string;
  }): Subtopic {
    KnowledgeHierarchyPolicy.assertValidId(params.id, 'Subtopic id');
    if (!params.subjectId || params.subjectId.trim().length === 0) {
      throw new InvariantViolationException('K-02', 'Subtopic must have a valid subject parent ID');
    }
    const parentSubtopicId = params.parentSubtopicId ? params.parentSubtopicId.trim() : null;
    if (parentSubtopicId === params.id.trim()) {
      throw new InvariantViolationException('K-02', 'Subtopic cannot be parent of itself');
    }

    const validName = KnowledgeHierarchyPolicy.assertValidName(params.name, 'Subtopic name');
    const nowIso = params.createdAt ?? new Date().toISOString();

    const subtopic = new Subtopic({
      id: params.id.trim(),
      subjectId: params.subjectId.trim(),
      parentSubtopicId,
      name: validName,
      code: params.code?.trim() ?? '',
      orderIndex: params.orderIndex ?? 0,
      description: params.description?.trim() ?? '',
      prerequisiteIds: params.prerequisiteIds ? [...params.prerequisiteIds] : [],
      lifecycle: LifecycleState.active(),
      syncMetadata: params.syncMetadata,
      createdAt: nowIso,
    });

    const event: SubtopicCreatedEvent = {
      eventId: `evt-subtopic-created-${subtopic.id}-${Date.now()}`,
      eventName: 'SubtopicCreated',
      aggregateId: subtopic.id,
      occurredAt: nowIso,
      subjectId: subtopic.subjectId,
      parentSubtopicId: subtopic.parentSubtopicId,
      name: subtopic._name,
      code: subtopic._code,
    };
    subtopic.addDomainEvent(event);

    return subtopic;
  }

  public static reconstitute(props: SubtopicProps): Subtopic {
    return new Subtopic(props);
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
    const validName = KnowledgeHierarchyPolicy.assertValidName(newName, 'Subtopic name');
    this._name = validName;
    this._syncMetadata = nextSync;

    const event: SubtopicUpdatedEvent = {
      eventId: `evt-subtopic-updated-${this.id}-${Date.now()}`,
      eventName: 'SubtopicUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      subjectId: this.subjectId,
      parentSubtopicId: this.parentSubtopicId,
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
    if (prerequisiteIds.includes(this.id)) {
      KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(this.id, prerequisiteIds, [this]);
    }
    this._prerequisiteIds = [...prerequisiteIds];
    this._syncMetadata = nextSync;
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;

    const event: SubtopicTrashedEvent = {
      eventId: `evt-subtopic-trashed-${this.id}-${Date.now()}`,
      eventName: 'SubtopicTrashed',
      aggregateId: this.id,
      occurredAt: deletedAt,
      subjectId: this.subjectId,
      trashBatchId: batchId,
      deletedAt,
    };
    this.addDomainEvent(event);
  }

  public restoreFromTrash(nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.restore();
    this._syncMetadata = nextSync;

    const event: SubtopicRestoredEvent = {
      eventId: `evt-subtopic-restored-${this.id}-${Date.now()}`,
      eventName: 'SubtopicRestored',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      subjectId: this.subjectId,
    };
    this.addDomainEvent(event);
  }
}
