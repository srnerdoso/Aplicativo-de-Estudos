import {
  AppliedSyncItem,
  ICloudSyncProviderPort,
  IMaterialFileCleanupPort,
  ISyncLocalStatePort,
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
  conflictsDetectedCount: number;
  deletedCount: number;
  appliedItems: AppliedSyncItem[];
  syncedMaterialIds: string[];
}

export interface SyncServiceOptions {
  readonly materialFileCleanup?: IMaterialFileCleanupPort;
  readonly onMaterialDeleted?: (materialId: string) => Promise<void>;
  readonly onSyncFailed?: (error: Error) => void;
}

function asLocalStatePort(
  explicitPort: ISyncLocalStatePort | undefined,
  syncRepo: ISyncRepository,
): ISyncLocalStatePort | null {
  if (explicitPort) return explicitPort;
  const candidate = syncRepo as Partial<ISyncLocalStatePort>;
  if (typeof candidate.applyRemoteItem === 'function') {
    return candidate as ISyncLocalStatePort;
  }
  return null;
}

function markMaterialPendingIndexing(payloadJson: string): string {
  try {
    const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
    if ('indexing_status' in parsed || !('indexingStatus' in parsed)) {
      parsed.indexing_status = 'pending';
    }
    if ('indexingStatus' in parsed) {
      parsed.indexingStatus = 'pending';
    }
    return JSON.stringify(parsed);
  } catch {
    return payloadJson;
  }
}

export class SyncApplicationService {
  private readonly localStatePort: ISyncLocalStatePort | null;
  private lastKnownEtag: string | null = null;

  constructor(
    private readonly uow: IUnitOfWork,
    private readonly syncRepo: ISyncRepository,
    private readonly cloudSyncProvider: ICloudSyncProviderPort,
    public readonly clock: HybridLogicalClock,
    localStatePort?: ISyncLocalStatePort,
    private readonly options: SyncServiceOptions = {},
  ) {
    this.localStatePort = asLocalStatePort(localStatePort, syncRepo);
  }

  public async loadLocalItems(): Promise<Map<string, SyncItemDescriptor>> {
    if (this.localStatePort && typeof this.localStatePort.loadLocalItems === 'function') {
      return this.localStatePort.loadLocalItems();
    }
    return new Map<string, SyncItemDescriptor>();
  }

  public async pullAndReconcile(
    deviceId: string,
    localItems?: Map<string, SyncItemDescriptor>,
  ): Promise<PullReconcileResult> {
    try {
      let parsed: {
        deviceId: string;
        items?: SyncItemDescriptor[];
        tombstones?: Tombstone[];
      } | null = null;

      if (typeof this.cloudSyncProvider.pullManifestPackage === 'function') {
        const manifestPkg = await this.cloudSyncProvider.pullManifestPackage(deviceId);
        if (manifestPkg) {
          this.lastKnownEtag = manifestPkg.etag;
          parsed = {
            deviceId: manifestPkg.deviceId,
            items: manifestPkg.items,
            tombstones: manifestPkg.tombstones,
          };
        }
      } else {
        const rawPackage = await this.cloudSyncProvider.pullLatestPackage(deviceId);
        if (rawPackage) {
          parsed = JSON.parse(rawPackage) as {
            deviceId: string;
            items?: SyncItemDescriptor[];
            tombstones?: Tombstone[];
          };
        }
      }

      if (!parsed) {
        return {
          appliedCount: 0,
          conflictsCount: 0,
          conflictsDetectedCount: 0,
          deletedCount: 0,
          appliedItems: [],
          syncedMaterialIds: [],
        };
      }

      const resolvedLocalItems = localItems ?? (await this.loadLocalItems());

      let appliedCount = 0;
      let conflictsCount = 0;
      let deletedCount = 0;
      const appliedItems: AppliedSyncItem[] = [];
      const syncedMaterialIds: string[] = [];
      const deletedMaterialsToCleanup: Array<{ id: string; filePath?: string; contentSha256?: string }> = [];

      await this.uow.execute(async (txId) => {
        // 1. Process remote tombstones (Y-06 / DY-02)
        if (parsed!.tombstones && Array.isArray(parsed!.tombstones)) {
          for (const t of parsed!.tombstones) {
            SyncEngineService.assertSyncableEntityType(t.entityType);
            await this.syncRepo.recordTombstone(t, txId);

            const key = `${t.entityType}:${t.entityId}`;
            const local = resolvedLocalItems.get(key) ?? null;
            const decision = SyncEngineService.reconcileTombstone({ local, tombstone: t });

            if (decision.outcome === 'delete_local') {
              if (this.localStatePort && typeof this.localStatePort.deleteLocalItem === 'function') {
                const deletedInfo = await this.localStatePort.deleteLocalItem(t.entityType, t.entityId, txId);
                if (t.entityType === 'study_materials') {
                  deletedMaterialsToCleanup.push({
                    id: t.entityId,
                    filePath: deletedInfo?.filePath,
                    contentSha256: deletedInfo?.contentSha256,
                  });
                }
              }
              resolvedLocalItems.delete(key);
              deletedCount += 1;
            } else if (decision.outcome === 'conflict_detected' && decision.conflict) {
              conflictsCount += 1;
              await this.syncRepo.recordConflict(decision.conflict, txId);
            }
          }
        }

        // 2. Process remote items
        if (parsed!.items && Array.isArray(parsed!.items)) {
          for (const remote of parsed!.items) {
            SyncEngineService.assertSyncableEntityType(remote.entityType);

            const key = `${remote.entityType}:${remote.entityId}`;
            const local = resolvedLocalItems.get(key) ?? null;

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
              let payloadJson = decision.appliedPayloadJson || remote.payloadJson;
              if (remote.entityType === 'skills') {
                payloadJson = SyncEngineService.sanitizeSyncedSkillPayload(payloadJson);
              } else if (remote.entityType === 'study_materials') {
                payloadJson = markMaterialPendingIndexing(payloadJson);
                syncedMaterialIds.push(remote.entityId);
              }

              const appliedItem: AppliedSyncItem = {
                entityType: remote.entityType,
                entityId: remote.entityId,
                payloadJson,
              };
              if (this.localStatePort) {
                await this.localStatePort.applyRemoteItem(appliedItem, txId);
              }
              appliedCount += 1;
              appliedItems.push(appliedItem);
            }
          }
        }
      });

      // Post-commit cleanup for deleted study_materials (DM-01)
      for (const mat of deletedMaterialsToCleanup) {
        if (this.options.onMaterialDeleted) {
          await this.options.onMaterialDeleted(mat.id);
        }
        if (mat.filePath && this.options.materialFileCleanup) {
          let stillReferenced = false;
          if (mat.contentSha256 && this.localStatePort?.isMaterialShaReferenced) {
            stillReferenced = await this.localStatePort.isMaterialShaReferenced(mat.contentSha256, mat.id);
          }
          if (!stillReferenced) {
            await this.options.materialFileCleanup.deleteMaterialFileIfUnreferenced(mat.filePath);
          }
        }
      }

      return {
        appliedCount,
        conflictsCount,
        conflictsDetectedCount: conflictsCount,
        deletedCount,
        appliedItems,
        syncedMaterialIds,
      };
    } catch (error) {
      this.notifySyncFailure(error);
      throw error;
    }
  }

  public async buildOutboundPackage(
    _deviceId: string,
    localItems: Map<string, SyncItemDescriptor>,
  ): Promise<{ items: SyncItemDescriptor[]; tombstones: Tombstone[] }> {
    const tombstones = await this.syncRepo.listTombstones();
    const pendingConflicts = await this.syncRepo.listPendingConflicts();

    const tombstoneMap = new Map<string, Tombstone>();
    for (const t of tombstones) {
      tombstoneMap.set(`${t.entityType}:${t.entityId}`, t);
    }

    const conflictedKeys = new Set<string>(
      pendingConflicts.map((c) => `${c.entityType}:${c.entityId}`),
    );

    const items: SyncItemDescriptor[] = [];
    for (const item of localItems.values()) {
      SyncEngineService.assertSyncableEntityType(item.entityType);
      const key = `${item.entityType}:${item.entityId}`;
      if (conflictedKeys.has(key)) {
        continue; // Y-05: pending conflicts block push of that entity only
      }
      const tomb = tombstoneMap.get(key);
      if (tomb && item.syncRevision <= tomb.lastRevision) {
        continue; // Y-06: never re-push entity superseded by tombstone
      }
      items.push(item);
    }

    return { items, tombstones };
  }

  public async syncBidirectional(
    deviceId: string,
    localItems?: Map<string, SyncItemDescriptor>,
  ): Promise<PullReconcileResult & { pushedItemsCount: number; pushedTombstonesCount: number }> {
    const MAX_ETAG_RETRIES = 3;
    try {
      for (let attempt = 1; attempt <= MAX_ETAG_RETRIES; attempt++) {
        const pullResult = await this.pullAndReconcile(deviceId, localItems);
        const refreshedLocalItems = localItems ?? (await this.loadLocalItems());
        const outbound = await this.buildOutboundPackage(deviceId, refreshedLocalItems);

        if (typeof this.cloudSyncProvider.pushManifestPackage === 'function') {
          try {
            const pushRes = await this.cloudSyncProvider.pushManifestPackage({
              deviceId,
              expectedEtag: this.lastKnownEtag,
              items: outbound.items,
              tombstones: outbound.tombstones,
            });
            this.lastKnownEtag = pushRes.etag;
            if (typeof this.cloudSyncProvider.gcOrphanBlobs === 'function') {
              await this.cloudSyncProvider.gcOrphanBlobs();
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('MANIFEST_ETAG_CONFLICT') && attempt < MAX_ETAG_RETRIES) {
              continue;
            }
            throw err;
          }
        } else {
          await this.cloudSyncProvider.pushPackage(
            deviceId,
            JSON.stringify({
              deviceId,
              items: outbound.items,
              tombstones: outbound.tombstones,
            }),
          );
        }

        return {
          ...pullResult,
          pushedItemsCount: outbound.items.length,
          pushedTombstonesCount: outbound.tombstones.length,
        };
      }
      throw new Error('MANIFEST_ETAG_CONFLICT: exceeded max retries');
    } catch (error) {
      this.notifySyncFailure(error);
      throw error;
    }
  }

  public async recordTombstone(
    entityType: string,
    entityId: string,
    deviceId: string,
    lastRevision?: string,
  ): Promise<void> {
    SyncEngineService.assertSyncableEntityType(entityType);

    await this.uow.execute(async (txId) => {
      const tombstone: Tombstone = {
        entityType,
        entityId,
        lastRevision: lastRevision ?? this.clock.now().toString(),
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
      const conflict = await this.syncRepo.findConflictById(conflictId, txId);
      await this.syncRepo.resolveConflict(conflictId, resolvedPayloadJson, txId);
      if (conflict && this.localStatePort) {
        if (
          conflict.conflictKind === 'edit_vs_delete' &&
          resolvedPayloadJson === conflict.remotePayloadJson &&
          typeof this.localStatePort.deleteLocalItem === 'function'
        ) {
          await this.localStatePort.deleteLocalItem(conflict.entityType, conflict.entityId, txId);
        } else {
          await this.localStatePort.applyRemoteItem(
            {
              entityType: conflict.entityType,
              entityId: conflict.entityId,
              payloadJson: resolvedPayloadJson,
            },
            txId,
          );
        }
      }
    });
  }

  public async resolveAllConflicts(
    strategy: 'replace_all_local' | 'replace_all_remote' | 'merge_all',
    existingSiblingNamesByType: Readonly<Record<string, ReadonlyArray<string>>> = {},
  ): Promise<number> {
    let resolvedCount = 0;
    await this.uow.execute(async (txId) => {
      const pending = await this.syncRepo.listPendingConflicts(txId);
      for (const conflict of pending) {
        let resolvedPayloadJson = conflict.localPayloadJson;
        if (strategy === 'replace_all_remote') {
          resolvedPayloadJson = conflict.remotePayloadJson;
        } else if (strategy === 'merge_all') {
          resolvedPayloadJson = SyncEngineService.mergeConflictPayloads(
            conflict,
            existingSiblingNamesByType[conflict.entityType] ?? [],
          );
        }
        await this.syncRepo.resolveConflict(conflict.id, resolvedPayloadJson, txId);
        if (this.localStatePort) {
          if (
            conflict.conflictKind === 'edit_vs_delete' &&
            strategy === 'replace_all_remote' &&
            typeof this.localStatePort.deleteLocalItem === 'function'
          ) {
            await this.localStatePort.deleteLocalItem(conflict.entityType, conflict.entityId, txId);
          } else {
            await this.localStatePort.applyRemoteItem(
              {
                entityType: conflict.entityType,
                entityId: conflict.entityId,
                payloadJson: resolvedPayloadJson,
              },
              txId,
            );
          }
        }
        resolvedCount += 1;
      }
    });
    return resolvedCount;
  }

  private notifySyncFailure(error: unknown): void {
    const err = error instanceof Error ? error : new Error(String(error));
    try {
      const uowWithEvents = this.uow as unknown as {
        addDomainEvents?: (events: Array<Record<string, unknown>>) => void;
      };
      if (typeof uowWithEvents.addDomainEvents === 'function') {
        uowWithEvents.addDomainEvents([
          {
            eventId: `evt-sync-failed-${Date.now()}`,
            eventName: 'SyncFailedNotice',
            aggregateId: 'sync_session',
            occurredAt: new Date().toISOString(),
            payload: { message: err.message },
          },
        ]);
      }
    } catch {
      // Ignore if outside an active UnitOfWork transaction so original error propagates
    }
    if (this.options.onSyncFailed) {
      this.options.onSyncFailed(err);
    }
  }
}
