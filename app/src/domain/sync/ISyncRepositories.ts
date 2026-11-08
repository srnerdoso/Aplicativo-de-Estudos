import { SyncConflict, Tombstone } from './SyncDomainModels';

export interface ISyncRepository {
  recordTombstone(tombstone: Tombstone, txId?: string | null): Promise<void>;
  listTombstones(since?: string, txId?: string | null): Promise<Tombstone[]>;
  recordConflict(conflict: SyncConflict, txId?: string | null): Promise<void>;
  listPendingConflicts(txId?: string | null): Promise<SyncConflict[]>;
  findConflictById(conflictId: string, txId?: string | null): Promise<SyncConflict | null>;
  resolveConflict(
    conflictId: string,
    resolvedPayloadJson: string,
    txId?: string | null,
  ): Promise<void>;
}

export interface ICloudSyncProviderPort {
  pushPackage(deviceId: string, packageData: string): Promise<void>;
  pullLatestPackage(deviceId: string): Promise<string | null>;
}
