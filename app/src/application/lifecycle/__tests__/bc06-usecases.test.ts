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

    // Restore batch
    await lifeApp.restoreBatchFromTrash('batch-cascade-01');
    expect(await kRepo.listDisciplines(false)).toHaveLength(1);
    expect(await kRepo.listSubjectsByDiscipline('d-1', false)).toHaveLength(1);
  });

  it('previews import candidates and identifies duplicates (UC-49 / L-06..L-08)', async () => {
    const bus = new InProcessEventBus();
    const kRepo = new InMemoryKnowledgeRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);
    const clock = new HybridLogicalClock('dev-lifecycle');

    const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

    const candidates = [
      'Compete privativamente à União legislar sobre direito civil e comercial.',
      'Questão completamente nova sobre tema tributário.',
    ];

    const results = await lifeApp.previewImportCandidates(candidates);
    expect(results).toHaveLength(2);
    expect(results[0].status).toBe('new');
    expect(results[1].status).toBe('new');
  });

  it('asserts safe backup restoration with mandatory pre_restore snapshot (UC-53 / L-09..L-11)', () => {
    const bus = new InProcessEventBus();
    const kRepo = new InMemoryKnowledgeRepository();
    const qRepo = new InMemoryQuestionRepository();
    const uow = new InMemoryUnitOfWork(bus, [kRepo, qRepo]);
    const clock = new HybridLogicalClock('dev-lifecycle');

    const lifeApp = new LifecycleApplicationService(uow, kRepo, qRepo, clock);

    expect(() =>
      lifeApp.assertSafeBackupRestore({
        targetBackup: {
          id: 'bkp-test',
          kind: 'manual',
          archivePath: 'backups/b.zip',
          sha256Checksum: 'correct-sha',
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
        },
        computedSha256: 'correct-sha',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: null,
      }),
    ).toThrow(/L-10/);
  });
});
