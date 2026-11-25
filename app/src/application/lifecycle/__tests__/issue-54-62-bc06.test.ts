import { describe, expect, it, vi } from 'vitest';
import { Conversation, Skill } from '../../../domain/ai/AiDomainModels';
import {
  BackupArchiveReadResult,
  BackupArchiveWriteInput,
  IBackupArchiveStoragePort,
} from '../../../domain/lifecycle/IBackupArchiveStoragePort';
import { BackupSnapshot, createBackupConfig } from '../../../domain/lifecycle/LifecycleDomainModels';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { Attempt } from '../../../domain/simulation/Attempt';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { TauriBackupArchiveAdapter } from '../../../infrastructure/lifecycle/TauriBackupArchiveAdapter';
import { LifecycleApplicationService } from '../LifecycleUseCases';

class FakeDiskBackupArchiveStorage implements IBackupArchiveStoragePort {
  private readonly disk = new Map<string, { snapshot: BackupSnapshot; serializedState: string }>();

  public async writeArchive(input: BackupArchiveWriteInput): Promise<BackupSnapshot> {
    const snapshot: BackupSnapshot = {
      id: input.id,
      kind: input.kind,
      archivePath: `/disk/backups/${input.id}.zip`,
      sha256Checksum: input.sha256Checksum,
      schemaVersion: input.schemaVersion,
      createdAt: input.createdAt,
    };
    this.disk.set(input.id, { snapshot, serializedState: input.serializedState });
    return snapshot;
  }

  public async listArchives(): Promise<BackupSnapshot[]> {
    return Array.from(this.disk.values()).map((v) => v.snapshot);
  }

  public async readArchive(backupId: string): Promise<BackupArchiveReadResult | null> {
    const entry = this.disk.get(backupId);
    if (!entry) return null;
    return {
      snapshot: entry.snapshot,
      serializedState: entry.serializedState,
      computedSha256: entry.snapshot.sha256Checksum,
    };
  }

  public async deleteArchive(backupId: string): Promise<boolean> {
    return this.disk.delete(backupId);
  }
}

describe('Issues #54 & #62 — BC-06 Physical Zip Backups, Unified Trash, Auto-Purge & CSV/JSON Import/Export', () => {
  it('persists backups via IBackupArchiveStoragePort and restores after simulated restart (Issue #54)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-disk-bkp' });
    const fakeDisk = new FakeDiskBackupArchiveStorage();

    // Plain-JSON IBackupStatePort (mirrors SqliteBackupStateAdapter in production)
    let tableState: Record<string, Array<{ id: string; name: string }>> = {
      disciplines: [{ id: 'disc-persist', name: 'Direito Penal' }],
    };
    const jsonStatePort = {
      capturePrimaryState: async () => ({
        serializedState: JSON.stringify(tableState),
        rawState: JSON.parse(JSON.stringify(tableState)),
      }),
      restorePrimaryState: async (rawState: unknown) => {
        tableState = rawState as Record<string, Array<{ id: string; name: string }>>;
      },
    };

    const serviceBeforeRestart = new LifecycleApplicationService(
      root.uow,
      root.repositories.knowledge,
      root.repositories.questions,
      root.clock,
      {
        backupStatePort: jsonStatePort,
        backupArchiveStorage: fakeDisk,
      },
    );

    const snap = await serviceBeforeRestart.createManualBackupSnapshot('pre-restart');
    expect(snap.archivePath).toBe(`/disk/backups/${snap.id}.zip`);
    expect(snap.sha256Checksum).toMatch(/^[0-9a-f]{64}$/);

    // Mutate state after backup
    tableState = { disciplines: [] };
    expect(tableState.disciplines).toHaveLength(0);

    // Simulate app restart with a brand-new LifecycleApplicationService instance
    const serviceAfterRestart = new LifecycleApplicationService(
      root.uow,
      root.repositories.knowledge,
      root.repositories.questions,
      root.clock,
      {
        backupStatePort: jsonStatePort,
        backupArchiveStorage: fakeDisk,
      },
    );

    const listed = await serviceAfterRestart.listBackupSnapshots();
    expect(listed.map((b) => b.id)).toContain(snap.id);

    const { preRestoreSnapshot } = await serviceAfterRestart.restoreBackupSnapshot(snap.id);
    expect(preRestoreSnapshot.kind).toBe('pre_restore');
    expect(tableState.disciplines.map((d) => d.id)).toEqual(['disc-persist']);
  });

  it('TauriBackupArchiveAdapter invokes Rust backup commands with expected payloads', async () => {
    const invokeMock = vi.fn().mockResolvedValue([]);
    const adapter = new TauriBackupArchiveAdapter(invokeMock);

    await adapter.listArchives();
    expect(invokeMock).toHaveBeenCalledWith('backup_list_archives');

    await adapter.deleteArchive('bkp-1');
    expect(invokeMock).toHaveBeenCalledWith('backup_delete_archive', { backupId: 'bkp-1' });
  });

  it('includes attempt, skill, and ai_conversation in unified trash, supports restore, permanent delete + tombstone, and auto-purge (Issue #62)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-trash-all' });
    const skillMap = new Map<string, Skill>();
    const convMap = new Map<string, Conversation>();
    const attemptMap = new Map<string, Attempt>();
    const attemptRepo = {
      save: async (a: Attempt) => { attemptMap.set(a.id, a); },
      findById: async (id: string) => attemptMap.get(id) ?? null,
      findActiveAttempt: async () => null,
      findActiveInProgressAttempt: async () => null,
      findByFilter: async () => Array.from(attemptMap.values()),
      findBySimulationId: async () => [],
      listFinishedAttempts: async () => [],
      delete: async (id: string) => { attemptMap.delete(id); },
    };
    const skillRepo = {
      save: async (s: Skill) => { skillMap.set(s.id, s); },
      findById: async (id: string) => skillMap.get(id) ?? null,
      findBySlug: async (slug: string) => Array.from(skillMap.values()).find((s) => s.slug === slug) ?? null,
      listAll: async () => Array.from(skillMap.values()),
      delete: async (id: string) => { skillMap.delete(id); },
    };
    const conversationRepo = {
      save: async (c: Conversation) => { convMap.set(c.id, c); },
      findById: async (id: string) => convMap.get(id) ?? null,
      listAll: async () => Array.from(convMap.values()),
      delete: async (id: string) => { convMap.delete(id); },
    };

    const service = new LifecycleApplicationService(
      root.uow,
      root.repositories.knowledge,
      root.repositories.question,
      root.clock,
      {
        simulationRepo: root.repositories.simulations,
        attemptRepo,
        studyMaterialRepo: root.repositories.studyMaterials,
        skillRepo,
        conversationRepo,
        syncRepo: root.repositories.sync,
        trashRetentionDays: 30,
      },
    );

    const oldDeletedAt = '2026-01-01T00:00:00.000Z';
    const recentDeletedAt = '2026-11-20T00:00:00.000Z';
    const nowIso = '2026-11-25T00:00:00.000Z';

    const syncMeta = SyncMetadata.createInitial('1-0-dev', 'h1', oldDeletedAt);

    const trashedSkill = Skill.reconstitute({
      id: 'skill-trashed-1',
      slug: 'resumo-juridico',
      name: 'Resumo Jurídico',
      description: 'Skill teste',
      manifest: {
        version: '1.0.0',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Ajude o aluno',
        allowedTools: ['search_questions'],
      },
      enabled: true,
      originKind: 'user',
      lifecycle: LifecycleState.trashed(oldDeletedAt, 'batch-ai'),
      syncMetadata: syncMeta,
      createdAt: oldDeletedAt,
    });
    await skillRepo.save(trashedSkill);

    const trashedConv = Conversation.reconstitute({
      id: 'conv-trashed-1',
      title: 'Dúvida sobre Constitucional',
      agentRole: 'tutor',
      messages: [],
      stagedOperations: [],
      lifecycle: LifecycleState.trashed(recentDeletedAt, 'batch-ai'),
      syncMetadata: syncMeta,
      createdAt: recentDeletedAt,
    });
    await conversationRepo.save(trashedConv);

    const trashedAttempt = Attempt.reconstitute({
      id: 'att-trashed-1',
      simulationId: 'sim-1',
      status: 'finished',
      startedAt: recentDeletedAt,
      finishedAt: recentDeletedAt,
      elapsedSeconds: 120,
      scorePercentage: 80,
      correctCount: 4,
      totalQuestions: 5,
      responses: [],
      revisions: [],
      lifecycle: LifecycleState.trashed(recentDeletedAt, 'batch-att'),
      syncMetadata: syncMeta,
    });
    await attemptRepo.save(trashedAttempt);

    const trashed = await service.listTrashedItems();
    expect(trashed.map((t) => t.entityType)).toEqual(
      expect.arrayContaining(['skill', 'ai_conversation', 'attempt']),
    );

    // Restore attempt
    await service.restoreItem('attempt', 'att-trashed-1');
    const restoredAtt = await attemptRepo.findById('att-trashed-1');
    expect(restoredAtt?.lifecycle.isActive()).toBe(true);

    // Auto-purge should purge skill (older than 30d) and keep conversation (5d old)
    const purgeResult = await service.purgeExpiredTrashedItems({ nowIso, trashRetentionDays: 30 });
    expect(purgeResult.purgedCount).toBe(1);
    expect(purgeResult.purgedItems[0]).toEqual({ entityType: 'skill', id: 'skill-trashed-1' });

    const remainingTrash = await service.listTrashedItems();
    expect(remainingTrash.map((t) => t.id)).toEqual(['conv-trashed-1']);
  });

  it('imports CSV and JSON with deduplication (L-04, L-05, L-06) and exports cleanly without credentials (L-10)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-imp-exp' });
    const service = root.lifecycleApp;

    const csvInput = [
      'statement,kind,difficulty,explanation,option_a,option_b,correct_option_id',
      '"Qual o prazo constitucional do mandado de segurança?",single_choice,medium,"Art. 23 da Lei 12.016/2009","120 dias","60 dias",a',
    ].join('\n');

    const preview1 = await service.previewQuestionImport('csv', csvInput);
    expect(preview1).toHaveLength(1);
    expect(preview1[0].duplicateCheck.status).toBe('new');

    const commit1 = await service.commitQuestionImport({ items: preview1, resolutions: {} });
    expect(commit1.createdCount).toBe(1);

    // Re-importing the exact same CSV must flag exact_duplicate (L-04) and reject without resolution (L-05)
    const preview2 = await service.previewQuestionImport('csv', csvInput);
    expect(preview2[0].duplicateCheck.status).toBe('exact_duplicate');

    await expect(
      service.commitQuestionImport({ items: preview2, resolutions: {} }),
    ).rejects.toThrow(/L-05/);

    // Resolve with replace_existing (L-06: preserves QuestionId)
    const commit2 = await service.commitQuestionImport({
      items: preview2,
      resolutions: { 0: 'replace_existing' },
    });
    expect(commit2.replacedCount).toBe(1);
    expect(commit2.replacedIds[0]).toBe(commit1.createdIds[0]);

    // Export CSV & JSON
    const exportedCsv = await service.exportData({ includeQuestions: true }, 'csv');
    expect(exportedCsv).toContain('Qual o prazo constitucional do mandado de segurança?');

    const exportedJson = await service.exportData({ includeQuestions: true }, 'json');
    expect(exportedJson).not.toContain('apiKey');
    expect(exportedJson).not.toContain('oauthToken');

    // Validate BackupConfig invariant L-07
    expect(() => createBackupConfig({ intervalMinutes: 2 })).toThrow(/L-07/);
    expect(createBackupConfig()).toEqual({
      autoBackupEnabled: true,
      intervalMinutes: 30,
      retentionDays: 2,
    });
  });
});
