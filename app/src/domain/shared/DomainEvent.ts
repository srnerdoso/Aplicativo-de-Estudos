export interface DomainEvent {
  readonly eventId: string;
  readonly eventName: string;
  readonly aggregateId: string;
  readonly occurredAt: string; // ISO-8601 UTC
  readonly payload?: Readonly<Record<string, unknown>>;
}

export type IDomainEvent = DomainEvent;
