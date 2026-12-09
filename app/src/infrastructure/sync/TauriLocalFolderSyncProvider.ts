import { invoke } from '@tauri-apps/api/core';
import {
  ICloudSyncProviderPort,
  IMaterialFileCleanupPort,
  SyncManifestRemotePackage,
} from '../../domain/sync/ISyncRepositories';
import { SyncItemDescriptor, Tombstone } from '../../domain/sync/SyncDomainModels';

export interface TauriLocalFolderSyncProviderOptions {
  readonly getTargetFolder: () => string | null;
}

interface RustPullResponse {
  exists: boolean;
  etag?: string | null;
  deviceId?: string | null;
  items: Array<{
    entityType: string;
    entityId: string;
    syncRevision: string;
    syncBaseRevision?: string | null;
    syncContentHash: string;
    payloadJson: string;
  }>;
  tombstones: Array<{
    entityType: string;
    entityId: string;
    lastRevision: string;
    deletedAt: string;
    deletedByDeviceId: string;
  }>;
}

interface RustPushResponse {
  etag: string;
}

export class TauriLocalFolderSyncProvider implements ICloudSyncProviderPort {
  constructor(private readonly options: TauriLocalFolderSyncProviderOptions) {}

  private requireFolder(): string {
    const folder = this.options.getTargetFolder()?.trim();
    if (!folder) {
      throw new Error('Local sync folder is not configured.');
    }
    return folder;
  }

  public async pullLatestPackage(deviceId: string): Promise<string | null> {
    const pkg = await this.pullManifestPackage(deviceId);
    if (!pkg) return null;
    return JSON.stringify({
      deviceId: pkg.deviceId,
      items: pkg.items,
      tombstones: pkg.tombstones,
    });
  }

  public async pushPackage(deviceId: string, packageData: string): Promise<void> {
    const parsed = JSON.parse(packageData) as {
      items?: SyncItemDescriptor[];
      tombstones?: Tombstone[];
    };
    const current = await this.pullManifestPackage(deviceId);
    await this.pushManifestPackage({
      deviceId,
      expectedEtag: current?.etag ?? null,
      items: parsed.items ?? [],
      tombstones: parsed.tombstones ?? [],
    });
  }

  public async pullManifestPackage(_deviceId: string): Promise<SyncManifestRemotePackage | null> {
    const folderPath = this.requireFolder();
    const res = await invoke<RustPullResponse>('sync_local_folder_pull', { folderPath });
    if (!res.exists) return null;

    return {
      etag: res.etag ?? null,
      deviceId: res.deviceId ?? 'remote',
      items: res.items.map((i) => ({
        entityType: i.entityType,
        entityId: i.entityId,
        syncRevision: i.syncRevision,
        syncBaseRevision: i.syncBaseRevision ?? null,
        syncContentHash: i.syncContentHash,
        payloadJson: i.payloadJson,
      })),
      tombstones: res.tombstones.map((t) => ({
        entityType: t.entityType,
        entityId: t.entityId,
        lastRevision: t.lastRevision,
        deletedAt: t.deletedAt,
        deletedByDeviceId: t.deletedByDeviceId,
      })),
    };
  }

  public async pushManifestPackage(input: {
    deviceId: string;
    expectedEtag: string | null;
    items: SyncItemDescriptor[];
    tombstones: Tombstone[];
  }): Promise<{ etag: string }> {
    const folderPath = this.requireFolder();
    const res = await invoke<RustPushResponse>('sync_local_folder_push', {
      request: {
        folderPath,
        deviceId: input.deviceId,
        expectedEtag: input.expectedEtag,
        items: input.items.map((i) => {
          let materialFilePath: string | null = null;
          let materialContentSha256: string | null = null;
          let materialFormat: string | null = null;
          if (i.entityType === 'study_materials') {
            try {
              const parsed = JSON.parse(i.payloadJson) as Record<string, unknown>;
              materialFilePath = typeof parsed.file_path === 'string' ? parsed.file_path : null;
              materialContentSha256 = typeof parsed.content_sha256 === 'string' ? parsed.content_sha256 : null;
              materialFormat = typeof parsed.format === 'string' ? parsed.format : null;
            } catch {
              // ignore malformed JSON
            }
          }
          return {
            entityType: i.entityType,
            entityId: i.entityId,
            syncRevision: i.syncRevision,
            syncBaseRevision: i.syncBaseRevision ?? null,
            syncContentHash: i.syncContentHash,
            payloadJson: i.payloadJson,
            materialFilePath,
            materialContentSha256,
            materialFormat,
          };
        }),
        tombstones: input.tombstones.map((t) => ({
          entityType: t.entityType,
          entityId: t.entityId,
          lastRevision: t.lastRevision,
          deletedAt: t.deletedAt,
          deletedByDeviceId: t.deletedByDeviceId,
        })),
      },
    });
    return { etag: res.etag };
  }

  public async gcOrphanBlobs(): Promise<{ removedCount: number; retainedCount: number }> {
    const folderPath = this.requireFolder();
    return invoke<{ removedCount: number; retainedCount: number }>('sync_local_folder_gc_blobs', {
      folderPath,
    });
  }
}

export class TauriMaterialFileCleanupAdapter implements IMaterialFileCleanupPort {
  public async deleteMaterialFileIfUnreferenced(filePath: string): Promise<boolean> {
    return invoke<boolean>('sync_delete_material_file', { filePath });
  }
}
