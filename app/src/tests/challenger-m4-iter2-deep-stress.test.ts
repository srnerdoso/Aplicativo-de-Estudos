import { describe, expect, it } from 'vitest';
import {
  SyncEngineService,
} from '../domain/sync/SyncDomainModels';
import {
  HlcTimestamp,
  HybridLogicalClock,
} from '../domain/shared/HybridLogicalClock';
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

describe('CHALLENGER M4 ITERATION 2: Empirical Stress Harness for BC-06 & BC-07', () => {
  const clock = new HybridLogicalClock('challenger-stress-device');

  // =========================================================================
  // SECTION 1: Special Characters & Boundary Collision Matrix for Y-07
  // =========================================================================
  describe('Y-07 Special Characters & Sibling Renaming Stress Matrix', () => {
    const specialTestCases = [
      {
        description: 'Plus signs (+)',
        base: 'C++',
        existing: ['C++', 'C++_copy_1', 'C++_copy_2'],
        expected: 'C++_copy_3',
      },
      {
        description: 'Parentheses ()',
        base: 'Direito Constitucional (CF/88)',
        existing: [
          'Direito Constitucional (CF/88)',
          'Direito Constitucional (CF/88)_copy_1',
        ],
        expected: 'Direito Constitucional (CF/88)_copy_2',
      },
      {
        description: 'Square brackets []',
        base: 'Módulo [A]',
        existing: ['Módulo [A]', 'Módulo [A]_copy_1'],
        expected: 'Módulo [A]_copy_2',
      },
      {
        description: 'Asterisks (*)',
        base: '*Pointer* & *Ref*',
        existing: ['*Pointer* & *Ref*', '*Pointer* & *Ref*_copy_1'],
        expected: '*Pointer* & *Ref*_copy_2',
      },
      {
        description: 'Dots (.)',
        base: 'Lei 14.133/2021 art. 1.2.3',
        existing: [
          'Lei 14.133/2021 art. 1.2.3',
          'Lei 14.133/2021 art. 1.2.3_copy_1',
        ],
        expected: 'Lei 14.133/2021 art. 1.2.3_copy_2',
      },
      {
        description: 'Question marks (?)',
        base: 'Questão sobre Direito? (V ou F?)',
        existing: [
          'Questão sobre Direito? (V ou F?)',
          'Questão sobre Direito? (V ou F?)_copy_1',
        ],
        expected: 'Questão sobre Direito? (V ou F?)_copy_2',
      },
      {
        description: 'Caret and Dollar signs (^ and $)',
        base: 'Regex ^inicio$ e $preco',
        existing: [
          'Regex ^inicio$ e $preco',
          'Regex ^inicio$ e $preco_copy_1',
        ],
        expected: 'Regex ^inicio$ e $preco_copy_2',
      },
      {
        description: 'Curly braces and pipes ({}, |)',
        base: '{Template | Param}',
        existing: ['{Template | Param}', '{Template | Param}_copy_1'],
        expected: '{Template | Param}_copy_2',
      },
      {
        description: 'Backslash and forward slash (\\ and /)',
        base: 'Path\\to\\folder/and/file',
        existing: [
          'Path\\to\\folder/and/file',
          'Path\\to\\folder/and/file_copy_1',
        ],
        expected: 'Path\\to\\folder/and/file_copy_2',
      },
      {
        description: 'Unicode, accents, and emojis (📚, ☕, ç, ã)',
        base: '📚 Ação Penal (Açúcar & Café) ☕',
        existing: [
          '📚 Ação Penal (Açúcar & Café) ☕',
          '📚 Ação Penal (Açúcar & Café) ☕_copy_1',
          '📚 Ação Penal (Açúcar & Café) ☕_copy_2',
        ],
        expected: '📚 Ação Penal (Açúcar & Café) ☕_copy_3',
      },
    ];

    for (const tc of specialTestCases) {
      it(`Correctly handles ${tc.description} without regex error or incorrect numbering`, () => {
        const result = SyncEngineService.generateIncrementedCopyName(
          tc.base,
          tc.existing,
        );
        expect(result).toBe(tc.expected);
      });
    }

    it('Correctly handles gaps in copy numbers (e.g., _copy_1 and _copy_15 exist -> yields _copy_16)', () => {
      const base = 'C++';
      const existing = ['C++', 'C++_copy_1', 'C++_copy_15'];
      const result = SyncEngineService.generateIncrementedCopyName(base, existing);
      expect(result).toBe('C++_copy_16');
    });

    it('Correctly handles unordered existing copy numbers', () => {
      const base = 'Matemática';
      const existing = [
        'Matemática_copy_4',
        'Matemática_copy_2',
        'Matemática_copy_8',
        'Matemática',
        'Matemática_copy_1',
      ];
      const result = SyncEngineService.generateIncrementedCopyName(base, existing);
      expect(result).toBe('Matemática_copy_9');
    });

    it('Ignores names with non-numeric suffixes after _copy_', () => {
      const base = 'História';
      const existing = [
        'História',
        'História_copy_backup',
        'História_copy_',
        'História_copy_1a',
        'História_other',
      ];
      const result = SyncEngineService.generateIncrementedCopyName(base, existing);
      expect(result).toBe('História_copy_1');
    });

    it('Returns base unmodified when existing list is empty or does not collide', () => {
      expect(SyncEngineService.generateIncrementedCopyName('Biologia', [])).toBe(
        'Biologia',
      );
      expect(
        SyncEngineService.generateIncrementedCopyName('Biologia', [
          'Química',
          'Física',
        ]),
      ).toBe('Biologia');
    });

    it('Handles stress volume of 100 sequential copies without degradation', () => {
      const base = 'Algoritmos [O(N*logN)]';
      const existing: string[] = [base];
      for (let i = 1; i <= 100; i++) {
        existing.push(`${base}_copy_${i}`);
      }
      const next = SyncEngineService.generateIncrementedCopyName(base, existing);
      expect(next).toBe(`${base}_copy_101`);
    });

    it('Strips existing _copy_N from baseName argument before incrementing', () => {
      const existing = ['C++', 'C++_copy_1', 'C++_copy_2'];
      // Passing 'C++_copy_1' should not produce 'C++_copy_1_copy_1', but 'C++_copy_3'
      const next = SyncEngineService.generateIncrementedCopyName(
        'C++_copy_1',
        existing,
      );
      expect(next).toBe('C++_copy_3');
    });
  });

  // =========================================================================
  // SECTION 2: Guardrail 3 (Y-10) Derived Table Sync Isolation Barrier
  // =========================================================================
  describe('Guardrail 3 / Y-10 Derived Table Isolation Barrier Verification', () => {
    it('Strictly rejects all derived tables and illegal table identifiers', () => {
      const forbidden = [
        'derived_weak_points',
        'derived_rag_chunks',
        'derived_rag_chunks_fts',
        'DERIVED_WEAK_POINTS',
        'derived_rag_chunks_FTS',
        'sqlite_master',
        'sqlite_sequence',
        'attempts_responses', // invalid typo
        'passwords',
        '',
      ];

      for (const table of forbidden) {
        expect(() =>
          SyncEngineService.assertSyncableEntityType(table),
        ).toThrowError(/Y-10/);
      }
    });

    it('Accepts exactly the 14 primary syncable tables according to Guardrail 3', () => {
      const primaryTables = [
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
        'synced_settings',
      ];

      expect(SyncEngineService.SYNCABLE_ENTITY_TYPES).toHaveLength(14);
      for (const table of primaryTables) {
        expect(() =>
          SyncEngineService.assertSyncableEntityType(table),
        ).not.toThrow();
        expect(SyncEngineService.SYNCABLE_ENTITY_TYPES).toContain(table);
      }
    });

    it('Atomic rollback occurs when remote sync package injects derived_rag_chunks', async () => {
      const bus = new InProcessEventBus();
      const syncRepo = new InMemorySyncRepository();
      const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
      const cloud = new FakeCloudSyncProvider();
      const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

      await cloud.pushPackage(
        'rogue-device',
        JSON.stringify({
          deviceId: 'rogue-device',
          items: [
            {
              entityType: 'derived_rag_chunks',
              entityId: 'chunk-x',
              syncRevision: '01700000001000-0000-rogue',
              syncBaseRevision: null,
              syncContentHash: 'h-rogue',
              payloadJson: '{"content":"leak"}',
            },
          ],
          tombstones: [],
        }),
      );

      await expect(
        syncApp.pullAndReconcile('local-device', new Map()),
      ).rejects.toThrowError(/Y-10/);
    });
  });

  // =========================================================================
  // SECTION 3: 3-Way Merge Question Conflict Detection (Y-06) & LWW (Y-03, Y-04)
  // =========================================================================
  describe('BC-07 3-Way Merge & Causal Conflict Detection (Y-03..Y-06)', () => {
    it('Detects concurrent conflicting edits on questions when both diverged from base', () => {
      const baseRev = '01700000001000-0000-origin';
      const local = {
        syncRevision: '01700000002000-0000-local',
        syncBaseRevision: baseRev,
        syncContentHash: 'hash-local',
        payloadJson: '{"statement":"Local version"}',
      };
      const remote = {
        syncRevision: '01700000002500-0000-remote',
        syncBaseRevision: baseRev,
        syncContentHash: 'hash-remote',
        payloadJson: '{"statement":"Remote version"}',
      };

      const decision = SyncEngineService.reconcileItem({
        entityType: 'questions',
        entityId: 'q-conflict-100',
        local,
        remote,
      });

      expect(decision.outcome).toBe('conflict_detected');
      expect(decision.conflict).toBeDefined();
      expect(decision.conflict?.entityType).toBe('questions');
      expect(decision.conflict?.entityId).toBe('q-conflict-100');
    });

    it('Applies remote change when remote fast-forwards over local base', () => {
      const local = {
        syncRevision: '01700000001000-0000-root',
        syncBaseRevision: null,
        syncContentHash: 'hash-1',
        payloadJson: '{"statement":"Base"}',
      };
      const remote = {
        syncRevision: '01700000002000-0000-remote',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-2',
        payloadJson: '{"statement":"Updated Statement"}',
      };

      const decision = SyncEngineService.reconcileItem({
        entityType: 'questions',
        entityId: 'q-ff-1',
        local,
        remote,
      });

      expect(decision.outcome).toBe('apply_remote');
      expect(decision.appliedPayloadJson).toBe(remote.payloadJson);
    });

    it('Emits conflict_detected for incompatible attempt mutations without overwriting local (Guardrail 4, Y-04)', () => {
      const localAttempt = {
        syncRevision: '01700000001000-0000-local',
        syncBaseRevision: null,
        syncContentHash: 'hash-local-attempt',
        payloadJson: '{"score":100,"finished":true}',
      };
      const remoteAttempt = {
        syncRevision: '01700000003000-0000-remote',
        syncBaseRevision: null,
        syncContentHash: 'hash-remote-attempt',
        payloadJson: '{"score":0,"finished":false}',
      };

      const decision = SyncEngineService.reconcileItem({
        entityType: 'attempts',
        entityId: 'att-immutable-check',
        local: localAttempt,
        remote: remoteAttempt,
      });

      expect(decision.outcome).toBe('conflict_detected');
      expect(decision.conflict?.conflictKind).toBe('concurrent_edit');
    });
  });

  // =========================================================================
  // SECTION 4: HLC Causal Ordering & Invariant Monotonicity (Y-01..Y-04)
  // =========================================================================
  describe('HLC Causal Ordering & Invariant Validation (Y-01..Y-04)', () => {
    it('Maintains strict monotonicity under clock stutter and backward jump', () => {
      const hlc = new HybridLogicalClock('test-device');

      const t1 = hlc.now(5000);
      const t2 = hlc.now(5000);
      const t3 = hlc.now(4000); // 1 sec backward leap

      expect(t1.wallTimeMs).toBe(5000);
      expect(t1.counter).toBe(0);

      expect(t2.wallTimeMs).toBe(5000);
      expect(t2.counter).toBe(1);

      expect(t3.wallTimeMs).toBe(5000);
      expect(t3.counter).toBe(2);

      expect(t3.compareTo(t2)).toBeGreaterThan(0);
      expect(t2.compareTo(t1)).toBeGreaterThan(0);
    });

    it('Rejects invalid counter values exceeding 65535 per Y-01', () => {
      expect(
        () =>
          new HlcTimestamp({
            wallTimeMs: 1000,
            counter: 65536,
            deviceId: 'test-dev',
          }),
      ).toThrowError(/Y-01/);
    });

    it('Enforces distributed causality chain: A -> B -> C', () => {
      const devA = new HybridLogicalClock('device-A');
      const devB = new HybridLogicalClock('device-B');
      const devC = new HybridLogicalClock('device-C');

      const tsA = devA.now(1000);
      const tsB = devB.receive(tsA, 900); // B received while its clock was behind
      const tsC = devC.receive(tsB, 1100);

      expect(tsB.compareTo(tsA)).toBeGreaterThan(0);
      expect(tsC.compareTo(tsB)).toBeGreaterThan(0);
      expect(tsC.compareTo(tsA)).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // SECTION 5: BC-06 Cascade Trashing & Atomic Restoration (L-01..L-05)
  // =========================================================================
  describe('BC-06 Cascade Trashing and Atomic Restoration (L-01..L-05)', () => {
    it('Cascades soft-deletion across tree hierarchy and restores atomically', async () => {
      const bus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

      const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
      const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

      // Setup 1 Discipline -> 2 Subjects -> 2 Subtopics
      await kApp.createDiscipline({
        id: 'disc-stress-1',
        name: 'Engenharia de Software',
        description: '',
      });
      await kApp.createSubject({
        id: 'subj-stress-1',
        disciplineId: 'disc-stress-1',
        name: 'Arquitetura Hexagonal',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubject({
        id: 'subj-stress-2',
        disciplineId: 'disc-stress-1',
        name: 'Design Patterns',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubtopic({
        id: 'subt-stress-1',
        subjectId: 'subj-stress-1',
        name: 'Ports & Adapters',
        description: '',
        prerequisiteIds: [],
      });
      await kApp.createSubtopic({
        id: 'subt-stress-2',
        subjectId: 'subj-stress-2',
        name: 'UnitOfWork',
        description: '',
        prerequisiteIds: [],
      });

      // Verify active entities
      expect(await kRepo.listDisciplines(false)).toHaveLength(1);
      expect(await kRepo.listSubjects(false)).toHaveLength(2);
      expect(await kRepo.listSubtopics(false)).toHaveLength(2);

      const batchId = 'batch-cascade-stress-999';
      await lifeApp.moveDisciplineCascadeToTrash('disc-stress-1', batchId);

      // Verify all active queries return empty
      expect(await kRepo.listDisciplines(false)).toHaveLength(0);
      expect(await kRepo.listSubjects(false)).toHaveLength(0);
      expect(await kRepo.listSubtopics(false)).toHaveLength(0);

      // Verify all 5 entities are trashed with the exact batchId
      const trashedDisciplines = await kRepo.listDisciplines(true);
      const trashedSubjects = await kRepo.listSubjects(true);
      const trashedSubtopics = await kRepo.listSubtopics(true);

      expect(trashedDisciplines).toHaveLength(1);
      expect(trashedDisciplines[0].lifecycle.trashBatchId).toBe(batchId);
      expect(trashedSubjects).toHaveLength(2);
      expect(trashedSubjects.every((s) => s.lifecycle.trashBatchId === batchId)).toBe(true);
      expect(trashedSubtopics).toHaveLength(2);
      expect(trashedSubtopics.every((st) => st.lifecycle.trashBatchId === batchId)).toBe(true);

      // Restore atomically
      await lifeApp.restoreBatchFromTrash(batchId);

      // Verify all 5 entities are restored to active status
      expect(await kRepo.listDisciplines(false)).toHaveLength(1);
      expect(await kRepo.listSubjects(false)).toHaveLength(2);
      expect(await kRepo.listSubtopics(false)).toHaveLength(2);

      const restoredDisciplines = await kRepo.listDisciplines(false);
      expect(restoredDisciplines[0].isActive).toBe(true);
      expect(restoredDisciplines[0].lifecycle.trashBatchId).toBeNull();
    });
  });
});
