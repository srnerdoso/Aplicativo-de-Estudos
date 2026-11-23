export interface BackupStatePayload {
  /** Deterministic canonical serialization of the captured primary state for SHA-256 integrity */
  readonly serializedState: string;
  /** Opaque primary state snapshot used to restore repositories/tables integrally */
  readonly rawState: unknown;
}

/**
 * Port for capturing and restoring the complete primary state of the application
 * (BC-06 / DL-05 / L-08 / L-10: excludes credentials and derived local indexes).
 */
export interface IBackupStatePort {
  capturePrimaryState(): Promise<BackupStatePayload>;
  restorePrimaryState(rawState: unknown): Promise<void>;
}
