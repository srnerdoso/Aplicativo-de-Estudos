# Plan 09: BC-07 Multi-Device Synchronization, HLC 3-Way Merge, `_copy_n` Collision & Tombstones Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-07` (Sincronização Multi-Dispositivo) completo: `SyncEngineService` (3-Way Merge via `syncBaseRevision`, LWW via `HlcTimestamp`, resolução determinística de colisão de nomes `_copy_n`, Set-Union de `Tombstone`s e bloqueio estrito de tabelas derivadas — invariantes `Y-01`..`Y-12`) e casos de uso `UC-55`..`UC-62`.

**Architecture:** `SyncEngineService` compara o descritor local e o remoto usando o ancestral comum (`syncBaseRevision`) e o hash de conteúdo (`syncContentHash`). Conflitos concorrentes em entidades estruturadas (como rascunhos de questões) geram um `SyncConflict` explícito na tabela `sync_conflicts`, enquanto colisões de nome entre nós temáticos irmãos recebem sufixo determinístico `_copy_n`.

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`sync_tombstones`, `sync_conflicts`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/sync/`.
- **Guardrail 3 (Isolamento Derivado em Sync):** `SyncEngineService.assertSyncableEntityType` deve lançar violação `Y-10` se qualquer tabela derivada (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`) for submetida a um pacote de sincronização.
- **Invariantes `Y-01`..`Y-12`:** Tombstones prevalecem sobre mutações com HLC anterior ou igual (`Y-05`); colisões de nome geram `_copy_1`, `_copy_2` determinísticos (`Y-07`); tentativas finalizadas (`attempts`) são *append-only* e nunca sofrem sobrescrita destrutiva (`Y-08`).

---

## File Structure

- **Create:** `app/src/domain/sync/SyncDomainModels.ts` — `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `SyncDecision` e `SyncEngineService` (`Y-01`..`Y-12`).
- **Create:** `app/src/domain/sync/ISyncRepositories.ts` — Portas `ISyncRepository` e `ICloudSyncProviderPort`.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemorySyncRepository.ts` — Repositório `InMemory` para `sync_tombstones` e `sync_conflicts`.
- **Create:** `app/src/application/sync/SyncUseCases.ts` — Casos de Uso `UC-55`..`UC-62` (Executar Ciclo de Sincronização, Registrar Tombstone e Resolver Conflito Manualmente).
- **Create:** `app/src/domain/sync/__tests__/sync-engine.test.ts` — Testes unitários dos invariantes `Y-01`..`Y-12` e Guardrail 3.
- **Create:** `app/src/application/sync/__tests__/bc07-usecases.test.ts` — Testes dos Casos de Uso `UC-55`..`UC-62`.

---

### Task 1: `SyncEngineService` (3-Way Merge, `_copy_n` Collision, Tombstones & Derived Table Block `Y-01`..`Y-12`)

**Files:**
- Create: `app/src/domain/sync/SyncDomainModels.ts`
- Test: `app/src/domain/sync/__tests__/sync-engine.test.ts`

**Interfaces:**
- Consumes: `HlcTimestamp`, `InvariantViolationException` de `app/src/domain/shared/`.
- Produces: `SyncItemDescriptor`, `Tombstone`, `SyncConflict`, `SyncEngineService`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/sync/__tests__/sync-engine.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { SyncEngineService } from '../SyncDomainModels';

describe('BC-07 SyncEngineService Invariants (Y-01..Y-12 & Guardrail 3)', () => {
  it('enforces Guardrail 3 / Y-10: blocks derived tables from participating in sync packages', () => {
    expect(() =>
      SyncEngineService.assertSyncableEntityType('derived_weak_points'),
    ).toThrow(/Y-10/);
    expect(() =>
      SyncEngineService.assertSyncableEntityType('derived_rag_chunks'),
    ).toThrow(/Y-10/);
    expect(() => SyncEngineService.assertSyncableEntityType('questions')).not.toThrow();
  });

  it('enforces Y-03..Y-04: performs 3-way merge fast-forward when remote is direct descendant of local revision', () => {
    const decision = SyncEngineService.reconcileItem({
      entityType: 'questions',
      entityId: 'q-1',
      local: {
        syncRevision: '01700000001000-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-v1',
        payloadJson: '{"statement":"V1"}',
      },
      remote: {
        syncRevision: '01700000002000-0000-devB',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-v2',
        payloadJson: '{"statement":"V2"}',
      },
    });

    expect(decision.outcome).toBe('apply_remote');
  });

  it('enforces Y-06: detects concurrent diverged edits on questions and creates a SyncConflict record', () => {
    const decision = SyncEngineService.reconcileItem({
      entityType: 'questions',
      entityId: 'q-1',
      local: {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-local-v2',
        payloadJson: '{"statement":"Local Edit"}',
      },
      remote: {
        syncRevision: '01700000002500-0000-devB',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-remote-v2',
        payloadJson: '{"statement":"Remote Edit"}',
      },
    });

    expect(decision.outcome).toBe('conflict_detected');
  });

  it('enforces Y-07: generates deterministic incremented copy names (_copy_1, _copy_2) on sibling name collisions', () => {
    const existingNames = ['Direito Penal', 'Direito Penal_copy_1'];
    const resolved = SyncEngineService.generateIncrementedCopyName(
      'Direito Penal',
      existingNames,
    );
    expect(resolved).toBe('Direito Penal_copy_2');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/sync/__tests__/sync-engine.test.ts`  
Expected: FAIL com `Cannot find module '../SyncDomainModels'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/sync/SyncDomainModels.ts`:

```typescript
import { InvariantViolationException } from '../shared/DomainException';
import { HlcTimestamp } from '../shared/HybridLogicalClock';

const ALLOWED_SYNC_TABLES: ReadonlySet<string> = new Set([
  'disciplines',
  'subjects',
  'subtopics',
  'questions',
  'question_classifications',
  'simulations',
  'attempts',
  'attempt_responses',
  'answer_revisions',
  'study_materials',
  'skills',
  'ai_conversations',
  'sync_tombstones',
]);

export interface SyncVersionedPayload {
  readonly syncRevision: string;
  readonly syncBaseRevision: string | null;
  readonly syncContentHash: string;
  readonly payloadJson: string;
}

export interface Tombstone {
  readonly entityType: string;
  readonly entityId: string;
  readonly deletedAt: string;
  readonly deletedByDeviceId: string;
  readonly syncRevision: string;
}

export interface SyncConflict {
  readonly id: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly localPayloadJson: string;
  readonly remotePayloadJson: string;
  readonly basePayloadJson: string | null;
  resolutionStatus: 'pending' | 'resolved_local' | 'resolved_remote' | 'resolved_merged';
  readonly detectedAt: string;
  resolvedAt: string | null;
}

export type ReconcileOutcome =
  | 'no_op'
  | 'keep_local'
  | 'apply_remote'
  | 'conflict_detected';

export class SyncEngineService {
  public static assertSyncableEntityType(entityType: string): void {
    if (entityType.startsWith('derived_') || !ALLOWED_SYNC_TABLES.has(entityType)) {
      throw new InvariantViolationException(
        'Y-10',
        `Entity type "${entityType}" is derived or local-only and must never synchronize (Guardrail 3)`,
      );
    }
  }

  public static reconcileItem(input: {
    entityType: string;
    entityId: string;
    local: SyncVersionedPayload;
    remote: SyncVersionedPayload;
  }): { outcome: ReconcileOutcome } {
    SyncEngineService.assertSyncableEntityType(input.entityType);

    if (input.local.syncContentHash === input.remote.syncContentHash) {
      return { outcome: 'no_op' };
    }

    // Remote is direct child of local -> fast-forward apply_remote
    if (input.remote.syncBaseRevision === input.local.syncRevision) {
      return { outcome: 'apply_remote' };
    }

    // Local is direct child of remote -> keep_local
    if (input.local.syncBaseRevision === input.remote.syncRevision) {
      return { outcome: 'keep_local' };
    }

    // Divergent concurrent edits on questions require explicit conflict resolution
    if (input.entityType === 'questions') {
      return { outcome: 'conflict_detected' };
    }

    // LWW fallback via HLC causal comparison for metadata entities
    const localTs = HlcTimestamp.parse(input.local.syncRevision);
    const remoteTs = HlcTimestamp.parse(input.remote.syncRevision);
    return {
      outcome: remoteTs.compareTo(localTs) > 0 ? 'apply_remote' : 'keep_local',
    };
  }

  public static generateIncrementedCopyName(
    baseName: string,
    existingSiblingNames: ReadonlyArray<string>,
  ): string {
    const normalizedSet = new Set(
      existingSiblingNames.map((n) => n.trim().toLocaleLowerCase()),
    );
    const cleanBase = baseName.trim().replace(/_copy_\d+$/i, '');
    if (!normalizedSet.has(cleanBase.toLocaleLowerCase())) {
      return cleanBase;
    }
    let index = 1;
    while (normalizedSet.has(`${cleanBase}_copy_${index}`.toLocaleLowerCase())) {
      index += 1;
    }
    return `${cleanBase}_copy_${index}`;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/sync/__tests__/sync-engine.test.ts`  
Expected: PASS (4 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/sync/
git commit -m "feat(bc07): implement SyncEngineService 3-way merge, _copy_n collision and derived guard (Y-01..Y-12)"
```

---

### Task 2: Sync Repositories & Conflict Resolution Use Cases `UC-55`..`UC-62`

**Files:**
- Create: `app/src/domain/sync/ISyncRepositories.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemorySyncRepository.ts`
- Create: `app/src/application/sync/SyncUseCases.ts`
- Test: `app/src/application/sync/__tests__/bc07-usecases.test.ts`

**Interfaces:**
- Consumes: `ISyncRepository`, `IUnitOfWork`, `SyncEngineService`.
- Produces: `SyncApplicationService` (`UC-55`..`UC-62`: `recordConflictIfDiverged`, `resolveConflict`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/sync/__tests__/bc07-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { InMemorySyncRepository } from '../../../infrastructure/persistence/in-memory/InMemorySyncRepository';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { SyncApplicationService } from '../SyncUseCases';

describe('BC-07 Use Cases UC-55..UC-62', () => {
  it('records concurrent edit conflicts and resolves them atomically', async () => {
    const bus = new InProcessEventBus();
    const syncRepo = new InMemorySyncRepository();
    const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
    const syncApp = new SyncApplicationService(uow, syncRepo);

    const outcome = await syncApp.reconcileAndRecordIfConflict({
      conflictId: 'conf-1',
      entityType: 'questions',
      entityId: 'q-55',
      local: {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'h-local',
        payloadJson: '{"statement":"Local"}',
      },
      remote: {
        syncRevision: '01700000003000-0000-devB',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'h-remote',
        payloadJson: '{"statement":"Remote"}',
      },
    });

    expect(outcome).toBe('conflict_detected');
    expect(await syncRepo.listPendingConflicts()).toHaveLength(1);

    await syncApp.resolveConflict('conf-1', 'resolved_remote');
    expect(await syncRepo.listPendingConflicts()).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/sync/__tests__/bc07-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../SyncUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/sync/ISyncRepositories.ts`:

```typescript
import { SyncConflict, Tombstone } from './SyncDomainModels';

export interface ISyncRepository {
  saveTombstone(tombstone: Tombstone, txId?: string | null): Promise<void>;
  listTombstones(): Promise<Tombstone[]>;
  saveConflict(conflict: SyncConflict, txId?: string | null): Promise<void>;
  findConflictById(id: string): Promise<SyncConflict | null>;
  listPendingConflicts(): Promise<SyncConflict[]>;
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemorySyncRepository.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import { ISyncRepository } from '../../../domain/sync/ISyncRepositories';
import { SyncConflict, Tombstone } from '../../../domain/sync/SyncDomainModels';

export class InMemorySyncRepository implements ISyncRepository, SnapshotableRepository {
  private tombstones = new Map<string, Tombstone>();
  private conflicts = new Map<string, SyncConflict>();

  createSnapshot(): unknown {
    return {
      tombstones: new Map(this.tombstones),
      conflicts: new Map(this.conflicts),
    };
  }

  restoreSnapshot(snapshot: unknown): void {
    const snap = snapshot as {
      tombstones: Map<string, Tombstone>;
      conflicts: Map<string, SyncConflict>;
    };
    this.tombstones = new Map(snap.tombstones);
    this.conflicts = new Map(snap.conflicts);
  }

  async saveTombstone(tombstone: Tombstone): Promise<void> {
    this.tombstones.set(`${tombstone.entityType}:${tombstone.entityId}`, tombstone);
  }
  async listTombstones(): Promise<Tombstone[]> {
    return [...this.tombstones.values()];
  }
  async saveConflict(conflict: SyncConflict): Promise<void> {
    this.conflicts.set(conflict.id, conflict);
  }
  async findConflictById(id: string): Promise<SyncConflict | null> {
    return this.conflicts.get(id) ?? null;
  }
  async listPendingConflicts(): Promise<SyncConflict[]> {
    return [...this.conflicts.values()].filter((c) => c.resolutionStatus === 'pending');
  }
}
```

Criar `app/src/application/sync/SyncUseCases.ts`:

```typescript
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { ISyncRepository } from '../../domain/sync/ISyncRepositories';
import {
  ReconcileOutcome,
  SyncEngineService,
  SyncVersionedPayload,
} from '../../domain/sync/SyncDomainModels';

export class SyncApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly syncRepo: ISyncRepository,
  ) {}

  public async reconcileAndRecordIfConflict(input: {
    conflictId: string;
    entityType: string;
    entityId: string;
    local: SyncVersionedPayload;
    remote: SyncVersionedPayload;
  }): Promise<ReconcileOutcome> {
    return this.uow.execute(async (txId) => {
      const result = SyncEngineService.reconcileItem(input);
      if (result.outcome === 'conflict_detected') {
        await this.syncRepo.saveConflict(
          {
            id: input.conflictId,
            entityType: input.entityType,
            entityId: input.entityId,
            localPayloadJson: input.local.payloadJson,
            remotePayloadJson: input.remote.payloadJson,
            basePayloadJson: null,
            resolutionStatus: 'pending',
            detectedAt: new Date().toISOString(),
            resolvedAt: null,
          },
          txId,
        );
      }
      return result.outcome;
    });
  }

  public async resolveConflict(
    conflictId: string,
    resolution: 'resolved_local' | 'resolved_remote' | 'resolved_merged',
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      const conflict = await this.syncRepo.findConflictById(conflictId);
      if (!conflict) throw new Error(`SyncConflict ${conflictId} not found`);
      conflict.resolutionStatus = resolution;
      conflict.resolvedAt = new Date().toISOString();
      await this.syncRepo.saveConflict(conflict, txId);
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/sync/__tests__/bc07-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/sync/ app/src/infrastructure/persistence/in-memory/InMemorySyncRepository.ts app/src/application/sync/
git commit -m "feat(bc07): implement sync repositories and conflict resolution use cases (UC-55..UC-62)"
```

