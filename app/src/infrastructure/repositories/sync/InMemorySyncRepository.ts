import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';
import {
  ICloudSyncProviderPort,
  ISyncRepository,
} from '../../../domain/sync/ISyncRepositories';
import { SyncConflict, Tombstone } from '../../../domain/sync/SyncDomainModels';

export class InMemorySyncRepository implements ISyncRepository, SnapshotableRepository {
  private tombstones: Map<string, Tombstone> = new Map();
  private conflicts: Map<string, SyncConflict> = new Map();

  createSnapshot(): unknown {
    const tCopy = new Map<string, Tombstone>();
    for (const [k, v] of this.tombstones.entries()) {
      tCopy.set(k, { ...v });
    }
    const cCopy = new Map<string, SyncConflict>();
    for (const [k, v] of this.conflicts.entries()) {
      cCopy.set(k, { ...v });
    }
    return { tombstones: tCopy, conflicts: cCopy };
  }

  restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as {
      tombstones: Map<string, Tombstone>;
      conflicts: Map<string, SyncConflict>;
    };
    const tCopy = new Map<string, Tombstone>();
    for (const [k, v] of data.tombstones.entries()) {
      tCopy.set(k, { ...v });
    }
    const cCopy = new Map<string, SyncConflict>();
    for (const [k, v] of data.conflicts.entries()) {
      cCopy.set(k, { ...v });
    }
    this.tombstones = tCopy;
    this.conflicts = cCopy;
  }

  async recordTombstone(tombstone: Tombstone): Promise<void> {
    const key = `${tombstone.entityType}:${tombstone.entityId}`;
    this.tombstones.set(key, { ...tombstone });
  }

  async listTombstones(since?: string): Promise<Tombstone[]> {
    return [...this.tombstones.values()].filter((t) => !since || t.deletedAt >= since);
  }

  async recordConflict(conflict: SyncConflict): Promise<void> {
    this.conflicts.set(conflict.id, { ...conflict });
  }

  async listPendingConflicts(): Promise<SyncConflict[]> {
    return [...this.conflicts.values()].filter((c) => !c.resolvedAt);
  }

  async findConflictById(conflictId: string): Promise<SyncConflict | null> {
    const c = this.conflicts.get(conflictId);
    return c ? { ...c } : null;
  }

  async resolveConflict(
    conflictId: string,
    resolvedPayloadJson: string,
  ): Promise<void> {
    const c = this.conflicts.get(conflictId);
    if (!c) return;
    this.conflicts.set(conflictId, {
      ...c,
      resolvedAt: new Date().toISOString(),
      localPayloadJson: resolvedPayloadJson,
    });
  }
}

export class FakeCloudSyncProvider implements ICloudSyncProviderPort {
  private remotePackages: Map<string, string> = new Map();

  async pushPackage(deviceId: string, packageData: string): Promise<void> {
    this.remotePackages.set(deviceId, packageData);
  }

  async pullLatestPackage(deviceId: string): Promise<string | null> {
    for (const [id, pkg] of this.remotePackages.entries()) {
      if (id !== deviceId) {
        return pkg;
      }
    }
    return null;
  }
}
