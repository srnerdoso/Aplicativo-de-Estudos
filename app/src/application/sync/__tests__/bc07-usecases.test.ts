import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  FakeCloudSyncProvider,
  InMemorySyncRepository,
} from '../../../infrastructure/persistence/in-memory/InMemorySyncRepository';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { SyncApplicationService } from '../SyncUseCases';

describe('BC-07 Use Cases UC-55..UC-62 (Sync Cycle & Conflict Resolution)', () => {
  it('executes push/pull sync cycle and reconciles remote fast-forward item', async () => {
    const bus = new InProcessEventBus();
    const syncRepo = new InMemorySyncRepository();
    const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
    const cloud = new FakeCloudSyncProvider();
    const clock = new HybridLogicalClock('dev-sync-1');

    const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

    // device 2 pushes package
    await cloud.pushPackage(
      'dev-sync-2',
      JSON.stringify({
        deviceId: 'dev-sync-2',
        items: [
          {
            entityType: 'disciplines',
            entityId: 'disc-remote-1',
            syncRevision: '01700000002000-0000-dev-sync-2',
            syncBaseRevision: null,
            syncContentHash: 'hash-remote-1',
            payloadJson: '{"name":"Direito Administrativo"}',
          },
        ],
        tombstones: [],
      }),
    );

    const pullResult = await syncApp.pullAndReconcile('dev-sync-1', new Map());
    expect(pullResult.appliedCount).toBe(1);
    expect(pullResult.conflictsCount).toBe(0);
  });

  it('records tombstone when entity is deleted and includes in sync package', async () => {
    const bus = new InProcessEventBus();
    const syncRepo = new InMemorySyncRepository();
    const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
    const cloud = new FakeCloudSyncProvider();
    const clock = new HybridLogicalClock('dev-sync-1');

    const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

    await syncApp.recordTombstone('disciplines', 'disc-old-1', 'dev-sync-1');
    const tombstones = await syncRepo.listTombstones();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].entityId).toBe('disc-old-1');
  });

  it('records conflict on concurrent question edits and allows manual resolution', async () => {
    const bus = new InProcessEventBus();
    const syncRepo = new InMemorySyncRepository();
    const uow = new InMemoryUnitOfWork(bus, [syncRepo]);
    const cloud = new FakeCloudSyncProvider();
    const clock = new HybridLogicalClock('dev-sync-1');

    const syncApp = new SyncApplicationService(uow, syncRepo, cloud, clock);

    const localMap = new Map([
      [
        'questions:q-conflict-1',
        {
          entityType: 'questions',
          entityId: 'q-conflict-1',
          syncRevision: '01700000002000-0000-dev-sync-1',
          syncBaseRevision: '01700000001000-0000-dev-sync-1',
          syncContentHash: 'hash-local',
          payloadJson: '{"statement":"Local"}',
        },
      ],
    ]);

    await cloud.pushPackage(
      'dev-sync-2',
      JSON.stringify({
        deviceId: 'dev-sync-2',
        items: [
          {
            entityType: 'questions',
            entityId: 'q-conflict-1',
            syncRevision: '01700000002500-0000-dev-sync-2',
            syncBaseRevision: '01700000001000-0000-dev-sync-1',
            syncContentHash: 'hash-remote',
            payloadJson: '{"statement":"Remote"}',
          },
        ],
        tombstones: [],
      }),
    );

    const pullResult = await syncApp.pullAndReconcile('dev-sync-1', localMap);
    expect(pullResult.conflictsCount).toBe(1);

    const pending = await syncRepo.listPendingConflicts();
    expect(pending).toHaveLength(1);

    await syncApp.resolveConflict(pending[0].id, '{"statement":"Merged Resolution"}');
    const afterResolve = await syncRepo.listPendingConflicts();
    expect(afterResolve).toHaveLength(0);
  });
});
