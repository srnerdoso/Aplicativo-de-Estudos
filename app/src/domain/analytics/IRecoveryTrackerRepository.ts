import { RecoveryTracker } from './RecoveryTracker';

export interface IRecoveryTrackerRepository {
  save(tracker: RecoveryTracker, txId?: string | null): Promise<void>;
  findByNodeRefId(nodeRefId: string, txId?: string | null): Promise<RecoveryTracker | null>;
  listAll(txId?: string | null): Promise<RecoveryTracker[]>;
  clearAll(txId?: string | null): Promise<void>;
}
