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

export function createInProcessEventBus(): EventBus {
  const handlers = new Map<string, Set<EventHandler>>();

  function unsubscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): void {
    const existing = handlers.get(eventType);
    if (!existing) {
      return;
    }
    existing.delete(handler as EventHandler);
    if (existing.size === 0) {
      handlers.delete(eventType);
    }
  }

  function subscribe<TEvent extends DomainEvent = DomainEvent>(
    eventType: TEvent["type"],
    handler: EventHandler<TEvent>,
  ): () => void {
    const existing = handlers.get(eventType) ?? new Set<EventHandler>();
    existing.add(handler as EventHandler);
    handlers.set(eventType, existing);
    return () => {
      unsubscribe(eventType, handler);
    };
  }

  async function publish(event: DomainEvent): Promise<void> {
    const registered = handlers.get(event.type);
    if (!registered || registered.size === 0) {
      return;
    }
    for (const handler of [...registered]) {
      await handler(event);
    }
  }

  async function publishAll(events: readonly DomainEvent[]): Promise<void> {
    for (const event of events) {
      await publish(event);
    }
  }

  return {
    subscribe,
    unsubscribe,
    publish,
    publishAll,
  };
}
