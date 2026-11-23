import { BackupStatePayload, IBackupStatePort } from '../../domain/lifecycle/IBackupStatePort';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

export function serializeCanonicalState(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val instanceof Map) {
      const entries = Array.from(val.entries()).sort(([a], [b]) =>
        String(a).localeCompare(String(b)),
      );
      return { __type: 'Map', entries };
    }
    if (val instanceof Set) {
      const values = Array.from(val.values()).sort((a, b) =>
        String(a).localeCompare(String(b)),
      );
      return { __type: 'Set', values };
    }
    return val;
  });
}

export class InMemoryBackupStateAdapter implements IBackupStatePort {
  constructor(private readonly primaryRepositories: ReadonlyArray<SnapshotableRepository>) {}

  public async capturePrimaryState(): Promise<BackupStatePayload> {
    const snapshots = this.primaryRepositories.map((repo) => repo.createSnapshot());
    const serializedState = serializeCanonicalState(snapshots);
    return {
      serializedState,
      rawState: snapshots,
    };
  }

  public async restorePrimaryState(rawState: unknown): Promise<void> {
    if (!Array.isArray(rawState) || rawState.length !== this.primaryRepositories.length) {
      throw new Error('Invalid in-memory backup snapshot payload.');
    }
    for (let i = 0; i < this.primaryRepositories.length; i++) {
      this.primaryRepositories[i].restoreSnapshot(rawState[i]);
    }
  }
}
