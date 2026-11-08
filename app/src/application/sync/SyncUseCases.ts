import {
  ICloudSyncProviderPort,
  ISyncRepository,
} from '../../domain/sync/ISyncRepositories';
import {
  SyncEngineService,
  SyncItemDescriptor,
  Tombstone,
} from '../../domain/sync/SyncDomainModels';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';

export interface PullReconcileResult {
  appliedCount: number;
  conflictsCount: number;
  appliedItems: Array<{ entityType: string; entityId: string; payloadJson: string }>;
}

export class SyncApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly syncRepo: ISyncRepository,
    private readonly cloudSyncProvider: ICloudSyncProviderPort,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async pullAndReconcile(
    deviceId: string,
    localItems: Map<string, SyncItemDescriptor>,
  ): Promise<PullReconcileResult> {
    const rawPackage = await this.cloudSyncProvider.pullLatestPackage(deviceId);
    if (!rawPackage) {
      return { appliedCount: 0, conflictsCount: 0, appliedItems: [] };
    }

    const parsed = JSON.parse(rawPackage) as {
      deviceId: string;
      items?: SyncItemDescriptor[];
      tombstones?: Tombstone[];
    };

    let appliedCount = 0;
    let conflictsCount = 0;
    const appliedItems: Array<{ entityType: string; entityId: string; payloadJson: string }> = [];

    await this.uow.execute(async (txId) => {
      // 1. Process remote tombstones
      if (parsed.tombstones && Array.isArray(parsed.tombstones)) {
        for (const t of parsed.tombstones) {
          SyncEngineService.assertSyncableEntityType(t.entityType);
          await this.syncRepo.recordTombstone(t, txId);
        }
      }

      // 2. Process remote items
      if (parsed.items && Array.isArray(parsed.items)) {
        for (const remote of parsed.items) {
          SyncEngineService.assertSyncableEntityType(remote.entityType);

          const key = `${remote.entityType}:${remote.entityId}`;
          const local = localItems.get(key) ?? null;

          const decision = SyncEngineService.reconcileItem({
            entityType: remote.entityType,
            entityId: remote.entityId,
            local,
            remote,
          });

          if (decision.outcome === 'conflict_detected' && decision.conflict) {
            conflictsCount += 1;
            await this.syncRepo.recordConflict(decision.conflict, txId);
          } else if (decision.outcome === 'apply_remote') {
            appliedCount += 1;
            appliedItems.push({
              entityType: remote.entityType,
              entityId: remote.entityId,
              payloadJson: decision.appliedPayloadJson || remote.payloadJson,
            });
          }
        }
      }
    });

    return {
      appliedCount,
      conflictsCount,
      appliedItems,
    };
  }

  public async recordTombstone(
    entityType: string,
    entityId: string,
    deviceId: string,
  ): Promise<void> {
    SyncEngineService.assertSyncableEntityType(entityType);

    await this.uow.execute(async (txId) => {
      const tombstone: Tombstone = {
        entityType,
        entityId,
        deletedAt: new Date().toISOString(),
        deletedByDeviceId: deviceId,
      };
      await this.syncRepo.recordTombstone(tombstone, txId);
    });
  }

  public async resolveConflict(
    conflictId: string,
    resolvedPayloadJson: string,
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      await this.syncRepo.resolveConflict(conflictId, resolvedPayloadJson, txId);
    });
  }
}
