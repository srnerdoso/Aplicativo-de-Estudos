import { IEventBus, DomainEventHandler } from '../../domain/shared/IEventBus';
import { DomainEvent } from '../../domain/shared/DomainEvent';

export class InProcessEventBus implements IEventBus {
  private readonly subscribers: Map<string, Set<DomainEventHandler>> = new Map();

  public subscribe(eventName: string, handler: DomainEventHandler): () => void {
    if (!this.subscribers.has(eventName)) {
      this.subscribers.set(eventName, new Set());
    }
    const handlers = this.subscribers.get(eventName)!;
    handlers.add(handler);

    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.subscribers.delete(eventName);
      }
    };
  }

  public async publish(event: DomainEvent): Promise<void> {
    const handlers = this.subscribers.get(event.eventName);
    if (handlers && handlers.size > 0) {
      for (const handler of Array.from(handlers)) {
        await handler(event);
      }
    }
  }

  public async publishAll(events: ReadonlyArray<DomainEvent>): Promise<void> {
    for (const event of events) {
      await this.publish(event);
    }
  }

  public clearSubscribers(): void {
    this.subscribers.clear();
  }

  public getSubscriberCount(eventName?: string): number {
    if (eventName) {
      return this.subscribers.get(eventName)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.subscribers.values()) {
      total += set.size;
    }
    return total;
  }
}
