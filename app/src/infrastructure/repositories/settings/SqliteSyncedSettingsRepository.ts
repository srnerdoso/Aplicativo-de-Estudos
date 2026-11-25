import { ISyncedSettingsRepository } from '../../../domain/settings/ISyncedSettingsRepository';
import { SyncedSettings } from '../../../domain/settings/SyncedSettings';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface SyncedSettingsRow {
  id: string;
  daily_target_minutes: number;
  daily_question_goal: number;
  auto_backup_frequency: string;
  trash_retention_days: number;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  updated_at: string;
}

export class SqliteSyncedSettingsRepository implements ISyncedSettingsRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(settings: SyncedSettings, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO synced_settings (
        id,
        daily_target_minutes,
        daily_question_goal,
        auto_backup_frequency,
        trash_retention_days,
        sync_revision,
        sync_base_revision,
        sync_content_hash,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        daily_target_minutes = excluded.daily_target_minutes,
        daily_question_goal = excluded.daily_question_goal,
        auto_backup_frequency = excluded.auto_backup_frequency,
        trash_retention_days = excluded.trash_retention_days,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const params = [
      settings.id,
      settings.dailyTargetMinutes,
      settings.dailyQuestionGoal,
      settings.autoBackupFrequency,
      settings.trashRetentionDays,
      settings.syncMetadata.syncRevision,
      settings.syncMetadata.syncBaseRevision,
      settings.syncMetadata.syncContentHash,
      settings.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async findById(id: string = 'synced_settings'): Promise<SyncedSettings | null> {
    const rows = await this.connection.query<SyncedSettingsRow>(
      'SELECT * FROM synced_settings WHERE id = ? LIMIT 1',
      [id]
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  private mapRowToEntity(row: SyncedSettingsRow): SyncedSettings {
    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    return new SyncedSettings(row.id, {
      dailyTargetMinutes: row.daily_target_minutes,
      dailyQuestionGoal: row.daily_question_goal,
      autoBackupFrequency: row.auto_backup_frequency,
      trashRetentionDays: row.trash_retention_days,
      syncMetadata,
    });
  }
}
