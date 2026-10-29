import { DomainEvent } from './DomainEvent';

export type DomainEventHandler<T extends DomainEvent = DomainEvent> = (
  event: T
) => Promise<void> | void;

export interface IEventBus {
  publish(event: DomainEvent): Promise<void>;
  publishAll(events: ReadonlyArray<DomainEvent>): Promise<void>;
  subscribe(eventName: string, handler: DomainEventHandler): () => void;
}
