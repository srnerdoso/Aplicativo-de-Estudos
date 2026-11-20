import { describe, it, expect, vi } from 'vitest';
import { SqliteUnitOfWork } from '../SqliteUnitOfWork';
import { IEventBus } from '../../../domain/shared/IEventBus';
import { AggregateRoot } from '../../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../../domain/shared/DomainEvent';
import { TauriInvokeFn } from '../TauriSqliteConnection';

class TestAggregate extends AggregateRoot<string> {
  constructor(id: string) {
    super(id);
  }

  public recordEvent(event: DomainEvent): void {
    this.addDomainEvent(event);
  }
}

function createEvent(id: string, name = 'TestEvent'): DomainEvent {
  return {
    eventId: id,
    eventName: name,
    aggregateId: 'agg-1',
    occurredAt: '2026-11-20T00:00:00.000Z',
    payload: { id },
  };
}

function createMockEventBus(): IEventBus & {
  publish: ReturnType<typeof vi.fn>;
  publishAll: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
} {
  return {
    publish: vi.fn().mockResolvedValue(undefined),
    publishAll: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockReturnValue(() => {}),
  };
}

describe('SqliteUnitOfWork', () => {
  it('executes db_begin_tx -> work -> db_commit_tx -> eventBus.publishAll in strict order', async () => {
    const callOrder: string[] = [];
    const eventBus = createMockEventBus();
    eventBus.publishAll.mockImplementation(async (events: ReadonlyArray<DomainEvent>) => {
      callOrder.push(`publishAll:${events.map((e) => e.eventId).join(',')}`);
    });

    const invokeFn = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'db_begin_tx') {
        callOrder.push('db_begin_tx');
        return 'tx-101';
      }
      if (cmd === 'db_commit_tx') {
        callOrder.push(`db_commit_tx:${args?.txId}`);
        return undefined;
      }
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    expect(uow.getActiveTransactionId()).toBeNull();

    const aggregate = new TestAggregate('agg-1');
    const ev1 = createEvent('ev-1', 'DisciplineCreated');
    const ev2 = createEvent('ev-2', 'SubjectCreated');
    aggregate.recordEvent(ev1);

    const result = await uow.execute(async (txId, activeUow) => {
      callOrder.push(`work:${txId}`);
      expect(txId).toBe('tx-101');
      expect(activeUow.getActiveTransactionId()).toBe('tx-101');

      activeUow.collectEventsFrom(aggregate);
      activeUow.addDomainEvents([ev2]);

      expect(eventBus.publishAll).not.toHaveBeenCalled();
      return 'done';
    });

    expect(result).toBe('done');
    expect(uow.getActiveTransactionId()).toBeNull();
    expect(callOrder).toEqual([
      'db_begin_tx',
      'work:tx-101',
      'db_commit_tx:tx-101',
      'publishAll:ev-1,ev-2',
    ]);
    expect(eventBus.publishAll).toHaveBeenCalledTimes(1);
    expect(eventBus.publishAll).toHaveBeenCalledWith([ev1, ev2]);
    expect(aggregate.peekDomainEvents()).toHaveLength(0);
  });

  it('rolls back via db_rollback_tx and publishes zero events when work throws', async () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'db_begin_tx') return 'tx-202';
      if (cmd === 'db_rollback_tx') return undefined;
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    const workError = new Error('Domain invariant violated');

    await expect(
      uow.execute(async (_txId, activeUow) => {
        activeUow.addDomainEvents([createEvent('ev-rollback')]);
        throw workError;
      })
    ).rejects.toThrow(workError);

    expect(invokeFn).toHaveBeenCalledWith('db_begin_tx');
    expect(invokeFn).toHaveBeenCalledWith('db_rollback_tx', { txId: 'tx-202' });
    expect(eventBus.publishAll).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
    expect(uow.getActiveTransactionId()).toBeNull();
  });

  it('rethrows original work error and resets state even if db_rollback_tx also rejects', async () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'db_begin_tx') return 'tx-303';
      if (cmd === 'db_rollback_tx') throw 'Transaction expired';
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    const originalError = new Error('Original business failure');

    await expect(
      uow.execute(async (_txId, activeUow) => {
        activeUow.addDomainEvents([createEvent('ev-lost')]);
        throw originalError;
      })
    ).rejects.toBe(originalError);

    expect(uow.getActiveTransactionId()).toBeNull();
    expect(eventBus.publishAll).not.toHaveBeenCalled();
  });

  it('clears state without publishing events and wraps string error when db_commit_tx rejects', async () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'db_begin_tx') return 'tx-404';
      if (cmd === 'db_commit_tx') throw 'SQLITE_BUSY: database is locked';
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    await uow.begin();
    uow.addDomainEvents([createEvent('ev-never-published')]);

    await expect(uow.commit()).rejects.toThrow('SQLITE_BUSY: database is locked');
    expect(uow.getActiveTransactionId()).toBeNull();
    expect(eventBus.publishAll).not.toHaveBeenCalled();
  });

  it('throws immediately on nested/concurrent begin() without calling db_begin_tx a second time', async () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'db_begin_tx') return 'tx-505';
      if (cmd === 'db_rollback_tx') return undefined;
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    const txId = await uow.begin();
    expect(txId).toBe('tx-505');

    await expect(uow.begin()).rejects.toThrow(/already active/i);
    expect(invokeFn).toHaveBeenCalledTimes(1);

    await uow.rollback();
    expect(uow.getActiveTransactionId()).toBeNull();
  });

  it('throws when collectEventsFrom or addDomainEvents is called outside an active transaction', () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn() as unknown as TauriInvokeFn;
    const uow = new SqliteUnitOfWork(eventBus, invokeFn);
    const aggregate = new TestAggregate('agg-outside');

    expect(() => uow.collectEventsFrom(aggregate)).toThrow(/outside an active/i);
    expect(() => uow.addDomainEvents([createEvent('ev-outside')])).toThrow(/outside an active/i);
    expect(invokeFn).not.toHaveBeenCalled();
  });

  it('throws clearly when commit() or rollback() is called with no active transaction without calling IPC', async () => {
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn() as unknown as TauriInvokeFn;
    const uow = new SqliteUnitOfWork(eventBus, invokeFn);

    await expect(uow.commit()).rejects.toThrow(/no active transaction/i);
    await expect(uow.rollback()).rejects.toThrow(/no active transaction/i);
    expect(invokeFn).not.toHaveBeenCalled();
  });

  it('supports sequential transactions cleanly and tracks active transaction id lifecycle', async () => {
    let counter = 0;
    const eventBus = createMockEventBus();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'db_begin_tx') return `tx-seq-${++counter}`;
      if (cmd === 'db_commit_tx') return undefined;
      if (cmd === 'db_rollback_tx') return undefined;
      throw new Error(`Unexpected IPC command: ${cmd}`);
    }) as unknown as TauriInvokeFn;

    const uow = new SqliteUnitOfWork(eventBus, invokeFn);

    expect(uow.getActiveTransactionId()).toBeNull();

    const tx1 = await uow.begin();
    expect(tx1).toBe('tx-seq-1');
    expect(uow.getActiveTransactionId()).toBe('tx-seq-1');
    await uow.commit();
    expect(uow.getActiveTransactionId()).toBeNull();

    const tx2 = await uow.begin();
    expect(tx2).toBe('tx-seq-2');
    expect(uow.getActiveTransactionId()).toBe('tx-seq-2');
    await uow.rollback();
    expect(uow.getActiveTransactionId()).toBeNull();
  });
});
