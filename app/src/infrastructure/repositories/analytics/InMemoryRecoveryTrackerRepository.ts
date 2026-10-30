import { IRecoveryTrackerRepository } from '../../../domain/analytics/IRecoveryTrackerRepository';
import { RecoveryTracker } from '../../../domain/analytics/RecoveryTracker';
import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';

export class InMemoryRecoveryTrackerRepository
  implements IRecoveryTrackerRepository, SnapshotableRepository
{
  private items = new Map<string, RecoveryTracker>();

  private cloneTracker(t: RecoveryTracker): RecoveryTracker {
    return t.clone();
  }

  public createSnapshot(): unknown {
    const snapshotMap = new Map<string, RecoveryTracker>();
    for (const [id, t] of this.items.entries()) {
      snapshotMap.set(id, this.cloneTracker(t));
    }
    return snapshotMap;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, RecoveryTracker>;
    const restoredMap = new Map<string, RecoveryTracker>();
    for (const [id, t] of data.entries()) {
      restoredMap.set(id, this.cloneTracker(t));
    }
    this.items = restoredMap;
  }

  public async save(tracker: RecoveryTracker, _txId?: string | null): Promise<void> {
    this.items.set(tracker.nodeRefId, this.cloneTracker(tracker));
  }

  public async findByNodeRefId(
    nodeRefId: string,
    _txId?: string | null
  ): Promise<RecoveryTracker | null> {
    const t = this.items.get(nodeRefId);
    return t ? this.cloneTracker(t) : null;
  }

  public async listAll(_txId?: string | null): Promise<RecoveryTracker[]> {
    return Array.from(this.items.values()).map((t) => this.cloneTracker(t));
  }

  public async clearAll(_txId?: string | null): Promise<void> {
    this.items.clear();
  }
}
