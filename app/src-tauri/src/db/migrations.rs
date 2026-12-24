use rusqlite::Connection;

use crate::error::AppError;

pub fn run_migrations(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS disciplines (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
            trashed_at TEXT,
            trash_batch_id TEXT,
            sync_revision TEXT NOT NULL,
            sync_base_revision TEXT,
            sync_content_hash TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_disciplines_active_name_unique
            ON disciplines (LOWER(TRIM(name)))
            WHERE lifecycle_status = 'active';

        CREATE INDEX IF NOT EXISTS idx_disciplines_trash_batch_id
            ON disciplines (trash_batch_id)
            WHERE trash_batch_id IS NOT NULL;
        ",
    )?;

    Ok(())
}
