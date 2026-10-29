import { Entity } from './Entity';
import { DomainEvent } from './DomainEvent';

export abstract class AggregateRoot<TId = string> extends Entity<TId> {
  private readonly domainEvents: DomainEvent[] = [];

  protected addDomainEvent(event: DomainEvent): void {
    this.domainEvents.push(Object.freeze({ ...event }));
  }

  public pullDomainEvents(): DomainEvent[] {
    const pulled = [...this.domainEvents];
    this.domainEvents.length = 0;
    return pulled;
  }

  public peekDomainEvents(): ReadonlyArray<DomainEvent> {
    return [...this.domainEvents];
  }

  public clearDomainEvents(): void {
    this.domainEvents.length = 0;
  }
}
