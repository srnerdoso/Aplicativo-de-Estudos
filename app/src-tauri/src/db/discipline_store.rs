use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DisciplineRecord {
    pub id: String,
    pub name: String,
    pub status: String,
    pub trashed_at: Option<String>,
    pub trash_batch_id: Option<String>,
}

fn normalize_name(name: &str) -> String {
    name.trim().to_lowercase()
}

fn now_iso() -> String {
    Timestamp::now().to_string()
}

fn compute_content_hash(record: &DisciplineRecord) -> String {
    let payload = format!(
        "{}\x1f{}\x1f{}\x1f{}\x1f{}",
        record.id,
        record.name,
        record.status,
        record.trashed_at.as_deref().unwrap_or(""),
        record.trash_batch_id.as_deref().unwrap_or(""),
    );
    // Deterministic 64-bit FNV-1a hash encoded as lowercase hex.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in payload.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn validate_id(id: &str) -> Result<String, AppError> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_identifier("Identifier cannot be empty."));
    }
    Ok(trimmed.to_string())
}

fn validate_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::empty_node_name("Discipline name cannot be empty."));
    }
    Ok(trimmed.to_string())
}

fn validate_status(record: &DisciplineRecord) -> Result<(), AppError> {
    match record.status.as_str() {
        "active" => Ok(()),
        "trashed" => {
            if record
                .trashed_at
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .is_none()
            {
                return Err(AppError::invalid_trash_timestamp(
                    "Trash timestamp cannot be empty.",
                ));
            }
            if record
                .trash_batch_id
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .is_none()
            {
                return Err(AppError::invalid_identifier(
                    "Trash batch identifier cannot be empty.",
                ));
            }
            Ok(())
        }
        other => Err(AppError::invalid_lifecycle_transition(format!(
            "Unsupported discipline lifecycle status: {other}"
        ))),
    }
}

fn map_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<DisciplineRecord> {
    Ok(DisciplineRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        status: row.get(2)?,
        trashed_at: row.get(3)?,
        trash_batch_id: row.get(4)?,
    })
}

fn exists_active_in_conn(
    conn: &Connection,
    normalized_name: &str,
    exclude_id: Option<&str>,
) -> Result<bool, AppError> {
    let target = normalize_name(normalized_name);
    let mut stmt = conn.prepare(
        "SELECT id, name FROM disciplines WHERE lifecycle_status = 'active'",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    for row in rows {
        let (id, name) = row?;
        if let Some(excluded) = exclude_id
            && id == excluded
        {
            continue;
        }
        if normalize_name(&name) == target {
            return Ok(true);
        }
    }

    Ok(false)
}

fn upsert_record(conn: &Connection, record: &DisciplineRecord, updated_at: &str) -> Result<(), AppError> {
    let id = validate_id(&record.id)?;
    let name = validate_name(&record.name)?;
    validate_status(record)?;

    let sanitized = DisciplineRecord {
        id,
        name,
        status: record.status.clone(),
        trashed_at: if record.status == "trashed" {
            record.trashed_at.as_deref().map(|s| s.trim().to_string())
        } else {
            None
        },
        trash_batch_id: if record.status == "trashed" {
            record
                .trash_batch_id
                .as_deref()
                .map(|s| s.trim().to_string())
        } else {
            None
        },
    };

    if sanitized.status == "active"
        && exists_active_in_conn(conn, &sanitized.name, Some(&sanitized.id))?
    {
        return Err(AppError::duplicate_discipline_name(format!(
            "An active discipline named '{}' already exists.",
            sanitized.name
        )));
    }

    let next_revision = Uuid::new_v4().to_string();
    let content_hash = compute_content_hash(&sanitized);

    match conn.execute(
        "
        INSERT INTO disciplines (
            id,
            name,
            lifecycle_status,
            trashed_at,
            trash_batch_id,
            sync_revision,
            sync_base_revision,
            sync_content_hash,
            updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            lifecycle_status = excluded.lifecycle_status,
            trashed_at = excluded.trashed_at,
            trash_batch_id = excluded.trash_batch_id,
            sync_base_revision = disciplines.sync_revision,
            sync_revision = excluded.sync_revision,
            sync_content_hash = excluded.sync_content_hash,
            updated_at = excluded.updated_at
        ",
        params![
            sanitized.id,
            sanitized.name,
            sanitized.status,
            sanitized.trashed_at,
            sanitized.trash_batch_id,
            next_revision,
            content_hash,
            updated_at,
        ],
    ) {
        Ok(_) => Ok(()),
        Err(rusqlite::Error::SqliteFailure(err, _))
            if err.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(AppError::duplicate_discipline_name(format!(
                "An active discipline named '{}' already exists.",
                sanitized.name
            )))
        }
        Err(err) => Err(AppError::from(err)),
    }
}

pub fn list_disciplines(
    conn: &Connection,
    status: Option<&str>,
) -> Result<Vec<DisciplineRecord>, AppError> {
    match status {
        Some(filter) => {
            let mut stmt = conn.prepare(
                "SELECT id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM disciplines
                 WHERE lifecycle_status = ?1
                 ORDER BY LOWER(TRIM(name)) ASC, id ASC",
            )?;
            let records = stmt
                .query_map(params![filter], map_row)?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(records)
        }
        None => {
            let mut stmt = conn.prepare(
                "SELECT id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM disciplines
                 ORDER BY LOWER(TRIM(name)) ASC, id ASC",
            )?;
            let records = stmt
                .query_map([], map_row)?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(records)
        }
    }
}

pub fn find_discipline_by_id(
    conn: &Connection,
    id: &str,
) -> Result<Option<DisciplineRecord>, AppError> {
    let valid_id = validate_id(id)?;
    let record = conn
        .query_row(
            "SELECT id, name, lifecycle_status, trashed_at, trash_batch_id
             FROM disciplines
             WHERE id = ?1",
            params![valid_id],
            map_row,
        )
        .optional()?;
    Ok(record)
}

pub fn find_disciplines_by_trash_batch(
    conn: &Connection,
    batch_id: &str,
) -> Result<Vec<DisciplineRecord>, AppError> {
    let valid_batch_id = validate_id(batch_id)?;
    let mut stmt = conn.prepare(
        "SELECT id, name, lifecycle_status, trashed_at, trash_batch_id
         FROM disciplines
         WHERE trash_batch_id = ?1
         ORDER BY LOWER(TRIM(name)) ASC, id ASC",
    )?;
    let records = stmt
        .query_map(params![valid_batch_id], map_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(records)
}

pub fn exists_active_by_normalized_name(
    conn: &Connection,
    normalized_name: &str,
    exclude_id: Option<&str>,
) -> Result<bool, AppError> {
    exists_active_in_conn(conn, normalized_name, exclude_id)
}

pub fn save_disciplines_batch(
    conn: &mut Connection,
    records: &[DisciplineRecord],
) -> Result<(), AppError> {
    if records.is_empty() {
        return Ok(());
    }

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let updated_at = now_iso();
    for record in records {
        upsert_record(&tx, record, &updated_at)?;
    }
    tx.commit()?;
    Ok(())
}

pub fn create_discipline(
    conn: &mut Connection,
    id: Option<String>,
    name: &str,
) -> Result<DisciplineRecord, AppError> {
    let valid_name = validate_name(name)?;
    let valid_id = match id {
        Some(raw) => validate_id(&raw)?,
        None => Uuid::new_v4().to_string(),
    };

    let record = DisciplineRecord {
        id: valid_id,
        name: valid_name,
        status: "active".to_string(),
        trashed_at: None,
        trash_batch_id: None,
    };

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if find_discipline_by_id(&tx, &record.id)?.is_some() {
        return Err(AppError::invalid_identifier(format!(
            "A discipline with this identifier already exists: '{}'.",
            record.id
        )));
    }
    upsert_record(&tx, &record, &now_iso())?;
    tx.commit()?;
    Ok(record)
}

pub fn rename_discipline(
    conn: &mut Connection,
    id: &str,
    name: &str,
) -> Result<DisciplineRecord, AppError> {
    let valid_id = validate_id(id)?;
    let valid_name = validate_name(name)?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let existing = find_discipline_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::discipline_not_found(format!("Discipline '{valid_id}' was not found."))
    })?;

    if existing.status != "active" {
        return Err(AppError::discipline_not_active(
            "Only active disciplines can be renamed.",
        ));
    }

    let updated = DisciplineRecord {
        name: valid_name,
        ..existing
    };
    upsert_record(&tx, &updated, &now_iso())?;
    tx.commit()?;
    Ok(updated)
}

pub fn trash_discipline(
    conn: &mut Connection,
    id: &str,
    batch_id: Option<String>,
    trashed_at: Option<String>,
) -> Result<DisciplineRecord, AppError> {
    let valid_id = validate_id(id)?;
    let valid_batch_id = match batch_id {
        Some(raw) => validate_id(&raw)?,
        None => Uuid::new_v4().to_string(),
    };
    let valid_trashed_at = match trashed_at {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Err(AppError::invalid_trash_timestamp(
                    "Trash timestamp cannot be empty.",
                ));
            }
            trimmed.to_string()
        }
        None => now_iso(),
    };

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let existing = find_discipline_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::discipline_not_found(format!("Discipline '{valid_id}' was not found."))
    })?;

    if existing.status != "active" {
        return Err(AppError::invalid_lifecycle_transition(
            "Cannot move a non-active discipline to trash.",
        ));
    }

    let updated = DisciplineRecord {
        status: "trashed".to_string(),
        trashed_at: Some(valid_trashed_at),
        trash_batch_id: Some(valid_batch_id),
        ..existing
    };
    upsert_record(&tx, &updated, &now_iso())?;
    tx.commit()?;
    Ok(updated)
}

pub fn restore_discipline(
    conn: &mut Connection,
    id: &str,
) -> Result<Vec<DisciplineRecord>, AppError> {
    let valid_id = validate_id(id)?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let target = find_discipline_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::discipline_not_found(format!("Discipline '{valid_id}' was not found."))
    })?;

    if target.status != "trashed" {
        return Err(AppError::discipline_not_trashed(
            "Only trashed disciplines can be restored.",
        ));
    }

    let batch_id = target.trash_batch_id.clone().ok_or_else(|| {
        AppError::invalid_identifier("Trashed discipline is missing a trash batch identifier.")
    })?;

    let batch_items = find_disciplines_by_trash_batch(&tx, &batch_id)?;
    let mut restored_items = Vec::with_capacity(batch_items.len());
    let updated_at = now_iso();

    for item in batch_items {
        if item.status != "trashed" {
            continue;
        }
        if exists_active_in_conn(&tx, &item.name, Some(&item.id))? {
            return Err(AppError::duplicate_discipline_name(format!(
                "Cannot restore '{}': an active discipline with that name already exists.",
                item.name
            )));
        }
        let restored = DisciplineRecord {
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
            ..item
        };
        upsert_record(&tx, &restored, &updated_at)?;
        restored_items.push(restored);
    }

    tx.commit()?;
    Ok(restored_items)
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use crate::db::connection::open_connection;
    use crate::db::migrations::run_migrations;

    fn open_temp_db() -> (tempfile::TempDir, Connection) {
        let dir = tempdir().expect("create temp dir");
        let db_path = dir.path().join("nested").join("studyapp.db");
        let conn = open_connection(&db_path).expect("open sqlite connection");
        run_migrations(&conn).expect("run migrations");
        (dir, conn)
    }

    #[test]
    fn open_connection_applies_all_mandatory_pragmas() {
        let (_dir, conn) = open_temp_db();

        let journal_mode: String = conn
            .query_row("PRAGMA journal_mode;", [], |r| r.get(0))
            .expect("journal_mode");
        let synchronous: i64 = conn
            .query_row("PRAGMA synchronous;", [], |r| r.get(0))
            .expect("synchronous");
        let foreign_keys: i64 = conn
            .query_row("PRAGMA foreign_keys;", [], |r| r.get(0))
            .expect("foreign_keys");
        let busy_timeout: i64 = conn
            .query_row("PRAGMA busy_timeout;", [], |r| r.get(0))
            .expect("busy_timeout");
        let trusted_schema: i64 = conn
            .query_row("PRAGMA trusted_schema;", [], |r| r.get(0))
            .expect("trusted_schema");

        assert_eq!(journal_mode.to_lowercase(), "wal");
        assert_eq!(synchronous, 1); // NORMAL
        assert_eq!(foreign_keys, 1);
        assert_eq!(busy_timeout, 5000);
        assert_eq!(trusted_schema, 0);
    }

    #[test]
    fn run_migrations_is_idempotent() {
        let (_dir, conn) = open_temp_db();
        run_migrations(&conn).expect("second migration run should succeed");

        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'disciplines'",
                [],
                |r| r.get(0),
            )
            .expect("query table");
        assert_eq!(count, 1);
    }

    #[test]
    fn crud_lifecycle_works_end_to_end() {
        let (_dir, mut conn) = open_temp_db();

        let created = create_discipline(&mut conn, Some("disc-1".into()), "  Math  ")
            .expect("create discipline");
        assert_eq!(created.id, "disc-1");
        assert_eq!(created.name, "Math");
        assert_eq!(created.status, "active");

        let found = find_discipline_by_id(&conn, "disc-1")
            .expect("find by id")
            .expect("record exists");
        assert_eq!(found, created);

        let renamed = rename_discipline(&mut conn, "disc-1", "Mathematics")
            .expect("rename discipline");
        assert_eq!(renamed.name, "Mathematics");

        let trashed = trash_discipline(
            &mut conn,
            "disc-1",
            Some("batch-1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash discipline");
        assert_eq!(trashed.status, "trashed");
        assert_eq!(trashed.trash_batch_id.as_deref(), Some("batch-1"));

        let active_list = list_disciplines(&conn, Some("active")).expect("list active");
        assert!(active_list.is_empty());

        let restored = restore_discipline(&mut conn, "disc-1").expect("restore discipline");
        assert_eq!(restored.len(), 1);
        assert_eq!(restored[0].status, "active");
        assert!(restored[0].trashed_at.is_none());
        assert!(restored[0].trash_batch_id.is_none());
    }

    #[test]
    fn active_name_uniqueness_is_case_insensitive_including_unicode() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("disc-1".into()), "Ética")
            .expect("create first discipline");

        let dup_err = create_discipline(&mut conn, Some("disc-2".into()), "  ética  ")
            .expect_err("duplicate unicode active name must fail");
        assert_eq!(dup_err.code, "DUPLICATE_DISCIPLINE_NAME");

        assert!(
            exists_active_by_normalized_name(&conn, "ÉTICA", None)
                .expect("exists check")
        );
        assert!(
            !exists_active_by_normalized_name(&conn, "ÉTICA", Some("disc-1"))
                .expect("exists check excluding self")
        );

        // Once trashed, the same name can be reused by a new active discipline.
        trash_discipline(
            &mut conn,
            "disc-1",
            Some("batch-1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash first");

        create_discipline(&mut conn, Some("disc-2".into()), "ética")
            .expect("reuse name after trash");

        // Restoring the first discipline must now fail with DUPLICATE_DISCIPLINE_NAME.
        let restore_err = restore_discipline(&mut conn, "disc-1")
            .expect_err("restore conflict must fail");
        assert_eq!(restore_err.code, "DUPLICATE_DISCIPLINE_NAME");
    }

    #[test]
    fn batch_trash_restore_restores_all_members_sharing_batch_id() {
        let (_dir, mut conn) = open_temp_db();

        save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "d1".into(),
                    name: "Physics".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-shared".into()),
                },
                DisciplineRecord {
                    id: "d2".into(),
                    name: "Chemistry".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-shared".into()),
                },
            ],
        )
        .expect("save trashed batch");

        let in_batch = find_disciplines_by_trash_batch(&conn, "batch-shared")
            .expect("find by batch");
        assert_eq!(in_batch.len(), 2);

        let restored = restore_discipline(&mut conn, "d1").expect("restore batch");
        assert_eq!(restored.len(), 2);
        assert!(restored.iter().all(|r| r.status == "active"));
    }

    #[test]
    fn save_disciplines_batch_rolls_back_completely_on_failure() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("existing".into()), "History")
            .expect("create existing");

        let err = save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "new-ok".into(),
                    name: "Geography".into(),
                    status: "active".into(),
                    trashed_at: None,
                    trash_batch_id: None,
                },
                DisciplineRecord {
                    id: "new-dup".into(),
                    name: "history".into(),
                    status: "active".into(),
                    trashed_at: None,
                    trash_batch_id: None,
                },
            ],
        )
        .expect_err("batch with duplicate must fail");
        assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME");

        // First record in the failed batch must have been rolled back.
        let rolled_back = find_discipline_by_id(&conn, "new-ok").expect("query rolled back");
        assert!(rolled_back.is_none());
    }

    #[test]
    fn create_discipline_rejects_duplicate_id_without_mutating_existing_row() {
        let (_dir, mut conn) = open_temp_db();

        let original = create_discipline(&mut conn, Some("dup-id".into()), "Original")
            .expect("create original");

        let err = create_discipline(&mut conn, Some("dup-id".into()), "Overwrite Attempt")
            .expect_err("duplicate id must fail");
        assert_eq!(err.code, "INVALID_IDENTIFIER");

        let persisted = find_discipline_by_id(&conn, "dup-id")
            .expect("query existing")
            .expect("existing row must remain");
        assert_eq!(persisted, original);
    }

    #[test]
    fn upsert_tracks_sync_metadata_on_insert_and_update() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("sync-1".into()), "Initial Name")
            .expect("create discipline");

        let (rev1, base1, hash1, updated1): (String, Option<String>, String, String) = conn
            .query_row(
                "SELECT sync_revision, sync_base_revision, sync_content_hash, updated_at
                 FROM disciplines WHERE id = 'sync-1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .expect("read initial sync metadata");

        assert!(!rev1.is_empty());
        assert!(base1.is_none());
        assert!(!hash1.is_empty());
        assert!(!updated1.is_empty());

        rename_discipline(&mut conn, "sync-1", "Updated Name").expect("rename discipline");

        let (rev2, base2, hash2, updated2): (String, Option<String>, String, String) = conn
            .query_row(
                "SELECT sync_revision, sync_base_revision, sync_content_hash, updated_at
                 FROM disciplines WHERE id = 'sync-1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .expect("read updated sync metadata");

        assert_ne!(rev2, rev1);
        assert_eq!(base2.as_deref(), Some(rev1.as_str()));
        assert_ne!(hash2, hash1);
        assert!(!updated2.is_empty());
    }
}
