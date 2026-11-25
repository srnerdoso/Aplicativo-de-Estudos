import {
  BackupArchiveReadResult,
  BackupArchiveWriteInput,
  IBackupArchiveStoragePort,
} from '../../domain/lifecycle/IBackupArchiveStoragePort';
import { BackupSnapshot } from '../../domain/lifecycle/LifecycleDomainModels';

export type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

interface RustBackupSnapshotDto {
  id: string;
  kind: 'auto' | 'manual' | 'pre_restore';
  archivePath: string;
  sha256Checksum: string;
  schemaVersion: number;
  createdAt: string;
}

interface RustBackupReadResultDto {
  snapshot: RustBackupSnapshotDto;
  serializedState: string;
  computedSha256: string;
}

/**
 * Tauri IPC adapter that delegates physical `.zip` backup archive persistence
 * to the Rust backend (`app/src-tauri/src/backup/mod.rs`).
 */
export class TauriBackupArchiveAdapter implements IBackupArchiveStoragePort {
  constructor(private readonly invokeFn: TauriInvokeFn) {}

  public async writeArchive(input: BackupArchiveWriteInput): Promise<BackupSnapshot> {
    const dto = await this.invokeFn<RustBackupSnapshotDto>('backup_create_archive', {
      request: {
        id: input.id,
        kind: input.kind,
        label: input.label ?? null,
        schemaVersion: input.schemaVersion,
        createdAt: input.createdAt,
        serializedState: input.serializedState,
        sha256Checksum: input.sha256Checksum,
      },
    });
    return dto;
  }

  public async listArchives(): Promise<BackupSnapshot[]> {
    return this.invokeFn<RustBackupSnapshotDto[]>('backup_list_archives');
  }

  public async readArchive(backupId: string): Promise<BackupArchiveReadResult | null> {
    const result = await this.invokeFn<RustBackupReadResultDto | null>('backup_read_archive', {
      backupId,
    });
    return result;
  }

  public async deleteArchive(backupId: string): Promise<boolean> {
    return this.invokeFn<boolean>('backup_delete_archive', { backupId });
  }
}
