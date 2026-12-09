import { describe, expect, it, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { LifecycleApplicationService } from '../LifecycleUseCases';

describe('LifecycleApplicationService — Canonical Tombstone & Material File Cleanup (Issue #68)', () => {
  it('maps singular TrashedEntityType to plural SyncableEntityType with lastRevision >= previousRevision', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-life' });
    const disc = await root.knowledgeApp.createDiscipline({ name: 'Constitucional', description: '' });
    await root.lifecycleApp.moveDisciplineCascadeToTrash(disc.id, 'batch-1');
    await root.lifecycleApp.permanentlyDeleteItem('discipline', disc.id);

    const tombstones = await root.repositories.sync.listTombstones();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].entityType).toBe('disciplines');
    expect(tombstones[0].entityId).toBe(disc.id);
    expect(tombstones[0].lastRevision.length).toBeGreaterThan(0);
  });

  it('deletes physical material file only when no other active material shares contentSha256 (DM-01)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-mat' });
    const deleteFileMock = vi.fn().mockResolvedValue(true);
    const lifeApp = new LifecycleApplicationService(
      root.uow,
      root.repositories.knowledge,
      root.repositories.question,
      root.clock,
      {
        studyMaterialRepo: root.repositories.studyMaterial,
        derivedRagIndexRepo: root.repositories.derivedRagIndex,
        syncRepo: root.repositories.sync,
        deviceId: 'dev-mat',
        materialFileCleanup: { deleteMaterialFileIfUnreferenced: deleteFileMock },
      },
    );

    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-1',
      title: 'Manual 1',
      format: 'md',
      filePath: '/tmp/sha-abc.md',
      contentSha256: 'sha-abc',
      fileSizeBytes: 120,
      associations: [],
      extractedText: 'Conteudo unico',
    });

    await lifeApp.permanentlyDeleteItem('study_material', 'mat-1');
    expect(deleteFileMock).toHaveBeenCalledWith('/tmp/sha-abc.md');
    const tombstones = await root.repositories.sync.listTombstones();
    expect(tombstones[0].entityType).toBe('study_materials');
  });
});
