-- V004__sync_contract_alignment.sql
-- Issue #68: Align BC-07 synchronization contract across SQLite schema.
-- Note: SqliteDbManager::apply_schema_alignment_migrations also enforces these
--       additions idempotently via PRAGMA table_info checks on pre-existing DBs.

CREATE TABLE IF NOT EXISTS synced_settings (
    id TEXT PRIMARY KEY DEFAULT 'synced_settings',
    active_ai_provider_id TEXT NOT NULL DEFAULT 'gemini',
    global_ai_model_id TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
    default_correction_timing TEXT NOT NULL DEFAULT 'on_finish',
    weak_point_config_json TEXT NOT NULL DEFAULT '{"errorRateWeight":0.5,"recencyWeight":0.3,"difficultyWeight":0.2,"minSampleSize":3}',
    trash_retention_days INTEGER NOT NULL DEFAULT 30,
    auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
    rag_auto_index_enabled INTEGER NOT NULL DEFAULT 1,
    notifications_enabled INTEGER NOT NULL DEFAULT 1,
    daily_target_minutes INTEGER NOT NULL DEFAULT 60,
    daily_question_goal INTEGER NOT NULL DEFAULT 20,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS derived_recovery_trackers (
    id TEXT PRIMARY KEY,
    node_kind TEXT NOT NULL,
    node_id TEXT NOT NULL,
    consecutive_correct_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
