import { AggregateRoot } from './AggregateRoot';
import { DomainEvent } from './DomainEvent';

export interface IUnitOfWork {
  begin(): Promise<string>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  getActiveTransactionId(): string | null;
  collectEventsFrom(aggregate: AggregateRoot<unknown>): void;
  addDomainEvents(events: ReadonlyArray<DomainEvent>): void;
  execute<TResult>(
    work: (txId: string, uow: IUnitOfWork) => Promise<TResult>
  ): Promise<TResult>;
}
