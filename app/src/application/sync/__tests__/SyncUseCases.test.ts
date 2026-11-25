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
});
