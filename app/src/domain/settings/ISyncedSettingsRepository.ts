import { SyncedSettings } from './SyncedSettings';

export interface ISyncedSettingsRepository {
  save(settings: SyncedSettings, txId?: string | null): Promise<void>;
  findById(id?: string): Promise<SyncedSettings | null>;
}
