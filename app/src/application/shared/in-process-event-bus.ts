export interface DomainEvent {
  readonly type: string;
}

export type EventHandler<TEvent extends DomainEvent = DomainEvent> = (
  event: TEvent,
) => void | Promise<void>;

export interface EventBus {
  subscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): () => void;
  unsubscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): void;
  publish(event: DomainEvent): Promise<void>;
  publishAll(events: readonly DomainEvent[]): Promise<void>;
}

export class InProcessEventBus implements EventBus {
  private readonly handlers = new Map<string, Set<EventHandler>>();

  public subscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): () => void {
    const existing = this.handlers.get(eventType) ?? new Set<EventHandler>();
    existing.add(handler as EventHandler);
    this.handlers.set(eventType, existing);
    return () => {
      this.unsubscribe(eventType, handler);
    };
  }

  public unsubscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): void {
    const existing = this.handlers.get(eventType);
    if (!existing) {
      return;
    }
    existing.delete(handler as EventHandler);
    if (existing.size === 0) {
      this.handlers.delete(eventType);
    }
  }

  public async publish(event: DomainEvent): Promise<void> {
    const registered = this.handlers.get(event.type);
    if (!registered || registered.size === 0) {
      return;
    }
    for (const handler of [...registered]) {
      await handler(event);
    }
  }

  public async publishAll(events: readonly DomainEvent[]): Promise<void> {
    for (const event of events) {
      await this.publish(event);
    }
  }
}
