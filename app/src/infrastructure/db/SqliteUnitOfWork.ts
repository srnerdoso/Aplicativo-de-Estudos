import { invoke } from '@tauri-apps/api/core';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { IEventBus } from '../../domain/shared/IEventBus';
import { AggregateRoot } from '../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../domain/shared/DomainEvent';
import { TauriInvokeFn } from './TauriSqliteConnection';

function normalizeError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  return new Error(typeof err === 'string' ? err : String(err));
}

export class SqliteUnitOfWork implements IUnitOfWork {
  private activeTxId: string | null = null;
  private stagedEvents: DomainEvent[] = [];
  private readonly eventBus: IEventBus;
  private readonly invokeFn: TauriInvokeFn;

  constructor(eventBus: IEventBus, invokeFn: TauriInvokeFn = invoke) {
    this.eventBus = eventBus;
    this.invokeFn = invokeFn;
  }

  public async begin(): Promise<string> {
    if (this.activeTxId !== null) {
      throw new Error(
        `Transaction '${this.activeTxId}' is already active. Nested or concurrent transactions are not supported.`
      );
    }

    try {
      const txId = await this.invokeFn<string>('db_begin_tx');
      this.activeTxId = txId;
      this.stagedEvents = [];
      return txId;
    } catch (err) {
      throw normalizeError(err);
    }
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

    const txId = this.activeTxId;
    const eventsToPublish = [...this.stagedEvents];

    try {
      await this.invokeFn<void>('db_commit_tx', { txId });
    } catch (err) {
      throw normalizeError(err);
    } finally {
      this.activeTxId = null;
      this.stagedEvents = [];
    }

    // Enforce Guardrail 2: events are published strictly AFTER successful db_commit_tx
    if (eventsToPublish.length > 0) {
      await this.eventBus.publishAll(eventsToPublish);
    }
  }

  public async rollback(): Promise<void> {
    if (this.activeTxId === null) {
      throw new Error('No active transaction to rollback');
    }

    const txId = this.activeTxId;

    try {
      await this.invokeFn<void>('db_rollback_tx', { txId });
    } catch (err) {
      throw normalizeError(err);
    } finally {
      this.activeTxId = null;
      this.stagedEvents = [];
    }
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
      if (this.activeTxId !== null) {
        try {
          await this.rollback();
        } catch {
          // Preserve the original work error; rollback() already cleared state in finally
        }
      }
      throw error;
    }
  }
}
