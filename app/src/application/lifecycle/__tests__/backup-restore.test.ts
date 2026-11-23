import { describe, expect, it } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';
import { createCoreStudyStore } from '../../../presentation/stores/createCoreStudyStore';

describe('Issue #45 — Real Backup Snapshot & Restoration (BC-06 / UC-51 / UC-53 / L-08..L-11)', () => {
  it('captures real primary state with a 64-char SHA-256 checksum and restores trashed entities back to active', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-backup-test' });

    // 1. Create active entities
    await root.knowledgeApp.createDiscipline({
      id: 'disc-1',
      name: 'Direito Constitucional',
      description: 'Base constitucional',
    });
    await root.knowledgeApp.createSubject({
      id: 'subj-1',
      disciplineId: 'disc-1',
      name: 'Direitos Fundamentais',
      description: 'Art. 5',
      prerequisiteIds: [],
    });

    // 2. Create manual backup snapshot
    const backup = await root.lifecycleApp.createManualBackupSnapshot('antes-da-lixeira');
    expect(backup.kind).toBe('manual');
    expect(backup.sha256Checksum).toMatch(/^[0-9a-f]{64}$/);

    // 3. Move discipline cascade to trash and create another discipline
    await root.lifecycleApp.moveDisciplineCascadeToTrash('disc-1', 'batch-trash-1');
    await root.knowledgeApp.createDiscipline({
      id: 'disc-2',
      name: 'Disciplina Temporária',
      description: 'Criada após backup',
    });

    const trashedBeforeRestore = await root.lifecycleApp.listTrashedItems();
    expect(trashedBeforeRestore.map((i) => i.id)).toContain('disc-1');
    expect(trashedBeforeRestore.map((i) => i.id)).toContain('subj-1');
    expect((await root.knowledgeApp.listDisciplines({ includeTrashed: false })).map((d) => d.id)).toEqual(['disc-2']);

    // 4. Restore backup snapshot
    const { restoredBackup, preRestoreSnapshot } = await root.lifecycleApp.restoreBackupSnapshot(backup.id);

    expect(restoredBackup.id).toBe(backup.id);
    expect(preRestoreSnapshot.kind).toBe('pre_restore');
    expect(preRestoreSnapshot.sha256Checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(preRestoreSnapshot.sha256Checksum).not.toBe(backup.sha256Checksum);

    // 5. Verify primary state was integrally restored (RF-115):
    // disc-1 and subj-1 are active again, NOT in trash, and disc-2 (created after backup) is gone
    const trashedAfterRestore = await root.lifecycleApp.listTrashedItems();
    expect(trashedAfterRestore).toHaveLength(0);

    const activeDisciplines = await root.knowledgeApp.listDisciplines({ includeTrashed: false });
    expect(activeDisciplines.map((d) => d.id)).toEqual(['disc-1']);

    const activeSubjects = await root.repositories.knowledge.listSubjectsByDiscipline('disc-1', false);
    expect(activeSubjects.map((s) => s.id)).toEqual(['subj-1']);

    // 6. Verify pre_restore snapshot also captured real state and can be restored back
    await root.lifecycleApp.restoreBackupSnapshot(preRestoreSnapshot.id);
    const trashedAfterRollback = await root.lifecycleApp.listTrashedItems();
    expect(trashedAfterRollback.map((i) => i.id)).toContain('disc-1');
    expect((await root.knowledgeApp.listDisciplines({ includeTrashed: false })).map((d) => d.id)).toEqual(['disc-2']);
  });

  it('aborts restore without mutating state if SHA-256 checksum verification fails (L-09)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-corrupt-test' });

    await root.knowledgeApp.createDiscipline({ id: 'disc-a', name: 'A', description: '' });
    const backup = await root.lifecycleApp.createManualBackupSnapshot('v1');

    await root.lifecycleApp.moveDisciplineCascadeToTrash('disc-a', 'batch-1');

    await expect(
      root.lifecycleApp.restoreBackupSnapshot(backup.id, {
        computedSha256Override: '0'.repeat(64),
      }),
    ).rejects.toThrow(/L-09/);

    // State must remain untouched (disc-a still in trash)
    const trashed = await root.lifecycleApp.listTrashedItems();
    expect(trashed.map((i) => i.id)).toContain('disc-a');
  });

  it('rehydrates supportingStore (trashedItems, backupSnapshots, studyMaterials) and coreStore after restoreBackupSnapshot', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-rehydrate' });
    const supportingStore = createSupportingFlowsStore(root);
    const coreStore = createCoreStudyStore(root);

    await root.knowledgeApp.createDiscipline({ id: 'disc-ui', name: 'Física', description: '' });
    await supportingStore.getState().indexStudyMaterial({
      id: 'mat-ui',
      title: 'Apostila de Mecânica',
      extractedText: 'Leis de Newton e cinemática vetorial.',
      format: 'md',
    });

    await coreStore.getState().loadDisciplines();
    await supportingStore.getState().loadStudyMaterials();
    expect(coreStore.getState().disciplines).toHaveLength(1);
    expect(supportingStore.getState().studyMaterials).toHaveLength(1);

    // Create backup via store
    const snap = await supportingStore.getState().createManualBackup('before-trash');

    // Trash discipline and study material
    await supportingStore.getState().moveDisciplineToTrashCascade('disc-ui', 'batch-ui');
    await supportingStore.getState().trashStudyMaterial('mat-ui');

    expect(supportingStore.getState().trashedItems.length).toBeGreaterThanOrEqual(2);
    expect(supportingStore.getState().studyMaterials).toHaveLength(0);

    // Restore backup via store
    await supportingStore.getState().restoreBackupSnapshot(snap.id);

    // Supporting store must be rehydrated automatically
    expect(supportingStore.getState().trashedItems).toHaveLength(0);
    expect(supportingStore.getState().studyMaterials.map((m) => m.id)).toEqual(['mat-ui']);
    expect(supportingStore.getState().backupSnapshots.some((b) => b.kind === 'pre_restore')).toBe(true);

    // Core store reloads active disciplines
    await coreStore.getState().loadDisciplines();
    expect(coreStore.getState().disciplines.map((d) => d.id)).toEqual(['disc-ui']);
  });
});
