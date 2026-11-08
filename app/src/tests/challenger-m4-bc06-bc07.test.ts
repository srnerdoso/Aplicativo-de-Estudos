import { describe, expect, it } from 'vitest';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  QuestionDuplicateDetector,
  TrashRetentionPolicy,
} from '../domain/lifecycle/LifecycleDomainModels';
import {
  SyncEngineService,
  SyncItemDescriptor,
  Tombstone,
} from '../domain/sync/SyncDomainModels';
import {
  HlcTimestamp,
  HybridLogicalClock,
} from '../domain/shared/HybridLogicalClock';
import { SyncMetadata } from '../domain/shared/SyncMetadata';
import { LifecycleState } from '../domain/shared/LifecycleState';
import { InMemoryKnowledgeRepository } from '../infrastructure/repositories/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../infrastructure/repositories/InMemoryQuestionRepository';
import { KnowledgeApplicationService } from '../application/knowledge/KnowledgeUseCases';
import { LifecycleApplicationService } from '../application/lifecycle/LifecycleUseCases';
import {
  FakeCloudSyncProvider,
  InMemorySyncRepository,
} from '../infrastructure/repositories/sync/InMemorySyncRepository';
import { SyncApplicationService } from '../application/sync/SyncUseCases';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';

describe('CHALLENGER M4-2: Empirical Adversarial Stress Suite for BC-06 & BC-07', () => {
  const clock = new HybridLogicalClock('challenger-m4-dev');
  const now = () => clock.now().toString();

  // =========================================================================
  // SUITE 1: BC-06 Cascade Soft-Deletion & Restoration (L-01..L-05)
  // =========================================================================
  describe('BC-06 Cascade Trashing & Atomic Restoration (L-01..L-05)', () => {
    it('L-01/L-03/L-05: Cascades trash across multi-level tree (Discipline -> Subjects -> Subtopics) under one TrashBatchId and restores atomically', async () => {
      const bus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

      const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
      const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

      // Create hierarchy: 1 Discipline, 2 Subjects, 3 Subtopics
      await kApp.createDiscipline({ id: 'd-tree-1', name: 'Direito Administrativo', description: '' });
      await kApp.createSubject({
        id: 's-tree-1',
        disciplineId: 'd-tree-1',
        name: 'Atos Administrativos',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubject({
        id: 's-tree-2',
        disciplineId: 'd-tree-1',
        name: 'Licitações',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubtopic({
        id: 'st-tree-1',
        subjectId: 's-tree-1',
        name: 'Requisitos do Ato',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubtopic({
        id: 'st-tree-2',
        subjectId: 's-tree-1',
        name: 'Atributos do Ato',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubtopic({
        id: 'st-tree-3',
        subjectId: 's-tree-2',
        name: 'Modalidades de Licitação',
        description: '',
        prerequisiteIds: [],
      });

      // Verify all 6 are active initially
      expect(await kRepo.listDisciplines(false)).toHaveLength(1);
      expect(await kRepo.listSubjects(false)).toHaveLength(2);
      expect(await kRepo.listSubtopics(false)).toHaveLength(3);

      const batchId = 'batch-cascade-complete-001';
      await lifeApp.moveDisciplineCascadeToTrash('d-tree-1', batchId);

      // All active queries must return 0
      expect(await kRepo.listDisciplines(false)).toHaveLength(0);
      expect(await kRepo.listSubjects(false)).toHaveLength(0);
      expect(await kRepo.listSubtopics(false)).toHaveLength(0);

      // Trashed queries must return all 6 entities with identical batchId
      const allD = await kRepo.listDisciplines(true);
      const allS = await kRepo.listSubjects(true);
      const allSt = await kRepo.listSubtopics(true);

      expect(allD).toHaveLength(1);
      expect(allD[0].lifecycle.trashBatchId).toBe(batchId);
      expect(allD[0].isActive).toBe(false);

      expect(allS).toHaveLength(2);
      expect(allS.every((s) => s.lifecycle.trashBatchId === batchId && !s.isActive)).toBe(true);

      expect(allSt).toHaveLength(3);
      expect(allSt.every((st) => st.lifecycle.trashBatchId === batchId && !st.isActive)).toBe(true);

      // Atomic restoration of the batch
      await lifeApp.restoreBatchFromTrash(batchId);

      // All 6 must now be active again with trashBatchId cleared
      const restoredD = await kRepo.listDisciplines(false);
      const restoredS = await kRepo.listSubjects(false);
      const restoredSt = await kRepo.listSubtopics(false);

      expect(restoredD).toHaveLength(1);
      expect(restoredD[0].isActive).toBe(true);
      expect(restoredD[0].lifecycle.trashBatchId).toBeNull();
      expect(restoredD[0].lifecycle.deletedAt).toBeNull();

      expect(restoredS).toHaveLength(2);
      expect(restoredS.every((s) => s.isActive && s.lifecycle.trashBatchId === null)).toBe(true);

      expect(restoredSt).toHaveLength(3);
      expect(restoredSt.every((st) => st.isActive && st.lifecycle.trashBatchId === null)).toBe(true);
    });

    it('L-05: Batch isolation: restoring Batch A does not restore Batch B', async () => {
      const bus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

      const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
      const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

      // Create two independent disciplines
      await kApp.createDiscipline({ id: 'd-batch-a', name: 'Direito Penal', description: '' });
      await kApp.createDiscipline({ id: 'd-batch-b', name: 'Direito Tributário', description: '' });

      await lifeApp.moveDisciplineCascadeToTrash('d-batch-a', 'batch-AAA');
      await lifeApp.moveDisciplineCascadeToTrash('d-batch-b', 'batch-BBB');

      expect(await kRepo.listDisciplines(false)).toHaveLength(0);

      // Restore only batch AAA
      await lifeApp.restoreBatchFromTrash('batch-AAA');

      const active = await kRepo.listDisciplines(false);
      expect(active).toHaveLength(1);
      expect(active[0].id).toBe('d-batch-a');

      // Batch BBB must still be in trash
      const trashedB = await kRepo.findDisciplineById('d-batch-b');
      expect(trashedB?.isActive).toBe(false);
      expect(trashedB?.lifecycle.trashBatchId).toBe('batch-BBB');
    });

    it('L-01/UoW Rollback: Error during cascade trashing rolls back all mutations atomically', async () => {
      const bus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

      const kApp = new KnowledgeApplicationService(uow, kRepo, clock);

      await kApp.createDiscipline({ id: 'd-rb-1', name: 'Direito Processual Penal', description: '' });
      await kApp.createSubject({
        id: 's-rb-1',
        disciplineId: 'd-rb-1',
        name: 'Inquérito Policial',
        description: '',
        prerequisiteIds: [],
      });

      // Wrap in custom application service that simulates a crash midway
      const faultyMove = async () => {
        await uow.execute(async (txId) => {
          const disc = await kRepo.findDisciplineById('d-rb-1');
          disc!.moveToTrash(new Date().toISOString(), 'batch-fail', disc!.syncMetadata);
          await kRepo.saveDiscipline(disc!, txId);

          // Simulate database error before saving subject
          throw new Error('Database disk I/O error during cascade trash!');
        });
      };

      await expect(faultyMove()).rejects.toThrow('Database disk I/O error');

      // Assert rollback: discipline must still be active!
      const disc = await kRepo.findDisciplineById('d-rb-1');
      expect(disc?.isActive).toBe(true);
      expect(disc?.lifecycle.trashBatchId).toBeNull();
    });

    it('L-04: TrashRetentionPolicy accurately evaluates 30-day retention threshold', () => {
      const nowIso = '2026-11-08T12:00:00.000Z';

      // Exactly 30 days ago: 2026-10-09T12:00:00.000Z
      expect(TrashRetentionPolicy.isExpired('2026-10-09T12:00:00.000Z', nowIso, 30)).toBe(true);

      // 29 days and 23 hours ago: not expired
      expect(TrashRetentionPolicy.isExpired('2026-10-09T13:00:00.000Z', nowIso, 30)).toBe(false);

      // 31 days ago: expired
      expect(TrashRetentionPolicy.isExpired('2026-10-08T12:00:00.000Z', nowIso, 30)).toBe(true);

      // Custom retention: 7 days
      expect(TrashRetentionPolicy.isExpired('2026-11-01T12:00:00.000Z', nowIso, 7)).toBe(true);
      expect(TrashRetentionPolicy.isExpired('2026-11-02T12:00:00.000Z', nowIso, 7)).toBe(false);

      // Invalid retention days (< 1) must throw L-04
      expect(() => TrashRetentionPolicy.isExpired('2026-10-01T00:00:00.000Z', nowIso, 0)).toThrow(/L-04/);
      expect(() => TrashRetentionPolicy.isExpired('2026-10-01T00:00:00.000Z', nowIso, -5)).toThrow(/L-04/);
    });

    it('L-02: Behavior when restoring batch that contains a purged entity', async () => {
      const bus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

      const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
      const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

      await kApp.createDiscipline({ id: 'd-purge-1', name: 'Direito Purged', description: '' });
      await lifeApp.moveDisciplineCascadeToTrash('d-purge-1', 'batch-purge-test');

      // Now simulate entity being purged (permanent deletion lifecycle state)
      const trashed = await kRepo.findDisciplineById('d-purge-1');
      // Set to purged state
      const purgedState = trashed!.lifecycle.purge();
      // Reconstitute with purged state
      const purgedDisc = Object.assign(trashed!, { _lifecycle: purgedState });
      await kRepo.saveDiscipline(purgedDisc);

      // Attempting to restore a batch containing a purged entity
      // Domain invariant L-02 states: "Cannot restore: state is currently 'purged' (must be 'trashed')"
      await expect(lifeApp.restoreBatchFromTrash('batch-purge-test')).rejects.toThrow(/L-02/);
    });
  });

  // =========================================================================
  // SUITE 2: BC-06 Question Duplicate Detection (L-06..L-08)
  // =========================================================================
  describe('BC-06 Question Duplicate Detection (L-06..L-08)', () => {
    const existingBank = [
      {
        id: 'q-const-1',
        statement:
          'A República Federativa do Brasil, formada pela união indissolúvel dos Estados e Municípios e do Distrito Federal, constitui-se em Estado Democrático de Direito.',
      },
      {
        id: 'q-trib-1',
        statement:
          'Sem prejuízo de outras garantias asseguradas ao contribuinte, é vedado à União, aos Estados, ao Distrito Federal e aos Municípios exigir ou aumentar tributo sem lei que o estabeleça.',
      },
    ];

    it('L-06: Throws invariant exception L-06 for empty or whitespace-only candidate statements', () => {
      expect(() => QuestionDuplicateDetector.inspectCandidate('', existingBank)).toThrow(/L-06/);
      expect(() => QuestionDuplicateDetector.inspectCandidate('   \t\n  ', existingBank)).toThrow(/L-06/);
      // Punctuation-only statement normalizes to empty string
      expect(() => QuestionDuplicateDetector.inspectCandidate('... ,,, ??? !!! ;;;', existingBank)).toThrow(/L-06/);
    });

    it('L-06: Identifies exact duplicates despite variation in case, accents, punctuation, and extra whitespace', () => {
      // Perturbations: lowercase, no accents, extra spaces, trailing exclamation
      const candidate =
        'a republica federativa do brasil,  formada pela uniao indissoluvel dos estados e municipios e do distrito federal,  constitui-se em estado democratico de direito!!!';

      const result = QuestionDuplicateDetector.inspectCandidate(candidate, existingBank);
      expect(result.status).toBe('exact_duplicate');
      expect(result.matchedQuestionId).toBe('q-const-1');
      expect(result.similarity).toBe(1.0);
    });

    it('L-07: Identifies near-duplicates at threshold >= 0.85', () => {
      // Modify one minor clause to reduce trigram Jaccard score while staying >= 0.85
      const candidate =
        'A República Federativa do Brasil, formada pela união indissolúvel dos Estados e Municípios e do DF, constitui-se em Estado Democrático de Direito.';

      const result = QuestionDuplicateDetector.inspectCandidate(candidate, existingBank);
      expect(result.status).toBe('near_duplicate');
      expect(result.matchedQuestionId).toBe('q-const-1');
      expect(result.similarity).toBeGreaterThanOrEqual(0.85);
      expect(result.similarity).toBeLessThan(1.0);
    });

    it('L-08: Distinguishes completely novel questions as new with low similarity', () => {
      const candidate =
        'No regime da Lei 14.133/2021, o diálogo competitivo é modalidade de licitação obrigatória para contratações de alta complexidade.';

      const result = QuestionDuplicateDetector.inspectCandidate(candidate, existingBank);
      expect(result.status).toBe('new');
      expect(result.matchedQuestionId).toBeNull();
      expect(result.similarity).toBeLessThan(0.85);
    });

    it('L-08: Correctly handles empty existing database', () => {
      const candidate = 'Qualquer questão válida em banco vazio.';
      const result = QuestionDuplicateDetector.inspectCandidate(candidate, []);
      expect(result.status).toBe('new');
      expect(result.matchedQuestionId).toBeNull();
      expect(result.similarity).toBe(0);
    });
  });

  // =========================================================================
  // SUITE 3: BC-06 Backup and Restore Safety (L-09..L-11)
  // =========================================================================
  describe('BC-06 Backup and Restore Safety (L-09..L-11)', () => {
    const validTarget: BackupSnapshot = {
      id: 'bkp-target-1',
      kind: 'manual',
      archivePath: 'backups/backup-v1.zip',
      sha256Checksum: 'valid-checksum-hex-64chars-0123456789abcdef0123456789abcdef012345',
      schemaVersion: 1,
      createdAt: '2026-11-08T10:00:00.000Z',
    };

    const validPreRestore: BackupSnapshot = {
      id: 'bkp-pre-restore-1',
      kind: 'pre_restore',
      archivePath: 'backups/pre-restore-auto.zip',
      sha256Checksum: 'pre-restore-checksum-hex',
      schemaVersion: 1,
      createdAt: '2026-11-08T12:00:00.000Z',
    };

    it('L-09: Rejects restore when computed SHA-256 does not match archive metadata', () => {
      expect(() =>
        BackupRestorePolicy.assertSafeToRestore({
          targetBackup: validTarget,
          computedSha256: 'tampered-or-corrupted-checksum',
          currentAppSchemaVersion: 1,
          preRestoreSnapshotCreated: validPreRestore,
        }),
      ).toThrow(/L-09/);
    });

    it('L-11: Rejects restore when backup schema version is newer than current app schema', () => {
      expect(() =>
        BackupRestorePolicy.assertSafeToRestore({
          targetBackup: { ...validTarget, schemaVersion: 3 },
          computedSha256: validTarget.sha256Checksum,
          currentAppSchemaVersion: 1,
          preRestoreSnapshotCreated: validPreRestore,
        }),
      ).toThrow(/L-11/);
    });

    it('L-10: Strictly blocks restore when pre_restore snapshot is absent or of wrong kind', () => {
      // Null preRestore snapshot
      expect(() =>
        BackupRestorePolicy.assertSafeToRestore({
          targetBackup: validTarget,
          computedSha256: validTarget.sha256Checksum,
          currentAppSchemaVersion: 1,
          preRestoreSnapshotCreated: null,
        }),
      ).toThrow(/L-10/);

      // PreRestore snapshot with kind = 'manual' or 'auto' (not 'pre_restore')
      expect(() =>
        BackupRestorePolicy.assertSafeToRestore({
          targetBackup: validTarget,
          computedSha256: validTarget.sha256Checksum,
          currentAppSchemaVersion: 1,
          preRestoreSnapshotCreated: { ...validPreRestore, kind: 'manual' },
        }),
      ).toThrow(/L-10/);
    });

    it('L-09..L-11: Permits restore when checksum matches, schema version is <= current, and pre_restore snapshot is present', () => {
      expect(() =>
        BackupRestorePolicy.assertSafeToRestore({
          targetBackup: validTarget,
          computedSha256: validTarget.sha256Checksum,
          currentAppSchemaVersion: 2, // Older backup restored on newer schema is allowed
          preRestoreSnapshotCreated: validPreRestore,
        }),
      ).not.toThrow();
    });
  });

  // =========================================================================
  // SUITE 4: BC-07 Derived Table Isolation Barrier (Guardrail 3 / Y-10)
  // =========================================================================
  describe('BC-07 Derived Table Sync Barrier (Guardrail 3 / Y-10)', () => {
    it('Y-10: Strictly rejects all 3 derived local tables and unknown tables from sync', () => {
      const forbiddenTables = [
        'derived_weak_points',
        'derived_rag_chunks',
        'derived_rag_chunks_fts',
        'DERIVED_WEAK_POINTS',
        'unknown_entity_table',
        '',
        'users',
      ];

      for (const table of forbiddenTables) {
        expect(() => SyncEngineService.assertSyncableEntityType(table)).toThrow(/Y-10/);
      }
    });

    it('Y-10: Confirms all 14 primary syncable tables are accepted without exception', () => {
      for (const table of SyncEngineService.SYNCABLE_ENTITY_TYPES) {
        expect(() => SyncEngineService.assertSyncableEntityType(table)).not.toThrow();
      }
      expect(SyncEngineService.SYNCABLE_ENTITY_TYPES).toHaveLength(14);
    });

    it('Y-10 / Guardrail 3: pullAndReconcile rolls back transaction if package contains derived tables', async () => {
      const bus = new InProcessEventBus();
      const syncRepo = new InMemorySyncRepository();
      const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
      const cloud = new FakeCloudSyncProvider();
      const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

      // Push package containing a forbidden derived table
      await cloud.pushPackage(
        'remote-malicious',
        JSON.stringify({
          deviceId: 'remote-malicious',
          items: [
            {
              entityType: 'derived_weak_points',
              entityId: 'dwp-1',
              syncRevision: '01700000002000-0000-remote',
              syncBaseRevision: null,
              syncContentHash: 'hash-dwp',
              payloadJson: '{"weakPointScore":0.9}',
            },
          ],
          tombstones: [],
        }),
      );

      await expect(syncApp.pullAndReconcile('dev-local', new Map())).rejects.toThrow(/Y-10/);
    });
  });

  // =========================================================================
  // SUITE 5: BC-07 3-Way Merge, Conflicts & LWW (Y-03..Y-08, Y-11..Y-12)
  // =========================================================================
  describe('BC-07 3-Way Merge, Question Conflicts & LWW (Y-03..Y-08, Y-11..Y-12)', () => {
    it('Y-06: Detects concurrent conflicting edits on questions and emits SyncConflict', () => {
      const local = {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-devRoot',
        syncContentHash: 'hash-local-edit',
        payloadJson: '{"statement":"Local Edit Text"}',
      };
      const remote = {
        syncRevision: '01700000002500-0000-devB',
        syncBaseRevision: '01700000001000-0000-devRoot',
        syncContentHash: 'hash-remote-edit',
        payloadJson: '{"statement":"Remote Edit Text"}',
      };

      const decision = SyncEngineService.reconcileItem({
        entityType: 'questions',
        entityId: 'q-conflict-test',
        local,
        remote,
      });

      expect(decision.outcome).toBe('conflict_detected');
      expect(decision.conflict).toBeDefined();
      expect(decision.conflict?.entityType).toBe('questions');
      expect(decision.conflict?.entityId).toBe('q-conflict-test');
      expect(decision.conflict?.localRevision).toBe(local.syncRevision);
      expect(decision.conflict?.remoteRevision).toBe(remote.syncRevision);
    });

    it('Y-08: Attempts are append-only and never overwritten by remote edits', () => {
      const local = {
        syncRevision: '01700000001000-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-att-completed',
        payloadJson: '{"status":"completed","score":90}',
      };
      const remote = {
        syncRevision: '01700000002000-0000-devB',
        syncBaseRevision: null,
        syncContentHash: 'hash-att-tampered',
        payloadJson: '{"status":"in_progress","score":0}',
      };

      const decision = SyncEngineService.reconcileItem({
        entityType: 'attempts',
        entityId: 'att-immutable-1',
        local,
        remote,
      });

      expect(decision.outcome).toBe('keep_local');
    });

    it('Y-03..Y-04: Non-question entities use Last-Write-Wins (LWW) via HLC timestamp comparison', () => {
      const older = {
        syncRevision: '01700000001000-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-v1',
        payloadJson: '{"name":"Versão Antiga"}',
      };
      const newer = {
        syncRevision: '01700000003000-0000-devB',
        syncBaseRevision: null,
        syncContentHash: 'hash-v2',
        payloadJson: '{"name":"Versão Recente"}',
      };

      // Remote is newer -> apply_remote
      const decision1 = SyncEngineService.reconcileItem({
        entityType: 'disciplines',
        entityId: 'd-lww-1',
        local: older,
        remote: newer,
      });
      expect(decision1.outcome).toBe('apply_remote');

      // Local is newer -> keep_local
      const decision2 = SyncEngineService.reconcileItem({
        entityType: 'disciplines',
        entityId: 'd-lww-1',
        local: newer,
        remote: older,
      });
      expect(decision2.outcome).toBe('keep_local');
    });

    it('Y-11..Y-12: Full lifecycle of conflict recording and manual resolution via application service', async () => {
      const bus = new InProcessEventBus();
      const syncRepo = new InMemorySyncRepository();
      const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
      const cloud = new FakeCloudSyncProvider();
      const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

      // Local item
      const localMap = new Map<string, SyncItemDescriptor>([
        [
          'questions:q-resolve-1',
          {
            entityType: 'questions',
            entityId: 'q-resolve-1',
            syncRevision: '01700000002000-0000-devA',
            syncBaseRevision: '01700000001000-0000-root',
            syncContentHash: 'hash-local',
            payloadJson: '{"statement":"Local"}',
          },
        ],
      ]);

      // Push conflicting remote
      await cloud.pushPackage(
        'devB',
        JSON.stringify({
          deviceId: 'devB',
          items: [
            {
              entityType: 'questions',
              entityId: 'q-resolve-1',
              syncRevision: '01700000002500-0000-devB',
              syncBaseRevision: '01700000001000-0000-root',
              syncContentHash: 'hash-remote',
              payloadJson: '{"statement":"Remote"}',
            },
          ],
          tombstones: [],
        }),
      );

      const pullRes = await syncApp.pullAndReconcile('devA', localMap);
      expect(pullRes.conflictsCount).toBe(1);

      const pending = await syncRepo.listPendingConflicts();
      expect(pending).toHaveLength(1);

      // Resolve manually
      await syncApp.resolveConflict(pending[0].id, '{"statement":"Resolved Manual Merge"}');
      expect(await syncRepo.listPendingConflicts()).toHaveLength(0);
    });
  });

  // =========================================================================
  // SUITE 6: BC-07 Sibling Renaming & Regex Safety (Y-07)
  // =========================================================================
  describe('BC-07 Sibling Renaming & Special Character Safety (Y-07)', () => {
    it('Y-07: Generates incremented copy names (_copy_1, _copy_2) on standard name collisions', () => {
      const existing = ['Direito Penal', 'Direito Penal_copy_1'];
      const next = SyncEngineService.generateIncrementedCopyName('Direito Penal', existing);
      expect(next).toBe('Direito Penal_copy_2');
    });

    it('Y-07: Returns baseName untouched if no collision exists', () => {
      const existing = ['Direito Administrativo', 'Direito Civil'];
      const next = SyncEngineService.generateIncrementedCopyName('Direito Tributário', existing);
      expect(next).toBe('Direito Tributário');
    });

    it('Y-07 ADVERSARIAL: Sibling renaming with parentheses in name does not collide on existing copies', () => {
      const namesWithParens = [
        'Direito Constitucional (CF/88)',
        'Direito Constitucional (CF/88)_copy_1',
      ];
      const nextParen = SyncEngineService.generateIncrementedCopyName(
        'Direito Constitucional (CF/88)',
        namesWithParens,
      );
      expect(nextParen).toBe('Direito Constitucional (CF/88)_copy_2');
    });

    it('Y-07 ADVERSARIAL: Sibling renaming with plus signs in name does not throw SyntaxError', () => {
      const namesWithPlus = ['C++', 'C++_copy_1'];
      const nextPlus = SyncEngineService.generateIncrementedCopyName('C++', namesWithPlus);
      expect(nextPlus).toBe('C++_copy_2');
    });

    it('Y-07 ADVERSARIAL: Sibling renaming with brackets in name matches accurately', () => {
      const namesWithBrackets = ['Módulo [A]', 'Módulo [A]_copy_1'];
      const nextBrackets = SyncEngineService.generateIncrementedCopyName(
        'Módulo [A]',
        namesWithBrackets,
      );
      expect(nextBrackets).toBe('Módulo [A]_copy_2');
    });

    it('Y-07 ADVERSARIAL: Sibling renaming with dots in name matches accurately', () => {
      const namesWithDots = ['Lei 14.133', 'Lei 14.133_copy_1'];
      const nextDot = SyncEngineService.generateIncrementedCopyName('Lei 14.133', namesWithDots);
      expect(nextDot).toBe('Lei 14.133_copy_2');
    });
  });

  // =========================================================================
  // SUITE 7: BC-07 Hybrid Logical Clock (HLC) Monotonicity & Causal Ordering (Y-01..Y-04)
  // =========================================================================
  describe('BC-07 Hybrid Logical Clock (HLC) Monotonicity & Causal Ordering (Y-01..Y-04)', () => {
    it('Y-01..Y-02: Strictly increases timestamp across backwards physical clock leaps (NTP backwards step)', () => {
      const hlc = new HybridLogicalClock('dev-hlc-test');

      const t1 = hlc.now(10000);
      const t2 = hlc.now(10000); // Same ms: counter increments
      const t3 = hlc.now(9000);  // Backwards leap by 1000ms: wall stays 10000, counter increments

      expect(t1.wallTimeMs).toBe(10000);
      expect(t1.counter).toBe(0);

      expect(t2.wallTimeMs).toBe(10000);
      expect(t2.counter).toBe(1);

      expect(t3.wallTimeMs).toBe(10000);
      expect(t3.counter).toBe(2);

      expect(t2.compareTo(t1)).toBeGreaterThan(0);
      expect(t3.compareTo(t2)).toBeGreaterThan(0);
    });

    it('Y-01: Counter overflow (> 65535) is strictly rejected with Y-01', () => {
      const hlc = new HybridLogicalClock('dev-overflow');

      // Fast-forward counter by calling now with same wall time
      // Rather than 65536 calls, construct HlcTimestamp directly to verify constructor bound
      expect(
        () =>
          new HlcTimestamp({
            wallTimeMs: 1000,
            counter: 0x10000, // 65536
            deviceId: 'dev-overflow',
          }),
      ).toThrow(/Y-01/);
    });

    it('Y-03..Y-04: Enforces causal ordering across distributed message exchanges (Lamport causality)', () => {
      const hlcA = new HybridLogicalClock('device-A');
      const hlcB = new HybridLogicalClock('device-B');
      const hlcC = new HybridLogicalClock('device-C');

      // Event on A
      const tA = hlcA.now(1000);

      // B receives message from A at physical time 950 (B's wall clock lags)
      const tB = hlcB.receive(tA, 950);

      // C receives message from B at physical time 1050
      const tC = hlcC.receive(tB, 1050);

      // Causal ordering requirement: tA < tB < tC
      expect(tB.compareTo(tA)).toBeGreaterThan(0);
      expect(tC.compareTo(tB)).toBeGreaterThan(0);
      expect(tC.compareTo(tA)).toBeGreaterThan(0);
    });

    it('Y-01: HlcTimestamp.parse parses valid strings and strictly rejects invalid formats', () => {
      const valid = '00000000010000-0002-dev-test';
      const parsed = HlcTimestamp.parse(valid);
      expect(parsed.wallTimeMs).toBe(10000);
      expect(parsed.counter).toBe(2);
      expect(parsed.deviceId).toBe('dev-test');

      // Invalid formats
      expect(() => HlcTimestamp.parse('')).toThrow(/Y-01/);
      expect(() => HlcTimestamp.parse('invalid')).toThrow(/Y-01/);
      expect(() => HlcTimestamp.parse('1000-0001')).toThrow(/Y-01/);
      expect(() => HlcTimestamp.parse('abc-def-ghi')).toThrow(/Y-01/);
    });
  });
});
