import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../domain/shared/SyncMetadata';
import {
  HybridRrfFusionPolicy,
  SemanticChunkingPolicy,
  StudyMaterial,
} from '../domain/rag/StudyMaterialModels';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
  MockEmbeddingProvider,
} from '../infrastructure/repositories/rag/InMemoryRagRepositories';
import { RagApplicationService } from '../application/rag/RagUseCases';
import {
  AntiSpoilerPolicy,
  Conversation,
  Skill,
  ToolExecutionGuard,
} from '../domain/ai/AiDomainModels';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../infrastructure/repositories/ai/InMemoryAiRepositories';
import { AiApplicationService } from '../application/ai/AiUseCases';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  QuestionDuplicateDetector,
  TrashRetentionPolicy,
} from '../domain/lifecycle/LifecycleDomainModels';
import { InMemoryKnowledgeRepository } from '../infrastructure/repositories/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../infrastructure/repositories/InMemoryQuestionRepository';
import { KnowledgeApplicationService } from '../application/knowledge/KnowledgeUseCases';
import { LifecycleApplicationService } from '../application/lifecycle/LifecycleUseCases';
import {
  SyncEngineService,
  SyncItemDescriptor,
} from '../domain/sync/SyncDomainModels';
import {
  FakeCloudSyncProvider,
  InMemorySyncRepository,
} from '../infrastructure/repositories/sync/InMemorySyncRepository';
import { SyncApplicationService } from '../application/sync/SyncUseCases';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';

describe('Milestone M4 Adversarial Stress & Guardrails Verification Suite', () => {
  const clock = new HybridLogicalClock('adv-m4-dev');
  const now = () => clock.now().toString();

  it('ADV-M4-01: UnitOfWork Rollback Isolation on InMemoryStudyMaterialRepository', async () => {
    const bus = new InProcessEventBus();
    const repo = new InMemoryStudyMaterialRepository();
    const uow = new InMemoryUnitOfWork(bus, [repo]);

    const initial = StudyMaterial.create({
      id: 'mat-uow-1',
      title: 'Original Title',
      format: 'pdf',
      filePath: 'docs/test.pdf',
      contentSha256: 'sha-uow-1',
      fileSizeBytes: 1024,
      syncMetadata: SyncMetadata.createInitial(now(), 'hash-uow-1'),
    });
    await repo.save(initial);

    // Run transaction that mutates and then fails
    await expect(
      uow.execute(async (txId) => {
        const mat = await repo.findById('mat-uow-1', txId);
        expect(mat).not.toBeNull();
        mat!.updateTitle('Mutated In Transaction Title');
        await repo.save(mat!, txId);

        throw new Error('Simulated failure during material transaction');
      }),
    ).rejects.toThrow('Simulated failure');

    // Verify rollback restored original state
    const afterRollback = await repo.findById('mat-uow-1');
    expect(afterRollback?.title).toBe('Original Title');
  });

  it('ADV-M4-02: UnitOfWork Rollback Isolation on InMemoryConversationRepository', async () => {
    const bus = new InProcessEventBus();
    const repo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [repo]);

    const conv = Conversation.create(
      'conv-uow-1',
      'Initial Chat',
      SyncMetadata.createInitial(now(), 'hash-c1'),
    );
    await repo.save(conv);

    await expect(
      uow.execute(async (txId) => {
        const c = await repo.findById('conv-uow-1', txId);
        c!.addMessage({
          id: 'm1',
          role: 'user',
          content: 'Uncommitted message',
          timestamp: new Date().toISOString(),
        });
        await repo.save(c!, txId);
        throw new Error('Transaction abort');
      }),
    ).rejects.toThrow('Transaction abort');

    const afterRollback = await repo.findById('conv-uow-1');
    expect(afterRollback?.messages).toHaveLength(0);
  });

  it('ADV-M4-03: Guardrail 3 (RN-21 / Y-10) Derived table isolation in SyncEngineService', () => {
    const derivedTables = [
      'derived_weak_points',
      'derived_rag_chunks',
      'derived_rag_chunks_fts',
    ];

    for (const table of derivedTables) {
      expect(() => SyncEngineService.assertSyncableEntityType(table)).toThrow(/Y-10/);
    }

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
      'sync_conflicts',
    ];

    for (const table of primaryTables) {
      expect(() => SyncEngineService.assertSyncableEntityType(table)).not.toThrow();
    }
  });

  it('ADV-M4-04: BC-04 Version Isolation: chunks from previous versions are never returned in RAG query', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const embedder = new MockEmbeddingProvider();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock, embedder);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-v-iso',
      title: 'Manual de Direito Tributário',
      format: 'md',
      filePath: 'docs/v1.md',
      contentSha256: 'sha-v1',
      fileSizeBytes: 2048,
      associations: [],
      extractedText: '# Princípio da Estrita Legalidade\n\nNenhum tributo pode ser criado sem lei anterior.',
    });

    let results = await ragApp.searchHybridRag('Legalidade', 5);
    expect(results).toHaveLength(1);
    expect(results[0].versionNumber).toBe(1);

    // Replace version
    await ragApp.replaceFileVersion({
      materialId: 'mat-v-iso',
      newFilePath: 'docs/v2.md',
      newContentSha256: 'sha-v2',
      newFileSizeBytes: 4096,
      newExtractedText: '# Princípio da Capacidade Contributiva\n\nOs impostos terão caráter pessoal e graduados.',
    });

    // Query old content: should return 0 results
    results = await ragApp.searchHybridRag('Legalidade', 5);
    expect(results).toHaveLength(0);

    // Query new content: should return v2
    results = await ragApp.searchHybridRag('Capacidade Contributiva', 5);
    expect(results).toHaveLength(1);
    expect(results[0].versionNumber).toBe(2);
  });

  it('ADV-M4-05: BC-04 100% Reconstructibility: wiping derived chunks and re-indexing restores identical search state', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);
    const content = '# Controle Difuso\n\nQualquer juiz ou tribunal pode declarar a inconstitucionalidade.';

    await ragApp.registerAndIndexMaterial({
      id: 'mat-reindex',
      title: 'Controle de Constitucionalidade',
      format: 'md',
      filePath: 'docs/cc.md',
      contentSha256: 'sha-cc',
      fileSizeBytes: 1024,
      associations: [],
      extractedText: content,
    });

    expect(await ragApp.searchHybridRag('inconstitucionalidade', 5)).toHaveLength(1);

    // Completely wipe derived table
    await indexRepo.clearAll();
    expect(await ragApp.searchHybridRag('inconstitucionalidade', 5)).toHaveLength(0);

    // Reconstruct index from material
    await ragApp.reindexMaterial('mat-reindex', content);
    expect(await ragApp.searchHybridRag('inconstitucionalidade', 5)).toHaveLength(1);
  });

  it('ADV-M4-06: BC-05 AntiSpoilerPolicy strictly sanitizes answers during active attempt and passes outside', () => {
    const active = AntiSpoilerPolicy.buildSafePromptContext({
      hasActiveAttempt: true,
      activeAttemptQuestionIds: ['q-1', 'q-2'],
      requestedQuestionId: 'q-1',
      statement: 'Qual é o prazo para interpor apelação?',
      officialAnswerExplanation: '15 dias úteis (Art. 1.003, § 5º do CPC)',
    });

    expect(active.spoilerProtectionActive).toBe(true);
    expect(active.includedExplanation).toBeNull();
    expect(active.systemInstruction).toContain('PROIBIDO revelar o gabarito');

    const inactive = AntiSpoilerPolicy.buildSafePromptContext({
      hasActiveAttempt: false,
      activeAttemptQuestionIds: [],
      requestedQuestionId: 'q-1',
      statement: 'Qual é o prazo para interpor apelação?',
      officialAnswerExplanation: '15 dias úteis (Art. 1.003, § 5º do CPC)',
    });

    expect(inactive.spoilerProtectionActive).toBe(false);
    expect(inactive.includedExplanation).toBe('15 dias úteis (Art. 1.003, § 5º do CPC)');
  });

  it('ADV-M4-07: BC-05 Tool Execution Whitelist rejects unauthorized tools', () => {
    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['read_pdf', 'search_documents', 'get_question', 'search_questions', 'get_performance']),
    ).not.toThrow();

    expect(() => ToolExecutionGuard.assertAllowedTools(['eval_code'])).toThrow(/AI-06/);
    expect(() => ToolExecutionGuard.assertAllowedTools(['rm_rf'])).toThrow(/AI-06/);
  });

  it('ADV-M4-08: BC-06 QuestionDuplicateDetector detects near-duplicates with varying punctuation and case', () => {
    const existing = [
      {
        id: 'q-base',
        statement: 'A República Federativa do Brasil rege-se nas suas relações internacionais pelos seguintes princípios: soberania, prevalência dos direitos humanos e autodeterminação dos povos.',
      },
    ];

    // Omit 'soberania' to test near-duplicate with high Jaccard similarity (>= 0.85)
    const candidate = 'a republica federativa do brasil rege-se nas suas relacoes internacionais pelos seguintes principios: prevalencia dos direitos humanos e autodeterminacao dos povos!';
    const result = QuestionDuplicateDetector.inspectCandidate(candidate, existing);
    expect(result.status).toBe('near_duplicate');
    expect(result.similarity).toBeGreaterThanOrEqual(0.85);
  });

  it('ADV-M4-09: BC-06 Cascade Trashing and Atomic Restore across disciplines, subjects, subtopics', async () => {
    const bus = new InProcessEventBus();
    const kRepo = new InMemoryKnowledgeRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);

    const kApp = new KnowledgeApplicationService(uow, kRepo, clock);
    const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

    await kApp.createDiscipline({ id: 'd-casc', name: 'Direito Ambiental', description: '' });
    await kApp.createSubject({
      id: 's-casc',
      disciplineId: 'd-casc',
      name: 'Unidades de Conservação',
      description: '',
      prerequisiteIds: [],
    });
    await kApp.createSubtopic({
      id: 'st-casc',
      subjectId: 's-casc',
      name: 'SNUC',
      description: '',
      prerequisiteIds: [],
    });

    await lifeApp.moveDisciplineCascadeToTrash('d-casc', 'batch-env-99');

    expect(await kRepo.listDisciplines(false)).toHaveLength(0);
    expect(await kRepo.listSubjects(false)).toHaveLength(0);
    expect(await kRepo.listSubtopics(false)).toHaveLength(0);

    const trashedD = await kRepo.findDisciplineById('d-casc');
    const trashedS = await kRepo.findSubjectById('s-casc');
    const trashedSt = await kRepo.findSubtopicById('st-casc');

    expect(trashedD?.lifecycle.trashBatchId).toBe('batch-env-99');
    expect(trashedS?.lifecycle.trashBatchId).toBe('batch-env-99');
    expect(trashedSt?.lifecycle.trashBatchId).toBe('batch-env-99');

    // Restore batch
    await lifeApp.restoreBatchFromTrash('batch-env-99');

    expect(await kRepo.listDisciplines(false)).toHaveLength(1);
    expect(await kRepo.listSubjects(false)).toHaveLength(1);
    expect(await kRepo.listSubtopics(false)).toHaveLength(1);
  });

  it('ADV-M4-10: BC-06 Backup Verification and Safety Snapshot Enforcement', () => {
    const validBackup: BackupSnapshot = {
      id: 'b1',
      kind: 'manual',
      archivePath: 'b.zip',
      sha256Checksum: 'valid-sha-256',
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
    };

    // Checksum mismatch -> L-09
    expect(() =>
      BackupRestorePolicy.assertSafeToRestore({
        targetBackup: validBackup,
        computedSha256: 'corrupted-sha',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: {
          id: 'pre-1',
          kind: 'pre_restore',
          archivePath: 'pre.zip',
          sha256Checksum: 'pre-sha',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
        },
      }),
    ).toThrow(/L-09/);

    // Schema version newer than app -> L-11
    expect(() =>
      BackupRestorePolicy.assertSafeToRestore({
        targetBackup: { ...validBackup, schemaVersion: 99 },
        computedSha256: 'valid-sha-256',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: {
          id: 'pre-1',
          kind: 'pre_restore',
          archivePath: 'pre.zip',
          sha256Checksum: 'pre-sha',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
        },
      }),
    ).toThrow(/L-11/);

    // Missing pre-restore snapshot -> L-10
    expect(() =>
      BackupRestorePolicy.assertSafeToRestore({
        targetBackup: validBackup,
        computedSha256: 'valid-sha-256',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: null,
      }),
    ).toThrow(/L-10/);
  });

  it('ADV-M4-11: BC-07 Sync Conflict Resolution and Sibling Name Collision Renaming', () => {
    // Sibling renaming
    const names = ['Direito Penal', 'Direito Penal_copy_1', 'Direito Penal_copy_2'];
    const nextName = SyncEngineService.generateIncrementedCopyName('Direito Penal', names);
    expect(nextName).toBe('Direito Penal_copy_3');

    // 3-Way Merge conflict detection for questions
    const conflictDecision = SyncEngineService.reconcileItem({
      entityType: 'questions',
      entityId: 'q-concurrent-1',
      local: {
        syncRevision: 'rev-local-2',
        syncBaseRevision: 'rev-base-1',
        syncContentHash: 'hash-l',
        payloadJson: '{"statement":"Local version"}',
      },
      remote: {
        syncRevision: 'rev-remote-2',
        syncBaseRevision: 'rev-base-1',
        syncContentHash: 'hash-r',
        payloadJson: '{"statement":"Remote version"}',
      },
    });

    expect(conflictDecision.outcome).toBe('conflict_detected');
    expect(conflictDecision.conflict?.entityId).toBe('q-concurrent-1');

    // Attempts are immutable append-only
    const attemptDecision = SyncEngineService.reconcileItem({
      entityType: 'attempts',
      entityId: 'att-1',
      local: {
        syncRevision: 'rev-local-1',
        syncBaseRevision: null,
        syncContentHash: 'hash-att-l',
        payloadJson: '{"status":"completed"}',
      },
      remote: {
        syncRevision: 'rev-remote-2',
        syncBaseRevision: null,
        syncContentHash: 'hash-att-r',
        payloadJson: '{"status":"in_progress"}',
      },
    });

    expect(attemptDecision.outcome).toBe('keep_local');
  });
});
