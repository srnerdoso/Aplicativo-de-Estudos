import { describe, expect, it, vi } from 'vitest';
import { SyncApplicationService } from '../SyncUseCases';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import {
  FakeCloudSyncProvider,
  InMemorySyncRepository,
} from '../../../infrastructure/repositories/sync/InMemorySyncRepository';
import {
  AppliedSyncItem,
  ISyncLocalStatePort,
} from '../../../domain/sync/ISyncRepositories';
import { SyncItemDescriptor } from '../../../domain/sync/SyncDomainModels';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';
import type {
  SyncConnectionState,
  SyncConnectionStoragePort,
} from '../../../infrastructure/sync/SyncProviderRegistry';
import type { ISyncTargetValidatorPort } from '../../../infrastructure/sync/TauriSyncTargetValidator';

describe('SyncApplicationService & Store localItems loading (Issue #53)', () => {
  it('applies reconciled remote items inside UnitOfWork via ISyncLocalStatePort', async () => {
    const syncRepo = new InMemorySyncRepository();
    const uow = new InMemoryUnitOfWork(new InProcessEventBus(), [syncRepo]);
    const cloud = new FakeCloudSyncProvider();
    const clock = new HybridLogicalClock('dev-local');

    const appliedCalls: Array<{ item: AppliedSyncItem; txId?: string | null }> = [];
    const localStatePort: ISyncLocalStatePort = {
      async applyRemoteItem(item, txId) {
        appliedCalls.push({ item, txId });
      },
      async loadLocalItems() {
        return new Map<string, SyncItemDescriptor>();
      },
    };

    const service = new SyncApplicationService(uow, syncRepo, cloud, clock, localStatePort);

    await cloud.pushPackage(
      'dev-remote',
      JSON.stringify({
        deviceId: 'dev-remote',
        items: [
          {
            entityType: 'disciplines',
            entityId: 'disc-remote-1',
            syncRevision: '01700000002000-0000-dev-remote',
            syncBaseRevision: null,
            syncContentHash: 'hash-remote-1',
            payloadJson: JSON.stringify({ id: 'disc-remote-1', name: 'Direito Penal' }),
          },
        ],
        tombstones: [
          {
            entityType: 'questions',
            entityId: 'q-old',
            deletedAt: '2026-01-01T00:00:00.000Z',
            deletedByDeviceId: 'dev-remote',
          },
        ],
      }),
    );

    const result = await service.pullAndReconcile('dev-local');

    expect(result.appliedCount).toBe(1);
    expect(result.conflictsCount).toBe(0);
    expect(appliedCalls).toHaveLength(1);
    expect(appliedCalls[0].item.entityType).toBe('disciplines');
    expect(appliedCalls[0].item.entityId).toBe('disc-remote-1');

    const tombstones = await syncRepo.listTombstones();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].entityId).toBe('q-old');
  });

  it('loads real localItems from repositories in createSupportingFlowsStore instead of empty Map', async () => {
    const cloud = new FakeCloudSyncProvider();
    const root = createTestingCompositionRoot({
      deviceId: 'dev-local',
      cloudSyncProvider: cloud,
    });

    const createdDiscipline = await root.knowledgeApp.createDiscipline({
      name: 'Direito Administrativo',
      description: 'Base local',
    });

    const pullSpy = vi.spyOn(root.syncApp, 'pullAndReconcile');

    let persistedConnection: SyncConnectionState = {
      providerId: 'local_folder',
      connected: true,
      targetLabel: 'C:\\SyncStudyApp',
      lastSyncedAt: null,
    };
    const syncStorage: SyncConnectionStoragePort = {
      load: () => persistedConnection,
      save: (next) => {
        persistedConnection = next;
      },
      clear: () => {
        persistedConnection = {
          providerId: null,
          connected: false,
          targetLabel: '',
          lastSyncedAt: null,
        };
      },
    };
    const validator: ISyncTargetValidatorPort = {
      validate: async () => ({ valid: true, normalizedTarget: 'C:\\SyncStudyApp' }),
    };

    const store = createSupportingFlowsStore(
      root,
      undefined,
      syncStorage,
      undefined,
      validator,
    );

    await store.getState().pullAndReconcile('dev-local');

    expect(pullSpy).toHaveBeenCalledTimes(1);
    const passedLocalItems = pullSpy.mock.calls[0][1];
    expect(passedLocalItems).toBeInstanceOf(Map);
    expect(passedLocalItems!.size).toBeGreaterThan(0);
    expect(passedLocalItems!.has(`disciplines:${createdDiscipline.id}`)).toBe(true);
  });

  it('reconciles remote tombstones (delete_local when local <= lastRevision, EditVsDelete when local > lastRevision)', async () => {
    const cloud = new FakeCloudSyncProvider();
    const root = createTestingCompositionRoot({ deviceId: 'dev-a', cloudSyncProvider: cloud });
    const deleteLocalMock = vi.fn().mockResolvedValue(undefined);
    const syncApp = new SyncApplicationService(
      root.uow,
      root.repositories.sync,
      cloud,
      root.clock,
      {
        applyRemoteItem: vi.fn().mockResolvedValue(undefined),
        deleteLocalItem: deleteLocalMock,
      },
    );

    await cloud.pushPackage(
      'dev-b',
      JSON.stringify({
        deviceId: 'dev-b',
        items: [],
        tombstones: [
          {
            entityType: 'questions',
            entityId: 'q-del',
            lastRevision: '01700000002000-0000-devB',
            deletedAt: '2026-12-09T10:00:00.000Z',
            deletedByDeviceId: 'dev-b',
          },
          {
            entityType: 'questions',
            entityId: 'q-evd',
            lastRevision: '01700000002000-0000-devB',
            deletedAt: '2026-12-09T10:00:00.000Z',
            deletedByDeviceId: 'dev-b',
          },
        ],
      }),
    );

    const localItems = new Map([
      [
        'questions:q-del',
        {
          entityType: 'questions',
          entityId: 'q-del',
          syncRevision: '01700000001500-0000-devA',
          syncBaseRevision: null,
          syncContentHash: 'h1',
          payloadJson: '{"id":"q-del"}',
        },
      ],
      [
        'questions:q-evd',
        {
          entityType: 'questions',
          entityId: 'q-evd',
          syncRevision: '01700000002500-0000-devA',
          syncBaseRevision: null,
          syncContentHash: 'h2',
          payloadJson: '{"id":"q-evd"}',
        },
      ],
    ]);

    const res = await syncApp.pullAndReconcile('dev-a', localItems);
    expect(res.deletedCount).toBe(1);
    expect(res.conflictsDetectedCount).toBe(1);
    expect(deleteLocalMock).toHaveBeenCalledWith('questions', 'q-del', expect.any(String));
    const conflicts = await root.repositories.sync.listPendingConflicts();
    expect(conflicts[0].conflictKind).toBe('edit_vs_delete');
  });

  it('buildOutboundPackage omits items superseded by tombstones (Y-06) and pending conflicts (Y-05)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-a' });
    await root.syncApp.recordTombstone('questions', 'q-tomb', 'dev-a', '01700000002000-0000-devA');
    await root.repositories.sync.recordConflict({
      id: 'c-1',
      entityType: 'disciplines',
      entityId: 'd-conf',
      conflictKind: 'concurrent_edit',
      localRevision: 'r1',
      remoteRevision: 'r2',
      localPayloadJson: '{}',
      remotePayloadJson: '{}',
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
    });

    const localItems = new Map([
      ['questions:q-tomb', { entityType: 'questions', entityId: 'q-tomb', syncRevision: '01700000001000-0000-devA', syncContentHash: 'h1', payloadJson: '{}' }],
      ['disciplines:d-conf', { entityType: 'disciplines', entityId: 'd-conf', syncRevision: '01700000001000-0000-devA', syncContentHash: 'h2', payloadJson: '{}' }],
      ['disciplines:d-ok', { entityType: 'disciplines', entityId: 'd-ok', syncRevision: '01700000001000-0000-devA', syncContentHash: 'h3', payloadJson: '{}' }],
    ]);

    const outbound = await root.syncApp.buildOutboundPackage('dev-a', localItems);
    expect(outbound.items.map((i) => i.entityId)).toEqual(['d-ok']);
    expect(outbound.tombstones).toHaveLength(1);
  });

  it('resolveAllConflicts(merge_all) resolves all pending conflicts in a single UnitOfWork (Y-08)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-a' });
    await root.repositories.sync.recordConflict({
      id: 'c-1',
      entityType: 'questions',
      entityId: 'q-1',
      conflictKind: 'concurrent_edit',
      localRevision: 'r1',
      remoteRevision: 'r2',
      localPayloadJson: JSON.stringify({ id: 'q-1', tags: ['a'] }),
      remotePayloadJson: JSON.stringify({ id: 'q-1', tags: ['b'] }),
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
    });

    const resolvedCount = await root.syncApp.resolveAllConflicts('merge_all');
    expect(resolvedCount).toBe(1);
    expect(await root.repositories.sync.listPendingConflicts()).toHaveLength(0);
  });

  it('Y-10: syncBidirectional retries on MANIFEST_ETAG_CONFLICT and runs gcOrphanBlobs after clean push', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-a' });
    const pullManifestPackage = vi.fn().mockResolvedValue({
      etag: 'etag-1',
      deviceId: 'dev-b',
      items: [],
      tombstones: [],
    });
    const pushManifestPackage = vi
      .fn()
      .mockRejectedValueOnce(new Error('MANIFEST_ETAG_CONFLICT: stale etag'))
      .mockResolvedValueOnce({ etag: 'etag-2' });
    const gcOrphanBlobs = vi.fn().mockResolvedValue({ removedCount: 1, retainedCount: 2 });

    const syncApp = new SyncApplicationService(
      root.uow,
      root.repositories.sync,
      {
        pushPackage: vi.fn(),
        pullLatestPackage: vi.fn(),
        pullManifestPackage,
        pushManifestPackage,
        gcOrphanBlobs,
      },
      root.clock,
    );

    await syncApp.syncBidirectional('dev-a', new Map());
    expect(pushManifestPackage).toHaveBeenCalledTimes(2);
    expect(gcOrphanBlobs).toHaveBeenCalledTimes(1);
  });
});
