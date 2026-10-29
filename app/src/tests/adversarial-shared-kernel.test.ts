/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  HybridLogicalClock,
  HlcTimestamp,
  AggregateRoot,
  DomainEvent,
  InvariantViolationException,
} from '../domain/shared';
import {
  InMemoryUnitOfWork,
  SnapshotableRepository,
} from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';

// --- Mocks and Helpers for Adversarial Testing ---

class AdversarialCounterAggregate extends AggregateRoot<string> {
  private _value: number;

  constructor(id: string, initialValue: number = 0) {
    super(id);
    this._value = initialValue;
  }

  public get value(): number {
    return this._value;
  }

  public mutate(amount: number): void {
    this._value += amount;
    this.addDomainEvent({
      eventId: `evt-${this.id}-${Date.now()}-${Math.random()}`,
      eventName: 'CounterMutated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: { value: this._value },
    });
  }
}

class MapBackedRepository implements SnapshotableRepository {
  private store = new Map<string, number>();

  public set(key: string, val: number): void {
    this.store.set(key, val);
  }

  public get(key: string): number | undefined {
    return this.store.get(key);
  }

  public delete(key: string): boolean {
    return this.store.delete(key);
  }

  public getAll(): Record<string, number> {
    const obj: Record<string, number> = {};
    for (const [k, v] of this.store.entries()) {
      obj[k] = v;
    }
    return obj;
  }

  public createSnapshot(): unknown {
    return new Map(this.store);
  }

  public restoreSnapshot(snapshot: unknown): void {
    this.store = new Map(snapshot as Map<string, number>);
  }
}

describe('CHALLENGER 1: Adversarial Verification Suite', () => {
  // =========================================================================
  // SECTION 1: HLC Adversarial Stress Testing
  // =========================================================================
  describe('1. Adversarial HLC Stress Testing', () => {
    it('ADV-HLC-01: Massive backward drift retains maximum wall time and increments counter monotonically', () => {
      const hlc = new HybridLogicalClock('node-adversarial');

      const t1 = hlc.now(10_000_000);
      expect(t1.wallTimeMs).toBe(10_000_000);
      expect(t1.counter).toBe(0);

      // Huge backward drift: physical clock resets to 0 (epoch)
      const t2 = hlc.now(0);
      expect(t2.wallTimeMs).toBe(10_000_000);
      expect(t2.counter).toBe(1);
      expect(t1.compareTo(t2)).toBeLessThan(0);

      // Another backward drift to 500
      const t3 = hlc.now(500);
      expect(t3.wallTimeMs).toBe(10_000_000);
      expect(t3.counter).toBe(2);
      expect(t2.compareTo(t3)).toBeLessThan(0);
    });

    it('ADV-HLC-02: 1,000 randomized backward and forward clock fluctuations preserve strict monotonicity', () => {
      const hlc = new HybridLogicalClock('node-fuzz');
      const timestamps: HlcTimestamp[] = [];

      let simulatedClock = 100_000;
      for (let i = 0; i < 1000; i++) {
        // Fluctuate clock by between -500ms (drift back) and +500ms (drift forward)
        const delta = Math.floor(Math.random() * 1001) - 500;
        simulatedClock += delta;
        if (simulatedClock < 0) simulatedClock = 0;

        const ts = hlc.now(simulatedClock);
        timestamps.push(ts);
      }

      // Assert strict monotonicity across all 1,000 steps
      for (let i = 1; i < timestamps.length; i++) {
        const prev = timestamps[i - 1];
        const curr = timestamps[i];
        expect(
          curr.compareTo(prev),
          `Step ${i}: Timestamp ${curr.toString()} must be strictly greater than ${prev.toString()}`
        ).toBeGreaterThan(0);
      }
    });

    it('ADV-HLC-03: Increments counter up to 0xffff (65535) and strictly rejects overflow at 65536', () => {
      const hlc = new HybridLogicalClock('node-limits');
      const fixedWallTime = 5_000_000;

      // Initial call sets lastWallTimeMs = fixedWallTime, counter = 0
      const t0 = hlc.now(fixedWallTime);
      expect(t0.counter).toBe(0);

      // Increment counter 65535 times at the SAME wall time
      let lastTs: HlcTimestamp = t0;
      for (let i = 1; i <= 0xffff; i++) {
        lastTs = hlc.now(fixedWallTime);
        expect(lastTs.counter).toBe(i);
        expect(lastTs.wallTimeMs).toBe(fixedWallTime);
      }

      // At counter 65535 (0xffff), it succeeded!
      expect(lastTs.counter).toBe(0xffff);

      // Call 65536 at the same wall time MUST throw InvariantViolationException Y-01
      expect(() => hlc.now(fixedWallTime)).toThrow(InvariantViolationException);
      try {
        hlc.now(fixedWallTime);
      } catch (err: unknown) {
        const invErr = err as InvariantViolationException;
        expect(invErr.invariantId).toBe('Y-01');
        expect(invErr.message).toContain('counter overflow');
      }

      // Recovery: advancing physical wall clock past lastWallTimeMs must reset counter and succeed!
      const recoveredTs = hlc.now(fixedWallTime + 1);
      expect(recoveredTs.wallTimeMs).toBe(fixedWallTime + 1);
      expect(recoveredTs.counter).toBe(0);
    });

    it('ADV-HLC-04: Receive with remote counter at 0xffff triggers receive overflow check', () => {
      const hlcLocal = new HybridLogicalClock('local-node');
      hlcLocal.now(1000);

      // Create a remote timestamp with counter = 0xffff at wallTime 2000
      const remoteTs = new HlcTimestamp({
        wallTimeMs: 2000,
        counter: 0xffff,
        deviceId: 'remote-node',
      });

      // Local receives remote with counter = 65535 while physical wall is at 1500 (< 2000)
      // This should push local counter to 65535 + 1 = 65536, exceeding 0xffff
      expect(() => hlcLocal.receive(remoteTs, 1500)).toThrow(InvariantViolationException);
    });

    it('ADV-HLC-05: Multi-node ring causality stress test across 5 asynchronous nodes with severe skew', () => {
      const nodes = [
        new HybridLogicalClock('node-1'),
        new HybridLogicalClock('node-2'),
        new HybridLogicalClock('node-3'),
        new HybridLogicalClock('node-4'),
        new HybridLogicalClock('node-5'),
      ];

      // Arbitrary and skewed initial clocks
      const nodeClocks = [10000, 25000, 5000, 18000, 12000];

      let currentTs = nodes[0].now(nodeClocks[0]);

      for (let cycle = 0; cycle < 50; cycle++) {
        for (let hop = 0; hop < nodes.length; hop++) {
          const nextNodeIdx = (hop + 1) % nodes.length;
          // Fluctuate local clock of receiving node
          nodeClocks[nextNodeIdx] += Math.floor(Math.random() * 20) - 10;
          if (nodeClocks[nextNodeIdx] < 0) nodeClocks[nextNodeIdx] = 0;

          const nextTs = nodes[nextNodeIdx].receive(currentTs, nodeClocks[nextNodeIdx]);

          // Lamport causal invariant: nextTs MUST be strictly greater than currentTs
          expect(
            nextTs.compareTo(currentTs),
            `Cycle ${cycle}, Hop ${hop}->${nextNodeIdx}: Causality violation! nextTs <= currentTs`
          ).toBeGreaterThan(0);

          currentTs = nextTs;
        }
      }
    });

    it('ADV-HLC-06: Adversarial parsing rejects malformed, incomplete, and boundary strings', () => {
      const malformedCases = [
        '',
        '   ',
        'no-dashes',
        'only-one-dash',
        'too-many-dashes-in-header-part-here',
        'nan-0001-dev',
        '1000-zzzz-dev',
        '1000-0001-',
        '1000-0001-   ',
        '-1000-0001-dev',
      ];

      for (const raw of malformedCases) {
        expect(() => HlcTimestamp.parse(raw), `Expected parse to throw for: '${raw}'`).toThrow(
          InvariantViolationException
        );
      }
    });

    it('ADV-HLC-07: Correctly parses deviceId containing multiple hyphens (e.g. UUIDs)', () => {
      const complexDeviceId = 'uuid-1234-abcd-5678-ef90';
      const ts = new HlcTimestamp({
        wallTimeMs: 1729000000000,
        counter: 0x0042,
        deviceId: complexDeviceId,
      });

      const serialized = ts.toString();
      expect(serialized).toBe('01729000000000-0042-uuid-1234-abcd-5678-ef90');

      const parsed = HlcTimestamp.parse(serialized);
      expect(parsed.deviceId).toBe(complexDeviceId);
      expect(parsed.wallTimeMs).toBe(1729000000000);
      expect(parsed.counter).toBe(0x0042);
      expect(parsed.equals(ts)).toBe(true);
    });

    it('ADV-HLC-08: HlcTimestamp props are deeply frozen against tampering', () => {
      const ts = new HlcTimestamp({
        wallTimeMs: 1000,
        counter: 1,
        deviceId: 'dev',
      });

      expect(Object.isFrozen(ts.props)).toBe(true);
      // Attempting to modify properties throws in strict mode
      expect(() => {
        // @ts-expect-error - testing runtime tampering
        ts.props.wallTimeMs = 9999;
      }).toThrow();
    });
  });

  // =========================================================================
  // SECTION 2: UnitOfWork Adversarial Challenges
  // =========================================================================
  describe('2. Adversarial UnitOfWork Challenges', () => {
    it('ADV-UOW-01: Rollback genuinely restores complex multi-entity state (updates, deletes, inserts)', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      // Seed initial state
      repo.set('item-1', 100);
      repo.set('item-2', 200);
      repo.set('item-3', 300);

      await expect(
        uow.execute(async () => {
          // Mutate existing
          repo.set('item-1', 999);
          // Delete existing
          repo.delete('item-2');
          // Add new
          repo.set('item-4', 400);

          // Verify dirty state inside transaction
          expect(repo.get('item-1')).toBe(999);
          expect(repo.get('item-2')).toBeUndefined();
          expect(repo.get('item-4')).toBe(400);

          throw new Error('Adversarial business failure');
        })
      ).rejects.toThrow('Adversarial business failure');

      // Verify complete restoration after rollback
      expect(repo.get('item-1')).toBe(100);
      expect(repo.get('item-2')).toBe(200);
      expect(repo.get('item-3')).toBe(300);
      expect(repo.get('item-4')).toBeUndefined();
      expect(repo.getAll()).toEqual({
        'item-1': 100,
        'item-2': 200,
        'item-3': 300,
      });
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-02: Rollback genuinely restores multiple distinct repositories simultaneously', async () => {
      const eventBus = new InProcessEventBus();
      const repoA = new MapBackedRepository();
      const repoB = new MapBackedRepository();
      const repoC = new MapBackedRepository();

      const uow = new InMemoryUnitOfWork(eventBus, [repoA, repoB, repoC]);

      repoA.set('a1', 10);
      repoB.set('b1', 20);
      repoC.set('c1', 30);

      await expect(
        uow.execute(async () => {
          repoA.set('a1', 999);
          repoA.set('a2', 111);
          repoB.set('b1', 888);
          repoC.delete('c1');

          throw new Error('Multi-repo failure');
        })
      ).rejects.toThrow('Multi-repo failure');

      expect(repoA.getAll()).toEqual({ a1: 10 });
      expect(repoB.getAll()).toEqual({ b1: 20 });
      expect(repoC.getAll()).toEqual({ c1: 30 });
    });

    it('ADV-UOW-03: Dynamic repository registered inside active transaction is rolled back on error', async () => {
      const eventBus = new InProcessEventBus();
      const staticRepo = new MapBackedRepository();
      const dynamicRepo = new MapBackedRepository();

      const uow = new InMemoryUnitOfWork(eventBus, [staticRepo]);

      dynamicRepo.set('dyn-1', 50);

      await expect(
        uow.execute(async () => {
          // Register dynamicRepo during active transaction
          uow.registerRepository(dynamicRepo);
          dynamicRepo.set('dyn-1', 999);
          dynamicRepo.set('dyn-2', 777);

          throw new Error('Abort with dynamic repo');
        })
      ).rejects.toThrow('Abort with dynamic repo');

      // Dynamic repo was snapshotted at registration time and must be restored to initial state
      expect(dynamicRepo.get('dyn-1')).toBe(50);
      expect(dynamicRepo.get('dyn-2')).toBeUndefined();
    });

    it('ADV-UOW-04: Domain events are suppressed 100% of the time across multiple aggregates on exception', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      const dispatchedEvents: DomainEvent[] = [];
      eventBus.subscribe('CounterMutated', async (evt) => {
        dispatchedEvents.push(evt);
      });
      eventBus.subscribe('StandaloneEvent', async (evt) => {
        dispatchedEvents.push(evt);
      });

      const agg1 = new AdversarialCounterAggregate('agg-1', 0);
      const agg2 = new AdversarialCounterAggregate('agg-2', 10);

      await expect(
        uow.execute(async () => {
          // Mutate aggregates
          agg1.mutate(5);
          agg1.mutate(10);
          agg2.mutate(100);

          uow.collectEventsFrom(agg1);
          uow.collectEventsFrom(agg2);

          // Also add standalone domain events
          uow.addDomainEvents([
            {
              eventId: 'standalone-1',
              eventName: 'StandaloneEvent',
              aggregateId: 'global',
              occurredAt: new Date().toISOString(),
            },
          ]);

          throw new Error('Critical explosion before commit');
        })
      ).rejects.toThrow('Critical explosion before commit');

      // CRITICAL GUARDRAIL 2 ASSERTION: Zero events dispatched
      expect(dispatchedEvents.length).toBe(0);
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-05: Asynchronous promise rejection inside execute() suppresses all events and rolls back', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      const dispatchedEvents: DomainEvent[] = [];
      eventBus.subscribe('CounterMutated', (evt) => {
        dispatchedEvents.push(evt);
      });

      repo.set('k1', 1);
      const agg = new AdversarialCounterAggregate('a1', 1);

      await expect(
        uow.execute(async () => {
          agg.mutate(10);
          repo.set('k1', 99);
          uow.collectEventsFrom(agg);

          // Simulated delayed async failure
          await new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Async delayed rejection')), 10);
          });
        })
      ).rejects.toThrow('Async delayed rejection');

      expect(dispatchedEvents.length).toBe(0);
      expect(repo.get('k1')).toBe(1);
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-06: Direct nested begin() is strictly rejected with descriptive error', async () => {
      const eventBus = new InProcessEventBus();
      const uow = new InMemoryUnitOfWork(eventBus);

      const txId = await uow.begin();
      expect(txId).toBeTruthy();

      // Second begin must throw
      await expect(uow.begin()).rejects.toThrow(
        /Transaction '.*' is already active\. Nested or concurrent transactions are not supported\./
      );

      // Verify active transaction remains healthy and can be rolled back
      expect(uow.getActiveTransactionId()).toBe(txId);
      await uow.rollback();
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-07: Nested execute() calls inside execute() are strictly rejected', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      repo.set('base', 10);

      await expect(
        uow.execute(async () => {
          repo.set('base', 20);

          // Attempt nested execute
          return await uow.execute(async () => {
            repo.set('base', 30);
            return 'nested-ok';
          });
        })
      ).rejects.toThrow(/Nested or concurrent transactions are not supported/);

      // The outer transaction rolled back
      expect(repo.get('base')).toBe(10);
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-08: Concurrent executions on the same UoW instance are strictly rejected', async () => {
      const eventBus = new InProcessEventBus();
      const uow = new InMemoryUnitOfWork(eventBus);

      let slowWorkStarted = false;

      // Start a slow transaction
      const slowPromise = uow.execute(async () => {
        slowWorkStarted = true;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return 'slow-done';
      });

      // Wait until slow transaction begins
      while (!slowWorkStarted) {
        await new Promise((r) => setTimeout(r, 2));
      }

      // Concurrently attempt a fast transaction on the same UoW
      const fastPromise = uow.execute(async () => {
        return 'fast-done';
      });

      // The fast transaction MUST be rejected due to active transaction
      await expect(fastPromise).rejects.toThrow(/Nested or concurrent transactions are not supported/);

      // The slow transaction should still complete cleanly
      const result = await slowPromise;
      expect(result).toBe('slow-done');
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-09: Post-rollback recovery permits clean execution of subsequent transactions', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      repo.set('x', 1);

      // Failed transaction
      await expect(
        uow.execute(async () => {
          repo.set('x', 99);
          throw new Error('First failure');
        })
      ).rejects.toThrow();

      expect(repo.get('x')).toBe(1);

      // Subsequent transaction succeeds
      const result = await uow.execute(async () => {
        repo.set('x', 42);
        return repo.get('x');
      });

      expect(result).toBe(42);
      expect(repo.get('x')).toBe(42);
      expect(uow.getActiveTransactionId()).toBeNull();
    });

    it('ADV-UOW-10: Evaluates event subscriber exception after successful transaction commit', async () => {
      const eventBus = new InProcessEventBus();
      const repo = new MapBackedRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [repo]);

      eventBus.subscribe('CounterMutated', () => {
        throw new Error('Subscriber exploded post-commit');
      });

      const agg = new AdversarialCounterAggregate('a1', 0);
      repo.set('k1', 10);

      // Since commit() clears activeTxId BEFORE publishAll, an exception in publishAll
      // causes execute()'s catch block to call rollback(), which throws 'No active transaction to rollback'.
      // The state in repo remains committed because the persistence commit succeeded.
      await expect(
        uow.execute(async () => {
          agg.mutate(5);
          repo.set('k1', 99);
          uow.collectEventsFrom(agg);
          return 'ok';
        })
      ).rejects.toThrow();

      // Persistence state was committed
      expect(repo.get('k1')).toBe(99);
      expect(uow.getActiveTransactionId()).toBeNull();
    });
  });

  // =========================================================================
  // SECTION 3: Guardrail 1 Adversarial Domain Purity AST Scanner
  // =========================================================================
  describe('3. Adversarial Guardrail 1 Domain Purity AST & Source Scanner', () => {
    function getAllDomainFiles(dir: string): string[] {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      let files: string[] = [];

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__') {
            files = files.concat(getAllDomainFiles(fullPath));
          }
        } else if (
          entry.isFile() &&
          entry.name.endsWith('.ts') &&
          !entry.name.endsWith('.test.ts') &&
          !entry.name.endsWith('.spec.ts')
        ) {
          files.push(fullPath);
        }
      }
      return files;
    }

    const domainDir = path.resolve(process.cwd(), 'src/domain');

    it('ADV-PURITY-01: Scans all domain source files against extensive forbidden library blacklist', () => {
      const files = getAllDomainFiles(domainDir);
      expect(files.length).toBeGreaterThan(0);

      const forbiddenModulePatterns = [
        /@tauri-apps/,
        /\btauri\b/,
        /\breact\b/,
        /\breact-dom\b/,
        /\bzustand\b/,
        /\bzod\b/,
        /\bsqlite\b/,
        /\brusqlite\b/,
        /\bbetter-sqlite3\b/,
        /\bsql\.js\b/,
        /@google/,
        /\bnode:/,
        /['"](fs|path|crypto|os|process|child_process|net|http|https|worker_threads|cluster)['"]/,
      ];

      const violations: { file: string; line: number; text: string }[] = [];

      for (const filePath of files) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, idx) => {
          // Check import/require statements
          if (/(import|export|require)/.test(line)) {
            for (const pattern of forbiddenModulePatterns) {
              if (pattern.test(line)) {
                violations.push({
                  file: path.relative(domainDir, filePath),
                  line: idx + 1,
                  text: line.trim(),
                });
              }
            }
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('ADV-PURITY-02: Verifies zero sneaky indirect dynamic imports or evals in domain layer', () => {
      const files = getAllDomainFiles(domainDir);
      const suspiciousPatterns = [
        /\bimport\s*\(/,
        /\brequire\s*\(/,
        /\beval\s*\(/,
        /\bFunction\s*\(/,
        /\bglobalThis\b/,
        /\bwindow\b/,
        /\bdocument\b/,
        /\bfetch\s*\(/,
        /\bprocess\.env\b/,
      ];

      const violations: { file: string; line: number; match: string; text: string }[] = [];

      for (const filePath of files) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, idx) => {
          for (const pattern of suspiciousPatterns) {
            if (pattern.test(line)) {
              violations.push({
                file: path.relative(domainDir, filePath),
                line: idx + 1,
                match: pattern.toString(),
                text: line.trim(),
              });
            }
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('ADV-PURITY-03: Verifies no relative imports escape domain layer into application or infrastructure', () => {
      const files = getAllDomainFiles(domainDir);
      const layerEscapePattern = /(?:from\s+|import\s*\()['"](\.\.[/\\](?:\.\.[/\\])*(?:application|infrastructure|presentation|tests|mocks)[^'"]*)['"]/;

      const violations: { file: string; line: number; target: string }[] = [];

      for (const filePath of files) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, idx) => {
          const match = layerEscapePattern.exec(line);
          if (match) {
            violations.push({
              file: path.relative(domainDir, filePath),
              line: idx + 1,
              target: match[1],
            });
          }
        });
      }

      expect(violations).toEqual([]);
    });
  });
});
