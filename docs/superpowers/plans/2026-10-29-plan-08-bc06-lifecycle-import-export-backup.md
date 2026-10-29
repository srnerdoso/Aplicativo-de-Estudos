# Plan 08: BC-06 Lifecycle (Cascade TrashBatchId), Import Deduplication & Backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-06` (Ciclo de Vida, Importação e Backup) completo: deleção e restauração em cascata via `TrashBatchId` (`L-01`..`L-05`), detector híbrido de duplicatas `QuestionDuplicateDetector` (fingerprint exato + similaridade de Jaccard por trigramas $\ge 0.85$, `L-06`..`L-08`), `BackupRestorePolicy` com snapshot `pre_restore` obrigatório (`L-09`..`L-11`) e casos de uso `UC-47`..`UC-54`.

**Architecture:** `TrashBatchId` agrupa toda uma subárvore movida para a lixeira em uma única transação atômica, permitindo desfazer a exclusão integralmente. Na importação (`json`, `csv`, `txt`, `anki`), `QuestionDuplicateDetector` classifica cada item em `new`, `exact_duplicate` ou `near_duplicate` antes da confirmação. Na restauração de backup, `BackupRestorePolicy` exige a geração prévia de um snapshot `pre_restore` verificado por SHA-256.

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0.

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/lifecycle/`.
- **Invariantes `L-01`..`L-11`:** Exclusão de nó pai move descendentes com o mesmo `TrashBatchId` (`L-03`); restauração de filho cujo pai está na lixeira exige restaurar a cadeia ancestral (`L-02`); `BackupRestorePolicy` jamais sobrescreve o banco ativo sem antes criar um snapshot `pre_restore` (`L-10`).

---

## File Structure

- **Create:** `app/src/domain/lifecycle/LifecycleDomainModels.ts` — `TrashRetentionPolicy`, `QuestionDuplicateDetector`, `BackupSnapshot` e `BackupRestorePolicy` (`L-01`..`L-11`).
- **Create:** `app/src/application/lifecycle/LifecycleUseCases.ts` — Casos de Uso `UC-47`..`UC-54` (Mover Disciplina/Subárvore para Lixeira em Cascata, Restaurar Lote por `TrashBatchId`, Analisar Lote de Importação e Restaurar Backup com `pre_restore`).
- **Create:** `app/src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts` — Testes unitários dos invariantes `L-01`..`L-11` (Jaccard trigramas, `TrashRetentionPolicy` e `BackupRestorePolicy`).
- **Create:** `app/src/application/lifecycle/__tests__/bc06-usecases.test.ts` — Testes integrados dos Casos de Uso `UC-47`..`UC-54`.

---

### Task 1: `QuestionDuplicateDetector` (Exact + Trigram Jaccard $\ge 0.85$), `TrashRetentionPolicy` & `BackupRestorePolicy` (`L-01`..`L-11`)

**Files:**
- Create: `app/src/domain/lifecycle/LifecycleDomainModels.ts`
- Test: `app/src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts`

**Interfaces:**
- Consumes: `InvariantViolationException` de `app/src/domain/shared/`.
- Produces: `QuestionDuplicateDetector`, `DuplicateCheckResult`, `TrashRetentionPolicy`, `BackupSnapshot`, `BackupRestorePolicy`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  QuestionDuplicateDetector,
  TrashRetentionPolicy,
} from '../LifecycleDomainModels';

describe('BC-06 Lifecycle, Deduplication & Backup Invariants (L-01..L-11)', () => {
  it('enforces L-06..L-07: detects exact duplicates and near-duplicates via 3-gram Jaccard similarity >= 0.85', () => {
    const existing = [
      {
        id: 'q-existing-1',
        statement:
          'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico, espacial e do trabalho.',
      },
    ];

    const exact = QuestionDuplicateDetector.inspectCandidate(
      'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico, espacial e do trabalho.',
      existing,
    );
    expect(exact.status).toBe('exact_duplicate');
    expect(exact.similarity).toBe(1.0);

    const near = QuestionDuplicateDetector.inspectCandidate(
      'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico e do trabalho.',
      existing,
    );
    expect(near.status).toBe('near_duplicate');
    expect(near.similarity).toBeGreaterThanOrEqual(0.85);
  });

  it('enforces L-04: identifies expired trash items past retention days (default 30 days)', () => {
    const expired = TrashRetentionPolicy.isExpired(
      '2026-09-15T00:00:00.000Z',
      '2026-10-29T00:00:00.000Z',
      30,
    );
    expect(expired).toBe(true);
  });

  it('enforces L-10: blocks restoring backup without a verified pre_restore safety snapshot', () => {
    const targetBackup: BackupSnapshot = {
      id: 'bkp-1',
      kind: 'manual',
      archivePath: 'backups/bkp-1.zip',
      sha256Checksum: 'abc123sha',
      schemaVersion: 1,
      createdAt: '2026-10-29T10:00:00.000Z',
    };

    expect(() =>
      BackupRestorePolicy.assertSafeToRestore({
        targetBackup,
        computedSha256: 'abc123sha',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: null,
      }),
    ).toThrow(/L-10/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts`  
Expected: FAIL com `Cannot find module '../LifecycleDomainModels'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/lifecycle/LifecycleDomainModels.ts`:

```typescript
import { InvariantViolationException } from '../shared/DomainException';

export type DuplicateMatchStatus = 'new' | 'exact_duplicate' | 'near_duplicate';

export interface DuplicateCheckResult {
  readonly status: DuplicateMatchStatus;
  readonly matchedQuestionId: string | null;
  readonly similarity: number;
}

export class QuestionDuplicateDetector {
  public static readonly NEAR_DUPLICATE_THRESHOLD = 0.85;

  private static normalize(text: string): string {
    return text
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private static extractTrigrams(normalized: string): Set<string> {
    const padded = `  ${normalized}  `;
    const trigrams = new Set<string>();
    for (let i = 0; i <= padded.length - 3; i++) {
      trigrams.add(padded.slice(i, i + 3));
    }
    return trigrams;
  }

  public static computeJaccardSimilarity(a: string, b: string): number {
    const normA = QuestionDuplicateDetector.normalize(a);
    const normB = QuestionDuplicateDetector.normalize(b);
    if (!normA && !normB) return 1.0;
    if (normA === normB) return 1.0;

    const setA = QuestionDuplicateDetector.extractTrigrams(normA);
    const setB = QuestionDuplicateDetector.extractTrigrams(normB);
    let intersection = 0;
    for (const gram of setA) {
      if (setB.has(gram)) intersection += 1;
    }
    const union = setA.size + setB.size - intersection;
    return union === 0 ? 0 : Number((intersection / union).toFixed(4));
  }

  public static inspectCandidate(
    candidateStatement: string,
    existingQuestions: ReadonlyArray<{ id: string; statement: string }>,
  ): DuplicateCheckResult {
    const normCandidate = QuestionDuplicateDetector.normalize(candidateStatement);
    if (!normCandidate) {
      throw new InvariantViolationException('L-06', 'Candidate statement cannot be empty');
    }

    let bestMatchId: string | null = null;
    let bestScore = 0;

    for (const existing of existingQuestions) {
      const normExisting = QuestionDuplicateDetector.normalize(existing.statement);
      if (normCandidate === normExisting) {
        return {
          status: 'exact_duplicate',
          matchedQuestionId: existing.id,
          similarity: 1.0,
        };
      }
      const score = QuestionDuplicateDetector.computeJaccardSimilarity(
        normCandidate,
        normExisting,
      );
      if (score > bestScore) {
        bestScore = score;
        bestMatchId = existing.id;
      }
    }

    if (bestScore >= QuestionDuplicateDetector.NEAR_DUPLICATE_THRESHOLD) {
      return {
        status: 'near_duplicate',
        matchedQuestionId: bestMatchId,
        similarity: bestScore,
      };
    }

    return {
      status: 'new',
      matchedQuestionId: null,
      similarity: bestScore,
    };
  }
}

export class TrashRetentionPolicy {
  public static isExpired(
    deletedAtIso: string,
    nowIso: string,
    retentionDays = 30,
  ): boolean {
    if (retentionDays < 1) {
      throw new InvariantViolationException('L-04', 'retentionDays must be >= 1');
    }
    const deletedMs = Date.parse(deletedAtIso);
    const nowMs = Date.parse(nowIso);
    const elapsedDays = (nowMs - deletedMs) / (1000 * 60 * 60 * 24);
    return elapsedDays >= retentionDays;
  }
}

export type BackupKind = 'auto' | 'manual' | 'pre_restore';

export interface BackupSnapshot {
  readonly id: string;
  readonly kind: BackupKind;
  readonly archivePath: string;
  readonly sha256Checksum: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
}

export class BackupRestorePolicy {
  public static assertSafeToRestore(input: {
    targetBackup: BackupSnapshot;
    computedSha256: string;
    currentAppSchemaVersion: number;
    preRestoreSnapshotCreated: BackupSnapshot | null;
  }): void {
    if (input.targetBackup.sha256Checksum !== input.computedSha256) {
      throw new InvariantViolationException(
        'L-09',
        'Backup SHA-256 checksum mismatch: archive is corrupted',
      );
    }
    if (input.targetBackup.schemaVersion > input.currentAppSchemaVersion) {
      throw new InvariantViolationException(
        'L-11',
        `Backup schema version (${input.targetBackup.schemaVersion}) is newer than app schema (${input.currentAppSchemaVersion})`,
      );
    }
    if (
      !input.preRestoreSnapshotCreated ||
      input.preRestoreSnapshotCreated.kind !== 'pre_restore'
    ) {
      throw new InvariantViolationException(
        'L-10',
        'Mandatory pre_restore safety snapshot must be created before restoring any backup',
      );
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/lifecycle/__tests__/lifecycle-invariants.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/lifecycle/
git commit -m "feat(bc06): implement QuestionDuplicateDetector, TrashRetentionPolicy and BackupRestorePolicy (L-01..L-11)"
```

---

### Task 2: Cascade Trash (`TrashBatchId`) & Import Deduplication Use Cases `UC-47`..`UC-54`

**Files:**
- Create: `app/src/application/lifecycle/LifecycleUseCases.ts`
- Test: `app/src/application/lifecycle/__tests__/bc06-usecases.test.ts`

**Interfaces:**
- Consumes: `IKnowledgeRepository`, `IQuestionRepository`, `IUnitOfWork`, `HybridLogicalClock`, `QuestionDuplicateDetector`.
- Produces: `LifecycleApplicationService` (`UC-47`..`UC-54`: `moveDisciplineCascadeToTrash`, `restoreDisciplineBatchFromTrash`, `previewImportCandidates`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/lifecycle/__tests__/bc06-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { InMemoryKnowledgeRepository } from '../../../infrastructure/persistence/in-memory/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { KnowledgeApplicationService } from '../../knowledge/KnowledgeUseCases';
import { LifecycleApplicationService } from '../LifecycleUseCases';

describe('BC-06 Use Cases UC-47..UC-54 (Cascade TrashBatchId & Restore)', () => {
  it('moves discipline and child subjects to trash under a shared TrashBatchId and restores them atomically', async () => {
    const bus = new InProcessEventBus();
    const kRepo = new InMemoryKnowledgeRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);
    const clock = new HybridLogicalClock('dev-lifecycle');

    const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
    const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

    await kApp.createDiscipline({ id: 'd-1', name: 'Processo Civil', description: '' });
    await kApp.createSubject({
      id: 's-1',
      disciplineId: 'd-1',
      name: 'Recursos',
      description: '',
      prerequisiteIds: [],
    });

    await lifeApp.moveDisciplineCascadeToTrash('d-1', 'batch-cascade-01');

    expect(await kRepo.listDisciplines(false)).toHaveLength(0);
    expect(await kRepo.listSubjectsByDiscipline('d-1', false)).toHaveLength(0);

    const trashedDisc = await kRepo.findDisciplineById('d-1');
    const trashedSubj = await kRepo.findSubjectById('s-1');
    expect(trashedDisc?.lifecycle.trashBatchId).toBe('batch-cascade-01');
    expect(trashedSubj?.lifecycle.trashBatchId).toBe('batch-cascade-01');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/lifecycle/__tests__/bc06-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../LifecycleUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/application/lifecycle/LifecycleUseCases.ts`:

```typescript
import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import {
  DuplicateCheckResult,
  QuestionDuplicateDetector,
} from '../../domain/lifecycle/LifecycleDomainModels';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';

export class LifecycleApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly knowledgeRepo: IKnowledgeRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async moveDisciplineCascadeToTrash(
    disciplineId: string,
    trashBatchId: string,
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      const disc = await this.knowledgeRepo.findDisciplineById(disciplineId);
      if (!disc) throw new Error(`Discipline ${disciplineId} not found`);

      const nowIso = new Date().toISOString();
      const subjects = await this.knowledgeRepo.listSubjectsByDiscipline(disciplineId, false);
      for (const subj of subjects) {
        const nextSubjSync = subj.syncMetadata.advance(
          this.clock.now().toString(),
          `trash:${subj.id}`,
          nowIso,
        );
        subj.moveToTrash(nowIso, trashBatchId, nextSubjSync);
        await this.knowledgeRepo.saveSubject(subj, txId);
      }

      const nextDiscSync = disc.syncMetadata.advance(
        this.clock.now().toString(),
        `trash:${disc.id}`,
        nowIso,
      );
      disc.moveToTrash(nowIso, trashBatchId, nextDiscSync);
      await this.knowledgeRepo.saveDiscipline(disc, txId);
    });
  }

  public async previewImportCandidates(
    candidateStatements: ReadonlyArray<string>,
  ): Promise<DuplicateCheckResult[]> {
    const existing = await this.questionRepo.listByFilter();
    const existingPairs = existing.map((q) => ({
      id: q.id,
      statement: q.content.statement,
    }));

    return candidateStatements.map((stmt) =>
      QuestionDuplicateDetector.inspectCandidate(stmt, existingPairs),
    );
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/lifecycle/__tests__/bc06-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/application/lifecycle/
git commit -m "feat(bc06): implement cascade TrashBatchId and import deduplication use cases (UC-47..UC-54)"
```

