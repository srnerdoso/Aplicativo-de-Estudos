# Plan 01: Shared Kernel, Domain Primitives, HLC & Test Harness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o Shared Kernel puro da camada de Domínio (`app/src/domain/shared/`), o Relógio Lógico Híbrido (`HybridLogicalClock`), as portas e coordenadores transacionais (`IUnitOfWork`, `InMemoryUnitOfWork`, `InProcessEventBus`) e o teste automatizado de pureza arquitetural (Guardrail 1).

**Architecture:** Implementa os blocos fundamentais da Arquitetura Hexagonal e DDD Tático em TypeScript estrito (Zero Frameworks em `domain/`). Provê o `InMemoryUnitOfWork` com suporte a snapshots de estado para *rollback* determinístico e despacho de eventos de domínio estritamente pós-*commit* (Guardrail 2).

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, Node `fs`/`path` (exclusivamente no teste de auditoria estática de arquitetura).

**Global Constraints:**
- **Guardrail 1 (Pureza Absoluta):** Nenhum arquivo dentro de `app/src/domain/` pode importar `@tauri-apps/*`, `react`, `zustand`, `zod`, bibliotecas de UI, clientes HTTP ou módulos nativos.
- **Guardrail 2 (Controle Transacional):** O `InProcessEventBus` só pode receber eventos após o sucesso de `uow.commit()`. Se `uow.rollback()` ocorrer, a fila de eventos da transação deve ser descartada.

---

## File Structure

- **Create:** `app/src/domain/shared/DomainException.ts` — Hierarquia de erros semânticos de domínio (`DomainException`, `InvariantViolationException`).
- **Create:** `app/src/domain/shared/DomainEvent.ts` — Contrato base imutável para todos os eventos de domínio.
- **Create:** `app/src/domain/shared/ValueObject.ts` — Classe base abstrata com igualdade estrutural profunda e congelamento (`Object.freeze`).
- **Create:** `app/src/domain/shared/AggregateRoot.ts` — Classe base para Agregados Raiz com fila interna de eventos de domínio (`addDomainEvent`, `pullDomainEvents`).
- **Create:** `app/src/domain/shared/HybridLogicalClock.ts` — Implementação determinística de Relógio Lógico Híbrido (`HLC`: `<wallTimeMs>-<logicalCounter>-<deviceId>`) para ordenação causal (`BC-07`).
- **Create:** `app/src/domain/shared/SyncMetadata.ts` — Value Object de rastreamento causal (`syncRevision`, `syncBaseRevision`, `syncContentHash`, `updatedAt`).
- **Create:** `app/src/domain/shared/LifecycleState.ts` — Value Objects `LifecycleStatus` (`active` | `trashed`), `TrashBatchId` e `DifficultyLevel` (`easy` | `medium` | `hard`).
- **Create:** `app/src/domain/shared/KnowledgeNodeRef.ts` — Value Object de referência polimórfica à árvore temática (`discipline` | `subject` | `subtopic`).
- **Create:** `app/src/domain/shared/IEventBus.ts` — Porta de publicação e assinatura de eventos de domínio.
- **Create:** `app/src/domain/shared/IUnitOfWork.ts` — Porta de fronteira transacional (`begin`, `commit`, `rollback`, `execute`).
- **Create:** `app/src/domain/shared/index.ts` — Barrel export do Shared Kernel.
- **Create:** `app/src/application/common/InProcessEventBus.ts` — Barramento de eventos em memória com execução ordenada de handlers assíncronos.
- **Create:** `app/src/application/common/InMemoryUnitOfWork.ts` — Coordenador transacional em memória com snapshot/restauração de repositórios no `rollback()` e publicação pós-`commit()`.
- **Create:** `app/src/domain/__tests__/arch-purity.test.ts` — Teste automatizado do Guardrail 1 e testes unitários das primitivas de domínio.
- **Create:** `app/src/domain/__tests__/hlc-and-shared-vos.test.ts` — Testes unitários do HLC, `SyncMetadata`, `LifecycleState` e `KnowledgeNodeRef`.
- **Create:** `app/src/application/common/__tests__/uow-and-eventbus.test.ts` — Testes unitários do `InMemoryUnitOfWork` e `InProcessEventBus` (Guardrail 2).

---

### Task 1: Domain Primitives (`DomainException`, `DomainEvent`, `ValueObject`, `AggregateRoot`) & Guardrail 1 Purity Test

**Files:**
- Create: `app/src/domain/shared/DomainException.ts`
- Create: `app/src/domain/shared/DomainEvent.ts`
- Create: `app/src/domain/shared/ValueObject.ts`
- Create: `app/src/domain/shared/AggregateRoot.ts`
- Test: `app/src/domain/__tests__/arch-purity.test.ts`

**Interfaces:**
- Consumes: Nenhuma dependência externa.
- Produces:
  - `DomainException(code: string, message: string, invariantId?: string)`
  - `InvariantViolationException(invariantId: string, message: string)`
  - `DomainEvent` (`readonly eventId: string`, `readonly eventName: string`, `readonly occurredAt: string`, `readonly aggregateId: string`)
  - `ValueObject<TProps>` (`equals(other?: ValueObject<TProps>): boolean`)
  - `AggregateRoot<TId>` (`id: TId`, `pullDomainEvents(): DomainEvent[]`)

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/__tests__/arch-purity.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AggregateRoot } from '../shared/AggregateRoot';
import { DomainEvent } from '../shared/DomainEvent';
import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

class DummyVo extends ValueObject<{ label: string; count: number }> {
  constructor(label: string, count: number) {
    super({ label, count });
  }
}

class DummyAggregate extends AggregateRoot<string> {
  private name: string;

  constructor(id: string, name: string) {
    super(id);
    if (!name.trim()) {
      throw new InvariantViolationException('K-01', 'Name cannot be empty');
    }
    this.name = name;
    this.addDomainEvent({
      eventId: 'evt-1',
      eventName: 'DummyCreated',
      aggregateId: id,
      occurredAt: '2026-10-29T12:00:00.000Z',
    });
  }

  getName(): string {
    return this.name;
  }
}

function collectTypeScriptFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') {
        files.push(...collectTypeScriptFiles(fullPath));
      }
    } else if (entry.isFile() && fullPath.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Guardrail 1: Domain Purity & Base Primitives', () => {
  it('enforces structural equality and immutability on ValueObject', () => {
    const a = new DummyVo('Cardiologia', 10);
    const b = new DummyVo('Cardiologia', 10);
    const c = new DummyVo('Neurologia', 10);

    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
    expect(Object.isFrozen(a.props)).toBe(true);
  });

  it('accumulates and drains domain events on AggregateRoot', () => {
    const agg = new DummyAggregate('agg-1', 'Direito Constitucional');
    const events: DomainEvent[] = agg.pullDomainEvents();

    expect(events).toHaveLength(1);
    expect(events[0].eventName).toBe('DummyCreated');
    expect(agg.pullDomainEvents()).toHaveLength(0);
  });

  it('throws InvariantViolationException with formal invariant ID', () => {
    expect(() => new DummyAggregate('agg-2', '   ')).toThrowError(
      InvariantViolationException,
    );
  });

  it('prohibits external framework or I/O imports inside app/src/domain/', () => {
    const domainRoot = path.resolve(__dirname, '..');
    const files = collectTypeScriptFiles(domainRoot);
    const forbiddenPatterns = [
      /@tauri-apps\//,
      /from\s+['"]react['"]/,
      /from\s+['"]react-dom['"]/,
      /from\s+['"]zustand['"]/,
      /from\s+['"]zod['"]/,
      /from\s+['"]node:/,
      /fetch\(/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const pattern of forbiddenPatterns) {
        expect(
          pattern.test(content),
          `Forbidden import matching ${pattern} found in ${file}`,
        ).toBe(false);
      }
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/__tests__/arch-purity.test.ts`  
Expected: FAIL com `Cannot find module '../shared/AggregateRoot'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/shared/DomainException.ts`:

```typescript
export class DomainException extends Error {
  public readonly code: string;
  public readonly invariantId?: string;

  constructor(code: string, message: string, invariantId?: string) {
    super(message);
    this.name = 'DomainException';
    this.code = code;
    this.invariantId = invariantId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvariantViolationException extends DomainException {
  constructor(invariantId: string, message: string) {
    super(`INVARIANT_${invariantId}_VIOLATION`, `[${invariantId}] ${message}`, invariantId);
    this.name = 'InvariantViolationException';
  }
}
```

Criar `app/src/domain/shared/DomainEvent.ts`:

```typescript
export interface DomainEvent {
  readonly eventId: string;
  readonly eventName: string;
  readonly aggregateId: string;
  readonly occurredAt: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}
```

Criar `app/src/domain/shared/ValueObject.ts`:

```typescript
export abstract class ValueObject<TProps extends Record<string, unknown>> {
  public readonly props: Readonly<TProps>;

  protected constructor(props: TProps) {
    this.props = Object.freeze({ ...props });
  }

  public equals(other?: ValueObject<TProps> | null): boolean {
    if (other === null || other === undefined) {
      return false;
    }
    if (this.constructor !== other.constructor) {
      return false;
    }
    return JSON.stringify(this.props) === JSON.stringify(other.props);
  }
}
```

Criar `app/src/domain/shared/AggregateRoot.ts`:

```typescript
import { DomainEvent } from './DomainEvent';

export abstract class AggregateRoot<TId = string> {
  public readonly id: TId;
  private readonly domainEvents: DomainEvent[] = [];

  protected constructor(id: TId) {
    this.id = id;
  }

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
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (4 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/shared/DomainException.ts app/src/domain/shared/DomainEvent.ts app/src/domain/shared/ValueObject.ts app/src/domain/shared/AggregateRoot.ts app/src/domain/__tests__/arch-purity.test.ts
git commit -m "feat(domain): add core DDD primitives and Guardrail 1 purity test"
```

---

### Task 2: Hybrid Logical Clock (`HLC`) & Shared Value Objects (`SyncMetadata`, `LifecycleState`, `KnowledgeNodeRef`, `DifficultyLevel`)

**Files:**
- Create: `app/src/domain/shared/HybridLogicalClock.ts`
- Create: `app/src/domain/shared/SyncMetadata.ts`
- Create: `app/src/domain/shared/LifecycleState.ts`
- Create: `app/src/domain/shared/KnowledgeNodeRef.ts`
- Create: `app/src/domain/shared/DifficultyLevel.ts`
- Test: `app/src/domain/__tests__/hlc-and-shared-vos.test.ts`

**Interfaces:**
- Consumes: `ValueObject`, `InvariantViolationException` de `app/src/domain/shared/`.
- Produces:
  - `HlcTimestamp` (`toString()`, `compareTo(other)`, `parse(raw)`)
  - `HybridLogicalClock` (`now(physicalWallMs)`, `receive(remote, physicalWallMs)`)
  - `SyncMetadata` (`advance(nextRevision, nextContentHash, updatedAt)`)
  - `LifecycleState` (`active()`, `trashed(deletedAt, batchId)`, `restore()`)
  - `KnowledgeNodeRef` (`kind: 'discipline' | 'subject' | 'subtopic'`, `id: string`)
  - `DifficultyLevel` (`'easy' | 'medium' | 'hard'`, `weight: 1.0 | 1.5 | 2.0`)

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/__tests__/hlc-and-shared-vos.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { HybridLogicalClock, HlcTimestamp } from '../shared/HybridLogicalClock';
import { SyncMetadata } from '../shared/SyncMetadata';
import { LifecycleState } from '../shared/LifecycleState';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { DifficultyLevelVo } from '../shared/DifficultyLevel';

describe('Shared Kernel: HLC, SyncMetadata, LifecycleState & KnowledgeNodeRef', () => {
  it('generates monotonically increasing HLC revisions even when wall clock stays flat or drifts backward (Y-01)', () => {
    const clock = new HybridLogicalClock('dev-alpha');
    const t1 = clock.now(1700000000000);
    const t2 = clock.now(1700000000000); // same millisecond
    const t3 = clock.now(1699999999000); // backward wall clock drift

    expect(t1.compareTo(t2)).toBeLessThan(0);
    expect(t2.compareTo(t3)).toBeLessThan(0);
    expect(HlcTimestamp.parse(t3.toString()).equals(t3)).toBe(true);
  });

  it('merges remote HLC timestamp advancing logical counter causally', () => {
    const localClock = new HybridLogicalClock('dev-alpha');
    const remoteTs = new HlcTimestamp(1700000005000, 4, 'dev-beta');
    const merged = localClock.receive(remoteTs, 1700000001000);

    expect(merged.compareTo(remoteTs)).toBeGreaterThan(0);
    expect(merged.wallTimeMs).toBe(1700000005000);
    expect(merged.counter).toBe(5);
  });

  it('tracks baseRevision and revision progression in SyncMetadata', () => {
    const initial = SyncMetadata.createInitial(
      '01700000000000-0000-dev1',
      'hash-v1',
      '2026-10-29T10:00:00.000Z',
    );
    expect(initial.syncBaseRevision).toBeNull();

    const updated = initial.advance(
      '01700000001000-0000-dev1',
      'hash-v2',
      '2026-10-29T10:01:00.000Z',
    );
    expect(updated.syncBaseRevision).toBe('01700000000000-0000-dev1');
    expect(updated.syncRevision).toBe('01700000001000-0000-dev1');
    expect(updated.syncContentHash).toBe('hash-v2');
  });

  it('enforces L-01 lifecycle state invariants on Trash and Restore', () => {
    const active = LifecycleState.active();
    expect(active.isActive()).toBe(true);

    const trashed = active.moveToTrash('2026-10-29T12:00:00.000Z', 'batch-123');
    expect(trashed.isTrashed()).toBe(true);
    expect(trashed.trashBatchId).toBe('batch-123');

    const restored = trashed.restore();
    expect(restored.isActive()).toBe(true);
    expect(restored.deletedAt).toBeNull();
    expect(restored.trashBatchId).toBeNull();
  });

  it('validates KnowledgeNodeRef and DifficultyLevel weights', () => {
    const ref = KnowledgeNodeRef.create('subject', 'subj-01');
    expect(ref.kind).toBe('subject');
    expect(ref.id).toBe('subj-01');

    expect(DifficultyLevelVo.from('easy').weight).toBe(1.0);
    expect(DifficultyLevelVo.from('medium').weight).toBe(1.5);
    expect(DifficultyLevelVo.from('hard').weight).toBe(2.0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/__tests__/hlc-and-shared-vos.test.ts`  
Expected: FAIL com `Cannot find module '../shared/HybridLogicalClock'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/shared/HybridLogicalClock.ts`:

```typescript
import { InvariantViolationException } from './DomainException';
import { ValueObject } from './ValueObject';

export interface HlcProps extends Record<string, unknown> {
  wallTimeMs: number;
  counter: number;
  deviceId: string;
}

export class HlcTimestamp extends ValueObject<HlcProps> {
  constructor(wallTimeMs: number, counter: number, deviceId: string) {
    if (!Number.isInteger(wallTimeMs) || wallTimeMs < 0) {
      throw new InvariantViolationException('Y-01', 'HLC wallTimeMs must be a non-negative integer');
    }
    if (!Number.isInteger(counter) || counter < 0 || counter > 0xffff) {
      throw new InvariantViolationException('Y-01', 'HLC counter must be between 0 and 65535');
    }
    if (!deviceId || !deviceId.trim()) {
      throw new InvariantViolationException('Y-01', 'HLC deviceId must not be empty');
    }
    super({ wallTimeMs, counter, deviceId: deviceId.trim() });
  }

  get wallTimeMs(): number {
    return this.props.wallTimeMs;
  }

  get counter(): number {
    return this.props.counter;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  public toString(): string {
    const timePart = this.wallTimeMs.toString().padStart(14, '0');
    const counterPart = this.counter.toString(16).padStart(4, '0');
    return `${timePart}-${counterPart}-${this.deviceId}`;
  }

  public compareTo(other: HlcTimestamp): number {
    if (this.wallTimeMs !== other.wallTimeMs) {
      return this.wallTimeMs - other.wallTimeMs;
    }
    if (this.counter !== other.counter) {
      return this.counter - other.counter;
    }
    return this.deviceId.localeCompare(other.deviceId);
  }

  public static parse(raw: string): HlcTimestamp {
    const firstDash = raw.indexOf('-');
    const secondDash = raw.indexOf('-', firstDash + 1);
    if (firstDash <= 0 || secondDash <= firstDash + 1) {
      throw new InvariantViolationException('Y-01', `Invalid HLC string format: ${raw}`);
    }
    const wallTimeMs = Number.parseInt(raw.slice(0, firstDash), 10);
    const counter = Number.parseInt(raw.slice(firstDash + 1, secondDash), 16);
    const deviceId = raw.slice(secondDash + 1);
    return new HlcTimestamp(wallTimeMs, counter, deviceId);
  }
}

export class HybridLogicalClock {
  private lastWallTimeMs = 0;
  private lastCounter = 0;
  private readonly deviceId: string;

  constructor(deviceId: string) {
    if (!deviceId || !deviceId.trim()) {
      throw new InvariantViolationException('Y-01', 'Device ID is required for HybridLogicalClock');
    }
    this.deviceId = deviceId.trim();
  }

  public now(physicalWallMs: number = Date.now()): HlcTimestamp {
    if (physicalWallMs > this.lastWallTimeMs) {
      this.lastWallTimeMs = physicalWallMs;
      this.lastCounter = 0;
    } else {
      this.lastCounter += 1;
    }
    return new HlcTimestamp(this.lastWallTimeMs, this.lastCounter, this.deviceId);
  }

  public receive(remote: HlcTimestamp, physicalWallMs: number = Date.now()): HlcTimestamp {
    const maxWall = Math.max(physicalWallMs, this.lastWallTimeMs, remote.wallTimeMs);
    if (maxWall === this.lastWallTimeMs && maxWall === remote.wallTimeMs) {
      this.lastCounter = Math.max(this.lastCounter, remote.counter) + 1;
    } else if (maxWall === this.lastWallTimeMs) {
      this.lastCounter += 1;
    } else if (maxWall === remote.wallTimeMs) {
      this.lastCounter = remote.counter + 1;
    } else {
      this.lastCounter = 0;
    }
    this.lastWallTimeMs = maxWall;
    return new HlcTimestamp(this.lastWallTimeMs, this.lastCounter, this.deviceId);
  }
}
```

Criar `app/src/domain/shared/SyncMetadata.ts`:

```typescript
import { InvariantViolationException } from './DomainException';
import { ValueObject } from './ValueObject';

export interface SyncMetadataProps extends Record<string, unknown> {
  syncRevision: string;
  syncBaseRevision: string | null;
  syncContentHash: string;
  updatedAt: string;
}

export class SyncMetadata extends ValueObject<SyncMetadataProps> {
  private constructor(props: SyncMetadataProps) {
    if (!props.syncRevision.trim()) {
      throw new InvariantViolationException('Y-01', 'syncRevision cannot be empty');
    }
    if (!props.syncContentHash.trim()) {
      throw new InvariantViolationException('Y-02', 'syncContentHash cannot be empty');
    }
    super(props);
  }

  public static createInitial(
    syncRevision: string,
    syncContentHash: string,
    updatedAt: string,
  ): SyncMetadata {
    return new SyncMetadata({
      syncRevision,
      syncBaseRevision: null,
      syncContentHash,
      updatedAt,
    });
  }

  public static restore(props: SyncMetadataProps): SyncMetadata {
    return new SyncMetadata(props);
  }

  public advance(
    nextRevision: string,
    nextContentHash: string,
    updatedAt: string,
  ): SyncMetadata {
    if (nextRevision <= this.props.syncRevision) {
      throw new InvariantViolationException(
        'Y-01',
        `Next revision (${nextRevision}) must be strictly greater than current (${this.props.syncRevision})`,
      );
    }
    return new SyncMetadata({
      syncRevision: nextRevision,
      syncBaseRevision: this.props.syncRevision,
      syncContentHash: nextContentHash,
      updatedAt,
    });
  }

  get syncRevision(): string {
    return this.props.syncRevision;
  }

  get syncBaseRevision(): string | null {
    return this.props.syncBaseRevision;
  }

  get syncContentHash(): string {
    return this.props.syncContentHash;
  }

  get updatedAt(): string {
    return this.props.updatedAt;
  }
}
```

Criar `app/src/domain/shared/LifecycleState.ts`:

```typescript
import { InvariantViolationException } from './DomainException';
import { ValueObject } from './ValueObject';

export type LifecycleStatus = 'active' | 'trashed';

export interface LifecycleStateProps extends Record<string, unknown> {
  status: LifecycleStatus;
  deletedAt: string | null;
  trashBatchId: string | null;
}

export class LifecycleState extends ValueObject<LifecycleStateProps> {
  private constructor(props: LifecycleStateProps) {
    if (props.status === 'active' && (props.deletedAt !== null || props.trashBatchId !== null)) {
      throw new InvariantViolationException(
        'L-01',
        'Active lifecycle state must have null deletedAt and trashBatchId',
      );
    }
    if (props.status === 'trashed' && (!props.deletedAt || !props.trashBatchId)) {
      throw new InvariantViolationException(
        'L-01',
        'Trashed lifecycle state requires both deletedAt and trashBatchId',
      );
    }
    super(props);
  }

  public static active(): LifecycleState {
    return new LifecycleState({
      status: 'active',
      deletedAt: null,
      trashBatchId: null,
    });
  }

  public static restoreFromPersistence(props: LifecycleStateProps): LifecycleState {
    return new LifecycleState(props);
  }

  public moveToTrash(deletedAt: string, trashBatchId: string): LifecycleState {
    if (this.props.status === 'trashed') {
      throw new InvariantViolationException('L-01', 'Entity is already in trash');
    }
    return new LifecycleState({
      status: 'trashed',
      deletedAt,
      trashBatchId,
    });
  }

  public restore(): LifecycleState {
    if (this.props.status !== 'trashed') {
      throw new InvariantViolationException('L-02', 'Only trashed entities can be restored');
    }
    return LifecycleState.active();
  }

  public isActive(): boolean {
    return this.props.status === 'active';
  }

  public isTrashed(): boolean {
    return this.props.status === 'trashed';
  }

  get status(): LifecycleStatus {
    return this.props.status;
  }

  get deletedAt(): string | null {
    return this.props.deletedAt;
  }

  get trashBatchId(): string | null {
    return this.props.trashBatchId;
  }
}
```

Criar `app/src/domain/shared/KnowledgeNodeRef.ts`:

```typescript
import { InvariantViolationException } from './DomainException';
import { ValueObject } from './ValueObject';

export type KnowledgeNodeKind = 'discipline' | 'subject' | 'subtopic';

export interface KnowledgeNodeRefProps extends Record<string, unknown> {
  kind: KnowledgeNodeKind;
  id: string;
}

export class KnowledgeNodeRef extends ValueObject<KnowledgeNodeRefProps> {
  private constructor(props: KnowledgeNodeRefProps) {
    if (!props.id || !props.id.trim()) {
      throw new InvariantViolationException('K-01', 'KnowledgeNodeRef id cannot be empty');
    }
    super({ kind: props.kind, id: props.id.trim() });
  }

  public static create(kind: KnowledgeNodeKind, id: string): KnowledgeNodeRef {
    return new KnowledgeNodeRef({ kind, id });
  }

  get kind(): KnowledgeNodeKind {
    return this.props.kind;
  }

  get id(): string {
    return this.props.id;
  }

  public toKey(): string {
    return `${this.props.kind}:${this.props.id}`;
  }
}
```

Criar `app/src/domain/shared/DifficultyLevel.ts`:

```typescript
import { InvariantViolationException } from './DomainException';
import { ValueObject } from './ValueObject';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

const DIFFICULTY_WEIGHTS: Record<DifficultyLevel, number> = {
  easy: 1.0,
  medium: 1.5,
  hard: 2.0,
};

export class DifficultyLevelVo extends ValueObject<{ level: DifficultyLevel; weight: number }> {
  private constructor(level: DifficultyLevel) {
    if (!(level in DIFFICULTY_WEIGHTS)) {
      throw new InvariantViolationException('Q-05', `Invalid difficulty level: ${String(level)}`);
    }
    super({ level, weight: DIFFICULTY_WEIGHTS[level] });
  }

  public static from(level: DifficultyLevel): DifficultyLevelVo {
    return new DifficultyLevelVo(level);
  }

  get level(): DifficultyLevel {
    return this.props.level;
  }

  get weight(): number {
    return this.props.weight;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/__tests__/hlc-and-shared-vos.test.ts`  
Expected: PASS (5 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/shared/HybridLogicalClock.ts app/src/domain/shared/SyncMetadata.ts app/src/domain/shared/LifecycleState.ts app/src/domain/shared/KnowledgeNodeRef.ts app/src/domain/shared/DifficultyLevel.ts app/src/domain/__tests__/hlc-and-shared-vos.test.ts
git commit -m "feat(domain): implement HLC, SyncMetadata, LifecycleState, KnowledgeNodeRef and DifficultyLevel"
```

---

### Task 3: `IUnitOfWork`, `IEventBus`, `InProcessEventBus` & `InMemoryUnitOfWork` (Guardrail 2)

**Files:**
- Create: `app/src/domain/shared/IEventBus.ts`
- Create: `app/src/domain/shared/IUnitOfWork.ts`
- Create: `app/src/domain/shared/index.ts`
- Create: `app/src/application/common/InProcessEventBus.ts`
- Create: `app/src/application/common/InMemoryUnitOfWork.ts`
- Test: `app/src/application/common/__tests__/uow-and-eventbus.test.ts`

**Interfaces:**
- Consumes: `DomainEvent`, `AggregateRoot` de `app/src/domain/shared/`.
- Produces:
  - `IEventBus` (`publish(event)`, `publishAll(events)`, `subscribe(eventName, handler)`)
  - `IUnitOfWork` (`begin()`, `commit()`, `rollback()`, `collectEventsFrom(aggregate)`, `execute(work)`)
  - `SnapshotableRepository` (`createSnapshot(): unknown`, `restoreSnapshot(snapshot: unknown): void`)
  - `InMemoryUnitOfWork` & `InProcessEventBus`

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/common/__tests__/uow-and-eventbus.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { AggregateRoot } from '../../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../../domain/shared/DomainEvent';
import { InProcessEventBus } from '../InProcessEventBus';
import { InMemoryUnitOfWork, SnapshotableRepository } from '../InMemoryUnitOfWork';

class CounterAggregate extends AggregateRoot<string> {
  constructor(id: string, public count: number) {
    super(id);
  }

  increment(): void {
    this.count += 1;
    this.addDomainEvent({
      eventId: `evt-${this.count}`,
      eventName: 'CounterIncremented',
      aggregateId: this.id,
      occurredAt: '2026-10-29T12:00:00.000Z',
      payload: { count: this.count },
    });
  }
}

class FakeRepo implements SnapshotableRepository {
  public items = new Map<string, number>();

  createSnapshot(): Map<string, number> {
    return new Map(this.items);
  }

  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, number>);
  }
}

describe('Guardrail 2: InMemoryUnitOfWork & InProcessEventBus', () => {
  it('dispatches domain events ONLY after commit() succeeds', async () => {
    const bus = new InProcessEventBus();
    const repo = new FakeRepo();
    const uow = new InMemoryUnitOfWork(bus, [repo]);

    const published: DomainEvent[] = [];
    bus.subscribe('CounterIncremented', async (evt) => {
      published.push(evt);
    });

    await uow.execute(async () => {
      const agg = new CounterAggregate('c-1', 0);
      agg.increment();
      repo.items.set(agg.id, agg.count);
      uow.collectEventsFrom(agg);
      expect(published).toHaveLength(0); // Not dispatched before commit
    });

    expect(repo.items.get('c-1')).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0].eventName).toBe('CounterIncremented');
  });

  it('restores repository snapshot and discards events on rollback()', async () => {
    const bus = new InProcessEventBus();
    const repo = new FakeRepo();
    repo.items.set('c-1', 10);
    const uow = new InMemoryUnitOfWork(bus, [repo]);

    const published: DomainEvent[] = [];
    bus.subscribe('CounterIncremented', async (evt) => {
      published.push(evt);
    });

    await expect(
      uow.execute(async () => {
        const agg = new CounterAggregate('c-1', 10);
        agg.increment();
        repo.items.set(agg.id, agg.count);
        uow.collectEventsFrom(agg);
        throw new Error('Simulated transaction failure');
      }),
    ).rejects.toThrow('Simulated transaction failure');

    expect(repo.items.get('c-1')).toBe(10); // Rolled back to initial state
    expect(published).toHaveLength(0); // Zero events emitted
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/common/__tests__/uow-and-eventbus.test.ts`  
Expected: FAIL com `Cannot find module '../InProcessEventBus'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/shared/IEventBus.ts`:

```typescript
import { DomainEvent } from './DomainEvent';

export type DomainEventHandler<T extends DomainEvent = DomainEvent> = (
  event: T,
) => Promise<void> | void;

export interface IEventBus {
  publish(event: DomainEvent): Promise<void>;
  publishAll(events: ReadonlyArray<DomainEvent>): Promise<void>;
  subscribe(eventName: string, handler: DomainEventHandler): () => void;
}
```

Criar `app/src/domain/shared/IUnitOfWork.ts`:

```typescript
import { AggregateRoot } from './AggregateRoot';

export interface IUnitOfWork {
  begin(): Promise<string>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  getActiveTransactionId(): string | null;
  collectEventsFrom(aggregate: AggregateRoot<unknown>): void;
  execute<TResult>(work: (txId: string) => Promise<TResult>): Promise<TResult>;
}
```

Criar `app/src/domain/shared/index.ts`:

```typescript
export * from './AggregateRoot';
export * from './DifficultyLevel';
export * from './DomainEvent';
export * from './DomainException';
export * from './HybridLogicalClock';
export * from './IEventBus';
export * from './IUnitOfWork';
export * from './KnowledgeNodeRef';
export * from './LifecycleState';
export * from './SyncMetadata';
export * from './ValueObject';
```

Criar `app/src/application/common/InProcessEventBus.ts`:

```typescript
import { DomainEvent } from '../../domain/shared/DomainEvent';
import { DomainEventHandler, IEventBus } from '../../domain/shared/IEventBus';

export class InProcessEventBus implements IEventBus {
  private readonly handlers = new Map<string, Set<DomainEventHandler>>();

  public subscribe(eventName: string, handler: DomainEventHandler): () => void {
    const existing = this.handlers.get(eventName) ?? new Set<DomainEventHandler>();
    existing.add(handler);
    this.handlers.set(eventName, existing);
    return () => {
      existing.delete(handler);
    };
  }

  public async publish(event: DomainEvent): Promise<void> {
    const registered = this.handlers.get(event.eventName);
    if (!registered) return;
    for (const handler of registered) {
      await handler(event);
    }
  }

  public async publishAll(events: ReadonlyArray<DomainEvent>): Promise<void> {
    for (const event of events) {
      await this.publish(event);
    }
  }
}
```

Criar `app/src/application/common/InMemoryUnitOfWork.ts`:

```typescript
import { AggregateRoot } from '../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../domain/shared/DomainEvent';
import { IEventBus } from '../../domain/shared/IEventBus';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';

export interface SnapshotableRepository {
  createSnapshot(): unknown;
  restoreSnapshot(snapshot: unknown): void;
}

export class InMemoryUnitOfWork implements IUnitOfWork {
  private activeTxId: string | null = null;
  private stagedEvents: DomainEvent[] = [];
  private snapshots = new Map<SnapshotableRepository, unknown>();
  private txCounter = 0;

  constructor(
    private readonly eventBus: IEventBus,
    private readonly repositories: ReadonlyArray<SnapshotableRepository> = [],
  ) {}

  public registerRepository(repo: SnapshotableRepository): void {
    if (!this.repositories.includes(repo)) {
      (this.repositories as SnapshotableRepository[]).push(repo);
    }
  }

  public async begin(): Promise<string> {
    if (this.activeTxId !== null) {
      throw new Error(`Transaction ${this.activeTxId} is already active`);
    }
    this.txCounter += 1;
    this.activeTxId = `inmem-tx-${this.txCounter}`;
    this.stagedEvents = [];
    this.snapshots.clear();
    for (const repo of this.repositories) {
      this.snapshots.set(repo, repo.createSnapshot());
    }
    return this.activeTxId;
  }

  public getActiveTransactionId(): string | null {
    return this.activeTxId;
  }

  public collectEventsFrom(aggregate: AggregateRoot<unknown>): void {
    if (this.activeTxId === null) {
      throw new Error('Cannot collect domain events outside an active UnitOfWork transaction');
    }
    this.stagedEvents.push(...aggregate.pullDomainEvents());
  }

  public async commit(): Promise<void> {
    if (this.activeTxId === null) {
      throw new Error('No active transaction to commit');
    }
    const eventsToPublish = [...this.stagedEvents];
    this.stagedEvents = [];
    this.snapshots.clear();
    this.activeTxId = null;

    await this.eventBus.publishAll(eventsToPublish);
  }

  public async rollback(): Promise<void> {
    if (this.activeTxId === null) {
      return;
    }
    for (const [repo, snapshot] of this.snapshots.entries()) {
      repo.restoreSnapshot(snapshot);
    }
    this.stagedEvents = [];
    this.snapshots.clear();
    this.activeTxId = null;
  }

  public async execute<TResult>(work: (txId: string) => Promise<TResult>): Promise<TResult> {
    const txId = await this.begin();
    try {
      const result = await work(txId);
      await this.commit();
      return result;
    } catch (error) {
      await this.rollback();
      throw error;
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/common/__tests__/uow-and-eventbus.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam, incluindo a verificação do Guardrail 1 sobre todos os arquivos criados em `src/domain/shared/`).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/shared/ app/src/application/common/
git commit -m "feat(application): implement IUnitOfWork, InMemoryUnitOfWork and InProcessEventBus (Guardrail 2)"
```
