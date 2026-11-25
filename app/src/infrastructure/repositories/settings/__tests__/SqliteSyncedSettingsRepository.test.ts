import { describe, it, expect } from 'vitest';
import { SyncedSettings } from '../../../../domain/settings/SyncedSettings';
import { ISqliteConnection } from '../../ISqliteConnection';
import { SqliteSyncedSettingsRepository } from '../SqliteSyncedSettingsRepository';

class InMemorySyncedSettingsSqliteMock implements ISqliteConnection {
  private rows = new Map<string, Record<string, unknown>>();

  async execute(_sql: string, params: unknown[] = []): Promise<number> {
    const [
      id,
      daily_target_minutes,
      daily_question_goal,
      auto_backup_frequency,
      trash_retention_days,
      sync_revision,
      sync_base_revision,
      sync_content_hash,
      updated_at,
    ] = params;

    this.rows.set(String(id), {
      id,
      daily_target_minutes,
      daily_question_goal,
      auto_backup_frequency,
      trash_retention_days,
      sync_revision,
      sync_base_revision,
      sync_content_hash,
      updated_at,
    });
    return 1;
  }

  async query<T>(_sql: string, params: unknown[] = []): Promise<T[]> {
    const id = String(params[0] ?? 'synced_settings');
    const row = this.rows.get(id);
    return row ? ([row] as T[]) : [];
  }
}

describe('SqliteSyncedSettingsRepository', () => {
  it('saves and reconstitutes SyncedSettings preserving all fields and SyncMetadata', async () => {
    const conn = new InMemorySyncedSettingsSqliteMock();
    const repo = new SqliteSyncedSettingsRepository(conn);

    expect(await repo.findById()).toBeNull();

    const settings = SyncedSettings.createDefault('synced_settings', 'hlc-1', 'hash-1');
    await repo.save(settings);

    const loaded = await repo.findById('synced_settings');
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe('synced_settings');
    expect(loaded!.dailyTargetMinutes).toBe(60);
    expect(loaded!.dailyQuestionGoal).toBe(20);
    expect(loaded!.autoBackupFrequency).toBe('daily');
    expect(loaded!.trashRetentionDays).toBe(30);
    expect(loaded!.syncMetadata.syncRevision).toBe('hlc-1');
    expect(loaded!.syncMetadata.syncContentHash).toBe('hash-1');

    loaded!.updateSettings(
      { dailyTargetMinutes: 90, dailyQuestionGoal: 35, trashRetentionDays: 60 },
      'hlc-2',
      'hash-2'
    );
    await repo.save(loaded!);

    const updated = await repo.findById('synced_settings');
    expect(updated!.dailyTargetMinutes).toBe(90);
    expect(updated!.dailyQuestionGoal).toBe(35);
    expect(updated!.trashRetentionDays).toBe(60);
    expect(updated!.syncMetadata.syncRevision).toBe('hlc-2');
    expect(updated!.syncMetadata.syncBaseRevision).toBe('hlc-1');
  });
});
