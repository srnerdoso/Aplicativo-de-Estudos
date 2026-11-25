import { BackupKind, BackupSnapshot } from './LifecycleDomainModels';

export interface BackupArchiveWriteInput {
  readonly id: string;
  readonly kind: BackupKind;
  readonly label?: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly serializedState: string;
  readonly sha256Checksum: string;
}

export interface BackupArchiveReadResult {
  readonly snapshot: BackupSnapshot;
  readonly serializedState: string;
  readonly computedSha256: string;
}

/**
 * Port for persisting and loading physical `.zip` backup archives on disk
 * with `manifest.json` and SHA-256 integrity verification (Issue #54 / DL-05 / L-08).
 */
export interface IBackupArchiveStoragePort {
  writeArchive(input: BackupArchiveWriteInput): Promise<BackupSnapshot>;
  listArchives(): Promise<BackupSnapshot[]>;
  readArchive(backupId: string): Promise<BackupArchiveReadResult | null>;
  deleteArchive(backupId: string): Promise<boolean>;
}
