import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { IEventBus } from '../../domain/shared/IEventBus';
import { AggregateRoot } from '../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../domain/shared/DomainEvent';

export interface SnapshotableRepository {
  createSnapshot(): unknown;
  restoreSnapshot(snapshot: unknown): void;
}

export class InMemoryUnitOfWork implements IUnitOfWork {
  private activeTxId: string | null = null;
  private txCounter: number = 0;
  private stagedEvents: DomainEvent[] = [];
  private readonly repositories: SnapshotableRepository[] = [];
  private readonly snapshots: Map<SnapshotableRepository, unknown> = new Map();
  private readonly eventBus: IEventBus;

  constructor(eventBus: IEventBus, repositories: SnapshotableRepository[] = []) {
    this.eventBus = eventBus;
    this.repositories = [...repositories];
  }

  public registerRepository(repository: SnapshotableRepository): void {
    if (!this.repositories.includes(repository)) {
      this.repositories.push(repository);
      if (this.activeTxId !== null) {
        this.snapshots.set(repository, repository.createSnapshot());
      }
    }
  }

  public async begin(): Promise<string> {
    if (this.activeTxId !== null) {
      throw new Error(
        `Transaction '${this.activeTxId}' is already active. Nested or concurrent transactions are not supported.`
      );
    }

    this.activeTxId = `inmem-tx-${++this.txCounter}`;
    this.stagedEvents = [];
    this.snapshots.clear();

    for (const repo of this.repositories) {
      this.snapshots.set(repo, repo.createSnapshot());
    }

    return this.activeTxId;
  }

  public getActiveTransactionId(): string | null {
    return this.activeTxId;
  }

  public collectEventsFrom(aggregate: AggregateRoot<unknown>): void {
    if (this.activeTxId === null) {
      throw new Error('Cannot collect domain events outside an active UnitOfWork transaction');
    }
    const events = aggregate.pullDomainEvents();
    this.stagedEvents.push(...events);
  }

  public addDomainEvents(events: ReadonlyArray<DomainEvent>): void {
    if (this.activeTxId === null) {
      throw new Error('Cannot add domain events outside an active UnitOfWork transaction');
    }
    this.stagedEvents.push(...events);
  }

  public async commit(): Promise<void> {
    if (this.activeTxId === null) {
      throw new Error('No active transaction to commit');
    }

    // Atomically freeze and clear staged events before releasing transaction state
    const eventsToPublish = [...this.stagedEvents];
    this.stagedEvents = [];
    this.snapshots.clear();
    this.activeTxId = null;

    // Enforce Guardrail 2: events are published strictly AFTER successful commit
    await this.eventBus.publishAll(eventsToPublish);
  }

  public async rollback(): Promise<void> {
    if (this.activeTxId === null) {
      throw new Error('No active transaction to rollback');
    }

    // Restore snapshots for all registered repositories
    for (const [repo, snapshot] of this.snapshots.entries()) {
      repo.restoreSnapshot(snapshot);
    }

    // Discard all staged events without publishing
    this.stagedEvents = [];
    this.snapshots.clear();
    this.activeTxId = null;
  }

  public async execute<TResult>(
    work: (txId: string, uow: IUnitOfWork) => Promise<TResult>
  ): Promise<TResult> {
    const txId = await this.begin();
    try {
      const result = await work(txId, this);
      await this.commit();
      return result;
    } catch (error) {
      await this.rollback();
      throw error;
    }
  }
}
