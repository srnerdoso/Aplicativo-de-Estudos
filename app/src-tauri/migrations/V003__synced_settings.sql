-- V002__synced_settings.sql
-- BC-08: SyncedSettings primary table (without modifying V001__initial_schema.sql)
CREATE TABLE IF NOT EXISTS synced_settings (
    id TEXT PRIMARY KEY NOT NULL,
    daily_target_minutes INTEGER NOT NULL DEFAULT 60,
    daily_question_goal INTEGER NOT NULL DEFAULT 20,
    auto_backup_frequency TEXT NOT NULL DEFAULT 'daily',
    trash_retention_days INTEGER NOT NULL DEFAULT 30,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
