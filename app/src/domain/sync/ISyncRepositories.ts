import { SyncConflict, SyncItemDescriptor, Tombstone } from './SyncDomainModels';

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

export interface AppliedSyncItem {
  readonly entityType: string;
  readonly entityId: string;
  readonly payloadJson: string;
}

export interface IMaterialFileCleanupPort {
  deleteMaterialFileIfUnreferenced(filePath: string): Promise<boolean>;
}

export interface ISyncLocalStatePort {
  applyRemoteItem(item: AppliedSyncItem, txId?: string | null): Promise<void>;
  loadLocalItems?(txId?: string | null): Promise<Map<string, SyncItemDescriptor>>;
  deleteLocalItem?(
    entityType: string,
    entityId: string,
    txId?: string | null,
  ): Promise<{ filePath?: string; contentSha256?: string } | void>;
  isMaterialShaReferenced?(
    contentSha256: string,
    excludeMaterialId?: string,
    txId?: string | null,
  ): Promise<boolean>;
}

export interface SyncManifestRemotePackage {
  readonly etag: string | null;
  readonly deviceId: string;
  readonly items: SyncItemDescriptor[];
  readonly tombstones: Tombstone[];
}

export interface ICloudSyncProviderPort {
  pushPackage(deviceId: string, packageData: string): Promise<void>;
  pullLatestPackage(deviceId: string): Promise<string | null>;
  pullManifestPackage?(deviceId: string): Promise<SyncManifestRemotePackage | null>;
  pushManifestPackage?(input: {
    deviceId: string;
    expectedEtag: string | null;
    items: SyncItemDescriptor[];
    tombstones: Tombstone[];
  }): Promise<{ etag: string }>;
  gcOrphanBlobs?(): Promise<{ removedCount: number; retainedCount: number }>;
}
