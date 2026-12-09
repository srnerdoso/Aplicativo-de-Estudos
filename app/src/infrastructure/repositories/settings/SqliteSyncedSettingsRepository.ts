import { ISyncedSettingsRepository } from '../../../domain/settings/ISyncedSettingsRepository';
import {
  DEFAULT_WEAK_POINT_CONFIG,
  SyncedCorrectionTiming,
  SyncedSettings,
  WeakPointDetectionConfigDto,
} from '../../../domain/settings/SyncedSettings';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface SyncedSettingsRow {
  id: string;
  active_ai_provider_id?: string | null;
  global_ai_model_id?: string | null;
  default_correction_timing?: string | null;
  weak_point_config_json?: string | null;
  trash_retention_days: number;
  auto_sync_enabled?: number | boolean | null;
  rag_auto_index_enabled?: number | boolean | null;
  notifications_enabled?: number | boolean | null;
  daily_target_minutes: number;
  daily_question_goal: number;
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
        active_ai_provider_id,
        global_ai_model_id,
        default_correction_timing,
        weak_point_config_json,
        trash_retention_days,
        auto_sync_enabled,
        rag_auto_index_enabled,
        notifications_enabled,
        daily_target_minutes,
        daily_question_goal,
        sync_revision,
        sync_base_revision,
        sync_content_hash,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        active_ai_provider_id = excluded.active_ai_provider_id,
        global_ai_model_id = excluded.global_ai_model_id,
        default_correction_timing = excluded.default_correction_timing,
        weak_point_config_json = excluded.weak_point_config_json,
        trash_retention_days = excluded.trash_retention_days,
        auto_sync_enabled = excluded.auto_sync_enabled,
        rag_auto_index_enabled = excluded.rag_auto_index_enabled,
        notifications_enabled = excluded.notifications_enabled,
        daily_target_minutes = excluded.daily_target_minutes,
        daily_question_goal = excluded.daily_question_goal,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const params = [
      settings.id,
      settings.activeAiProviderId,
      settings.globalAiModelId,
      settings.defaultCorrectionTiming,
      JSON.stringify(settings.weakPointConfig),
      settings.trashRetentionDays,
      settings.autoSyncEnabled ? 1 : 0,
      settings.ragAutoIndexEnabled ? 1 : 0,
      settings.notificationsEnabled ? 1 : 0,
      settings.dailyTargetMinutes,
      settings.dailyQuestionGoal,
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

    let weakPointConfig: WeakPointDetectionConfigDto = { ...DEFAULT_WEAK_POINT_CONFIG };
    if (row.weak_point_config_json && row.weak_point_config_json.trim().length > 0) {
      try {
        weakPointConfig = JSON.parse(row.weak_point_config_json) as WeakPointDetectionConfigDto;
      } catch {
        weakPointConfig = { ...DEFAULT_WEAK_POINT_CONFIG };
      }
    }

    const correctionTiming: SyncedCorrectionTiming =
      row.default_correction_timing === 'after_each_question' ? 'after_each_question' : 'on_finish';

    return new SyncedSettings(row.id, {
      activeAiProviderId: row.active_ai_provider_id?.trim() || 'gemini',
      globalAiModelId: row.global_ai_model_id?.trim() || 'gemini-2.5-flash',
      defaultCorrectionTiming: correctionTiming,
      weakPointConfig,
      trashRetentionDays: row.trash_retention_days,
      autoSyncEnabled: row.auto_sync_enabled === undefined || row.auto_sync_enabled === null ? true : Boolean(row.auto_sync_enabled),
      ragAutoIndexEnabled: row.rag_auto_index_enabled === undefined || row.rag_auto_index_enabled === null ? true : Boolean(row.rag_auto_index_enabled),
      notificationsEnabled: row.notifications_enabled === undefined || row.notifications_enabled === null ? true : Boolean(row.notifications_enabled),
      dailyTargetMinutes: row.daily_target_minutes,
      dailyQuestionGoal: row.daily_question_goal,
      syncMetadata,
    });
  }
}
