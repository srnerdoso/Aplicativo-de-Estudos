import { describe, it, expect } from 'vitest';
import {
  AggregateRoot,
  DomainEvent,
} from '../../domain/shared';
import {
  InMemoryUnitOfWork,
  SnapshotableRepository,
} from '../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../infrastructure/events/InProcessEventBus';

// Mock Aggregate for testing
class CounterAggregate extends AggregateRoot<string> {
  private _value: number;

  constructor(id: string, initialValue: number = 0) {
    super(id);
    this._value = initialValue;
  }

  public get value(): number {
    return this._value;
  }

  public increment(amount: number = 1): void {
    this._value += amount;
    const event: DomainEvent = {
      eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      eventName: 'CounterIncremented',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: { value: this._value, amount },
    };
    this.addDomainEvent(event);
  }
}

// Mock Repository implementing SnapshotableRepository
class MockCounterRepository implements SnapshotableRepository {
  private items = new Map<string, number>();

  public get(id: string): number | undefined {
    return this.items.get(id);
  }

  public save(aggregate: CounterAggregate): void {
    this.items.set(aggregate.id, aggregate.value);
  }

  public createSnapshot(): unknown {
    return new Map(this.items);
  }

  public restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, number>);
  }
}

describe('Guardrail 2: Explicit Transactional UnitOfWork & InProcessEventBus', () => {
  it('TC-UOW-01: Happy Path Commit dispatches events strictly post-commit', async () => {
    const eventBus = new InProcessEventBus();
    const repo = new MockCounterRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [repo]);

    const receivedEvents: DomainEvent[] = [];
    let txIdDuringHandlerExecution: string | null = 'not-called';

    eventBus.subscribe('CounterIncremented', async (evt) => {
      receivedEvents.push(evt);
      // Verify Guardrail 2: transaction must already be finished/closed when event handler runs
      txIdDuringHandlerExecution = uow.getActiveTransactionId();
    });

    const agg = new CounterAggregate('c1', 10);
    repo.save(agg);

    const result = await uow.execute(async (txId) => {
      expect(txId).toBeTruthy();
      expect(uow.getActiveTransactionId()).toBe(txId);

      agg.increment(5);
      repo.save(agg);
      uow.collectEventsFrom(agg);

      return agg.value;
    });

    expect(result).toBe(15);
    expect(repo.get('c1')).toBe(15);
    expect(uow.getActiveTransactionId()).toBeNull();
    expect(receivedEvents.length).toBe(1);
    expect(receivedEvents[0].payload).toEqual({ value: 15, amount: 5 });
    expect(txIdDuringHandlerExecution).toBeNull();
  });

  it('TC-UOW-02: Rollback on exception restores repository state and drops all events', async () => {
    const eventBus = new InProcessEventBus();
    const repo = new MockCounterRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [repo]);

    const receivedEvents: DomainEvent[] = [];
    eventBus.subscribe('CounterIncremented', async (evt) => {
      receivedEvents.push(evt);
    });

    const agg = new CounterAggregate('c1', 100);
    repo.save(agg);

    await expect(
      uow.execute(async () => {
        agg.increment(50);
        repo.save(agg);
        uow.collectEventsFrom(agg);
        throw new Error('Simulated failure during write');
      })
    ).rejects.toThrow('Simulated failure during write');

    // Repo state was rolled back to initial snapshot
    expect(repo.get('c1')).toBe(100);
    expect(uow.getActiveTransactionId()).toBeNull();
    // Guardrail 2: zero events dispatched on rollback
    expect(receivedEvents.length).toBe(0);
  });

  it('TC-UOW-03: Explicit manual rollback restores repository state without events', async () => {
    const eventBus = new InProcessEventBus();
    const repo = new MockCounterRepository();
    const uow = new InMemoryUnitOfWork(eventBus, [repo]);

    const receivedEvents: DomainEvent[] = [];
    eventBus.subscribe('CounterIncremented', async (evt) => {
      receivedEvents.push(evt);
    });

    const agg = new CounterAggregate('c1', 50);
    repo.save(agg);

    await uow.begin();
    agg.increment(25);
    repo.save(agg);
    uow.collectEventsFrom(agg);

    await uow.rollback();

    expect(repo.get('c1')).toBe(50);
    expect(uow.getActiveTransactionId()).toBeNull();
    expect(receivedEvents.length).toBe(0);
  });

  it('TC-UOW-04: Throws when collecting domain events outside an active transaction', () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);
    const agg = new CounterAggregate('c1');
    agg.increment();

    expect(() => uow.collectEventsFrom(agg)).toThrow(/outside an active UnitOfWork/);
  });

  it('TC-UOW-05: Throws when committing without an active transaction', async () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);

    await expect(uow.commit()).rejects.toThrow(/No active transaction to commit/);
  });

  it('TC-UOW-06: Throws when starting a nested or concurrent transaction', async () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);

    await uow.begin();
    await expect(uow.begin()).rejects.toThrow(/already active/);

    await uow.rollback();
  });

  it('TC-UOW-07: Dispatches multiple aggregate events in strict FIFO order', async () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);

    const receivedOrder: number[] = [];
    eventBus.subscribe('CounterIncremented', async (evt) => {
      receivedOrder.push((evt.payload as { value: number }).value);
    });

    const agg1 = new CounterAggregate('a1', 0);
    const agg2 = new CounterAggregate('a2', 10);

    await uow.execute(async () => {
      agg1.increment(1); // value 1
      agg1.increment(1); // value 2
      agg2.increment(5); // value 15
      uow.collectEventsFrom(agg1);
      uow.collectEventsFrom(agg2);
    });

    expect(receivedOrder).toEqual([1, 2, 15]);
  });

  it('TC-UOW-08: Subscription unsubscribe cleans up handler idempotently', async () => {
    const eventBus = new InProcessEventBus();
    let callCount = 0;

    const unsubscribe = eventBus.subscribe('TestEvent', () => {
      callCount++;
    });

    const dummyEvent: DomainEvent = {
      eventId: '1',
      eventName: 'TestEvent',
      aggregateId: 'test',
      occurredAt: new Date().toISOString(),
    };

    await eventBus.publish(dummyEvent);
    expect(callCount).toBe(1);

    unsubscribe();
    await eventBus.publish(dummyEvent);
    expect(callCount).toBe(1); // not incremented
  });

  it('TC-UOW-09: Awaits asynchronous event handlers during commit', async () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);

    let asyncDone = false;
    eventBus.subscribe('CounterIncremented', async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      asyncDone = true;
    });

    const agg = new CounterAggregate('c1');
    agg.increment(1);

    await uow.execute(async () => {
      uow.collectEventsFrom(agg);
    });

    expect(asyncDone).toBe(true);
  });

  it('TC-UOW-10: Supports dynamic repository registration after instantiation', async () => {
    const eventBus = new InProcessEventBus();
    const uow = new InMemoryUnitOfWork(eventBus);
    const dynamicRepo = new MockCounterRepository();

    uow.registerRepository(dynamicRepo);

    const agg = new CounterAggregate('c2', 200);
    dynamicRepo.save(agg);

    await expect(
      uow.execute(async () => {
        agg.increment(50);
        dynamicRepo.save(agg);
        throw new Error('Failure');
      })
    ).rejects.toThrow();

    expect(dynamicRepo.get('c2')).toBe(200);
  });
});
