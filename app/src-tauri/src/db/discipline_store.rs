use std::collections::HashSet;

use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use unicode_general_category::{get_general_category, GeneralCategory};
use unicode_normalization::UnicodeNormalization;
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

const MAX_NODE_NAME_LEN: usize = 120;

fn is_invisible_or_format(c: char) -> bool {
    c == '\u{2800}' || get_general_category(c) == GeneralCategory::Format
}

fn sanitize_name(name: &str) -> String {
    name.trim()
        .nfc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub(crate) fn normalize_name(name: &str) -> String {
    sanitize_name(name).to_lowercase()
}

fn now_iso() -> String {
    Timestamp::now().to_string()
}

pub(crate) fn compute_content_hash(record: &DisciplineRecord) -> String {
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

pub(crate) fn validate_name(name: &str) -> Result<String, AppError> {
    if name.chars().any(|c| c.is_control() || is_invisible_or_format(c)) {
        return Err(AppError::invalid_node_name(
            "Discipline name contains invalid control or invisible characters.",
        ));
    }

    let collapsed = sanitize_name(name);
    if collapsed.is_empty() {
        return Err(AppError::empty_node_name("Discipline name cannot be empty."));
    }

    if collapsed.chars().count() > MAX_NODE_NAME_LEN {
        return Err(AppError::node_name_too_long(
            "Discipline name cannot exceed 120 characters.",
        ));
    }

    Ok(collapsed)
}

pub(crate) fn validate_trash_timestamp(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_trash_timestamp(
            "Trash timestamp cannot be empty.",
        ));
    }

    // Reject RFC 9557 annotations and comma decimal separators.
    if trimmed.contains('[') || trimmed.contains(']') || trimmed.contains(',') {
        return Err(AppError::invalid_trash_timestamp(format!(
            "Invalid trash timestamp: '{trimmed}'."
        )));
    }

    let bytes = trimmed.as_bytes();
    // Require YYYY-MM-DDT...HH:MM:SS(.frac)?(Z|[+-]HH:MM)
    if bytes.len() < 20
        || !bytes[0..4].iter().all(u8::is_ascii_digit)
        || bytes[4] != b'-'
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || bytes[7] != b'-'
        || !bytes[8..10].iter().all(u8::is_ascii_digit)
        || bytes[10] != b'T'
        || !bytes[11..13].iter().all(u8::is_ascii_digit)
        || bytes[13] != b':'
        || !bytes[14..16].iter().all(u8::is_ascii_digit)
        || bytes[16] != b':'
        || !bytes[17..19].iter().all(u8::is_ascii_digit)
    {
        return Err(AppError::invalid_trash_timestamp(format!(
            "Invalid trash timestamp: '{trimmed}'."
        )));
    }

    // Reject leap second (:60).
    let seconds = (bytes[17] - b'0') * 10 + (bytes[18] - b'0');
    if seconds > 59 {
        return Err(AppError::invalid_trash_timestamp(format!(
            "Invalid trash timestamp: '{trimmed}'."
        )));
    }

    // Validate timezone suffix ('Z' or '[+-]HH:MM') after optional fractional seconds.
    let mut tz_start = 19;
    if bytes[tz_start] == b'.' {
        tz_start += 1;
        let frac_start = tz_start;
        while tz_start < bytes.len() && bytes[tz_start].is_ascii_digit() {
            tz_start += 1;
        }
        if tz_start == frac_start {
            return Err(AppError::invalid_trash_timestamp(format!(
                "Invalid trash timestamp: '{trimmed}'."
            )));
        }
    }

    let tz = &bytes[tz_start..];
    let has_valid_tz = tz == b"Z"
        || (tz.len() == 6
            && (tz[0] == b'+' || tz[0] == b'-')
            && tz[1..3].iter().all(u8::is_ascii_digit)
            && tz[3] == b':'
            && tz[4..6].iter().all(u8::is_ascii_digit));
    if !has_valid_tz {
        return Err(AppError::invalid_trash_timestamp(format!(
            "Invalid trash timestamp: '{trimmed}'."
        )));
    }

    trimmed.parse::<Timestamp>().map_err(|_| {
        AppError::invalid_trash_timestamp(format!("Invalid trash timestamp: '{trimmed}'."))
    })?;

    Ok(trimmed.to_string())
}

fn validate_status(record: &DisciplineRecord) -> Result<(), AppError> {
    match record.status.as_str() {
        "active" => Ok(()),
        "trashed" => {
            match record.trashed_at.as_deref() {
                Some(raw) => {
                    validate_trash_timestamp(raw)?;
                }
                None => {
                    return Err(AppError::invalid_trash_timestamp(
                        "Trash timestamp cannot be empty.",
                    ));
                }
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
        Some(filter @ ("active" | "trashed")) => {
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
        Some(other) => Err(AppError::invalid_lifecycle_transition(format!(
            "Unsupported discipline lifecycle status: '{other}'."
        ))),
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

    if existing.name == valid_name {
        return Ok(existing);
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
        Some(raw) => validate_trash_timestamp(&raw)?,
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
    let trashed_items: Vec<DisciplineRecord> = batch_items
        .into_iter()
        .filter(|item| item.status == "trashed")
        .collect();

    let mut seen_names = HashSet::with_capacity(trashed_items.len());
    for item in &trashed_items {
        let norm = normalize_name(&item.name);
        if !seen_names.insert(norm) {
            return Err(AppError::duplicate_discipline_name(format!(
                "Cannot restore '{}': duplicate name within the same trash batch.",
                item.name
            )));
        }
        if exists_active_in_conn(&tx, &item.name, Some(&item.id))? {
            return Err(AppError::duplicate_discipline_name(format!(
                "Cannot restore '{}': an active discipline with that name already exists.",
                item.name
            )));
        }
    }

    let mut restored_items = Vec::with_capacity(trashed_items.len());
    let updated_at = now_iso();

    for item in trashed_items {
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
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('disciplines', 'subjects')",
                [],
                |r| r.get(0),
            )
            .expect("query tables");
        assert_eq!(count, 2);

        let subject_indexes: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_subjects_active_name_unique', 'idx_subjects_discipline_id', 'idx_subjects_trash_batch_id')",
                [],
                |r| r.get(0),
            )
            .expect("query subject indexes");
        assert_eq!(subject_indexes, 3);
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

    fn read_sync_metadata(conn: &Connection, id: &str) -> (String, Option<String>, String, String) {
        conn.query_row(
            "SELECT sync_revision, sync_base_revision, sync_content_hash, updated_at
             FROM disciplines WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .expect("read sync metadata")
    }

    #[test]
    fn create_discipline_rejects_control_characters_as_invalid_node_name() {
        let (_dir, mut conn) = open_temp_db();

        for bad in [
            "Math\n",
            "\nMath",
            "Ma\nth",
            "Math\t",
            "\tMath",
            "Ma\tth",
            "Math\r",
            "\rMath",
            "Ma\rth",
        ] {
            let err = create_discipline(&mut conn, None, bad)
                .expect_err("control char must be rejected");
            assert_eq!(err.code, "INVALID_NODE_NAME", "input: {bad:?}");
        }
    }

    #[test]
    fn create_discipline_rejects_invisible_and_format_characters_as_invalid_node_name() {
        let (_dir, mut conn) = open_temp_db();

        for ch in [
            '\u{200B}', '\u{200F}', '\u{202E}', '\u{2060}', '\u{FEFF}', '\u{00AD}', '\u{2800}',
        ] {
            for bad in [
                ch.to_string(),
                format!("{ch}Math"),
                format!("Math{ch}"),
                format!("Ma{ch}th"),
            ] {
                let err = create_discipline(&mut conn, None, &bad)
                    .expect_err("invisible/format char must be rejected");
                assert_eq!(err.code, "INVALID_NODE_NAME", "input: {bad:?}");
            }
        }
    }

    #[test]
    fn create_discipline_rejects_empty_and_ascii_whitespace_as_empty_node_name() {
        let (_dir, mut conn) = open_temp_db();

        for bad in ["", "   "] {
            let err = create_discipline(&mut conn, None, bad)
                .expect_err("empty name must be rejected");
            assert_eq!(err.code, "EMPTY_NODE_NAME", "input: {bad:?}");
        }
    }

    #[test]
    fn create_discipline_accepts_120_chars_after_nfc_and_rejects_121() {
        let (_dir, mut conn) = open_temp_db();

        let nfd_120 = "e\u{0301}".repeat(120);
        let created = create_discipline(&mut conn, Some("max-120".into()), &nfd_120)
            .expect("120 chars after NFC must succeed");
        assert_eq!(created.name, "é".repeat(120));
        assert_eq!(created.name.chars().count(), 120);

        let too_long_121 = "a".repeat(121);
        let err = create_discipline(&mut conn, Some("max-121".into()), &too_long_121)
            .expect_err("121 chars must be rejected");
        assert_eq!(err.code, "NODE_NAME_TOO_LONG");
    }

    #[test]
    fn create_discipline_collapses_internal_whitespace_and_detects_duplicates() {
        let (_dir, mut conn) = open_temp_db();

        let created = create_discipline(&mut conn, Some("law-1".into()), "Direito   Civil")
            .expect("create with multiple spaces");
        assert_eq!(created.name, "Direito Civil");

        let persisted = find_discipline_by_id(&conn, "law-1")
            .expect("query")
            .expect("exists");
        assert_eq!(persisted.name, "Direito Civil");

        for dup in ["Direito Civil", "  direito    civil  "] {
            let err = create_discipline(&mut conn, None, dup)
                .expect_err("duplicate after whitespace collapse must fail");
            assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME", "dup: {dup:?}");
        }

        assert!(
            exists_active_by_normalized_name(&conn, "  direito    civil  ", None)
                .expect("exists check")
        );
    }

    #[test]
    fn create_discipline_rejects_nfc_and_nfd_duplicates_but_keeps_accents_distinct() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("math-1".into()), "Matemática")
            .expect("create NFC discipline");

        for dup in ["Matema\u{0301}tica", "MATEMA\u{0301}TICA"] {
            let err = create_discipline(&mut conn, None, dup)
                .expect_err("NFD duplicate must fail");
            assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME", "dup: {dup:?}");
        }

        let unaccented = create_discipline(&mut conn, Some("math-2".into()), "Matematica")
            .expect("unaccented variant must remain distinct");
        assert_eq!(unaccented.name, "Matematica");
    }

    #[test]
    fn list_disciplines_rejects_invalid_status_filters() {
        let (_dir, conn) = open_temp_db();

        for invalid in ["deleted", "", "ACTIVE"] {
            let err = list_disciplines(&conn, Some(invalid))
                .expect_err("invalid status filter must fail");
            assert_eq!(
                err.code, "INVALID_LIFECYCLE_TRANSITION",
                "status: {invalid:?}"
            );
        }
    }

    #[test]
    fn list_disciplines_is_pure_read_without_mutating_sync_metadata() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("a1".into()), "Active One").expect("create active");
        create_discipline(&mut conn, Some("t1".into()), "Trashed One").expect("create trashed");
        trash_discipline(
            &mut conn,
            "t1",
            Some("b1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash");

        let meta_a_before = read_sync_metadata(&conn, "a1");
        let meta_t_before = read_sync_metadata(&conn, "t1");

        assert_eq!(list_disciplines(&conn, Some("active")).unwrap().len(), 1);
        assert_eq!(list_disciplines(&conn, Some("trashed")).unwrap().len(), 1);
        assert_eq!(list_disciplines(&conn, None).unwrap().len(), 2);

        assert_eq!(read_sync_metadata(&conn, "a1"), meta_a_before);
        assert_eq!(read_sync_metadata(&conn, "t1"), meta_t_before);
    }

    #[test]
    fn rename_discipline_is_noop_when_sanitized_name_is_identical() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("phy-1".into()), "Física").expect("create");
        let meta_phy = read_sync_metadata(&conn, "phy-1");

        for same in ["  Física  ", "Fi\u{0301}sica"] {
            let res = rename_discipline(&mut conn, "phy-1", same).expect("noop rename");
            assert_eq!(res.name, "Física");
            assert_eq!(read_sync_metadata(&conn, "phy-1"), meta_phy);
        }

        create_discipline(&mut conn, Some("law-1".into()), "Direito Civil").expect("create law");
        let meta_law = read_sync_metadata(&conn, "law-1");
        let res = rename_discipline(&mut conn, "law-1", "Direito   Civil").expect("noop rename");
        assert_eq!(res.name, "Direito Civil");
        assert_eq!(read_sync_metadata(&conn, "law-1"), meta_law);
    }

    #[test]
    fn rename_discipline_case_only_change_persists_and_rotates_sync_metadata() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("calc-1".into()), "Calculus").expect("create");
        let (rev1, _, hash1, _) = read_sync_metadata(&conn, "calc-1");

        let renamed = rename_discipline(&mut conn, "calc-1", "calculus").expect("case rename");
        assert_eq!(renamed.name, "calculus");

        let (rev2, base2, hash2, updated2) = read_sync_metadata(&conn, "calc-1");
        assert_ne!(rev2, rev1);
        assert_eq!(base2.as_deref(), Some(rev1.as_str()));
        assert_ne!(hash2, hash1);
        assert!(!updated2.is_empty());
    }

    #[test]
    fn rename_discipline_allows_name_of_trashed_discipline() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "Old Name").expect("create d1");
        trash_discipline(
            &mut conn,
            "d1",
            Some("b1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash d1");
        create_discipline(&mut conn, Some("d2".into()), "Other Name").expect("create d2");

        let renamed = rename_discipline(&mut conn, "d2", "Old Name").expect("rename to trashed");
        assert_eq!(renamed.name, "Old Name");
    }

    #[test]
    fn rename_discipline_rejects_nfc_nfd_and_collapsed_whitespace_conflicts() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "Matemática").expect("create d1");
        create_discipline(&mut conn, Some("d2".into()), "Direito Civil").expect("create d2");
        create_discipline(&mut conn, Some("target".into()), "Target").expect("create target");
        let meta_before = read_sync_metadata(&conn, "target");

        for conflicting in ["Matema\u{0301}tica", "Direito   Civil"] {
            let err = rename_discipline(&mut conn, "target", conflicting)
                .expect_err("conflict must fail");
            assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME");
            assert_eq!(read_sync_metadata(&conn, "target"), meta_before);
            assert_eq!(
                find_discipline_by_id(&conn, "target")
                    .unwrap()
                    .unwrap()
                    .name,
                "Target"
            );
        }
    }

    #[test]
    fn rename_discipline_rejects_invalid_control_invisible_and_overlong_names() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("target".into()), "Valid").expect("create target");
        let meta_before = read_sync_metadata(&conn, "target");

        let err_ctrl =
            rename_discipline(&mut conn, "target", "Bad\nName").expect_err("control char");
        assert_eq!(err_ctrl.code, "INVALID_NODE_NAME");

        let err_inv =
            rename_discipline(&mut conn, "target", "Bad\u{200B}Name").expect_err("invisible char");
        assert_eq!(err_inv.code, "INVALID_NODE_NAME");

        let err_long =
            rename_discipline(&mut conn, "target", &"a".repeat(121)).expect_err("too long");
        assert_eq!(err_long.code, "NODE_NAME_TOO_LONG");

        assert_eq!(read_sync_metadata(&conn, "target"), meta_before);
    }

    #[test]
    fn rename_discipline_rejects_missing_empty_id_and_trashed_status() {
        let (_dir, mut conn) = open_temp_db();

        assert_eq!(
            rename_discipline(&mut conn, "", "Name").unwrap_err().code,
            "INVALID_IDENTIFIER"
        );
        assert_eq!(
            rename_discipline(&mut conn, "missing", "Name")
                .unwrap_err()
                .code,
            "DISCIPLINE_NOT_FOUND"
        );

        create_discipline(&mut conn, Some("t1".into()), "Trashed").expect("create");
        trash_discipline(
            &mut conn,
            "t1",
            Some("b1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash");

        assert_eq!(
            rename_discipline(&mut conn, "t1", "New Name")
                .unwrap_err()
                .code,
            "DISCIPLINE_NOT_ACTIVE"
        );
    }

    #[test]
    fn trash_discipline_allows_duplicate_names_with_distinct_ids_in_trash() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "Physics").expect("create d1");
        let t1 = trash_discipline(
            &mut conn,
            "d1",
            Some("batch-1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash d1");

        create_discipline(&mut conn, Some("d2".into()), "Physics").expect("create d2");
        let t2 = trash_discipline(
            &mut conn,
            "d2",
            Some("batch-2".into()),
            Some("2026-01-02T00:00:00Z".into()),
        )
        .expect("trash d2");

        assert_eq!(t1.status, "trashed");
        assert_eq!(t2.status, "trashed");
        assert_eq!(t1.trash_batch_id.as_deref(), Some("batch-1"));
        assert_eq!(t2.trash_batch_id.as_deref(), Some("batch-2"));
        assert_eq!(t1.trashed_at.as_deref(), Some("2026-01-01T00:00:00Z"));
        assert_eq!(t2.trashed_at.as_deref(), Some("2026-01-02T00:00:00Z"));
        assert_eq!(list_disciplines(&conn, Some("trashed")).unwrap().len(), 2);
    }

    #[test]
    fn trash_discipline_rejects_already_trashed_without_mutating_metadata() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "History").expect("create");
        trash_discipline(
            &mut conn,
            "d1",
            Some("batch-orig".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("first trash");
        let meta_before = read_sync_metadata(&conn, "d1");

        let err = trash_discipline(
            &mut conn,
            "d1",
            Some("batch-new".into()),
            Some("2026-02-01T00:00:00Z".into()),
        )
        .expect_err("double trash must fail");
        assert_eq!(err.code, "INVALID_LIFECYCLE_TRANSITION");

        let record = find_discipline_by_id(&conn, "d1").unwrap().unwrap();
        assert_eq!(record.trash_batch_id.as_deref(), Some("batch-orig"));
        assert_eq!(record.trashed_at.as_deref(), Some("2026-01-01T00:00:00Z"));
        assert_eq!(read_sync_metadata(&conn, "d1"), meta_before);
    }

    #[test]
    fn trash_discipline_rejects_invalid_iso8601_timestamps() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "Geo").expect("create d1");
        for bad_ts in [
            "",
            "   ",
            "not-a-date",
            "2026-01-01",
            "2026-01-01T10:00:00",
            "2026-01-01 10:00:00Z",
            "2026-01-01T00:00:00,123Z",
            "2026-12-31T23:59:60Z",
            "2026-02-30T00:00:00Z",
            "2026-01-01T00:00:00Z[UTC]",
        ] {
            let err = trash_discipline(&mut conn, "d1", Some("b1".into()), Some(bad_ts.into()))
                .expect_err("invalid timestamp must fail");
            assert_eq!(err.code, "INVALID_TRASH_TIMESTAMP", "ts: {bad_ts:?}");
        }

        let ok_utc = trash_discipline(
            &mut conn,
            "d1",
            Some("b-utc".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("valid UTC timestamp");
        assert_eq!(ok_utc.trashed_at.as_deref(), Some("2026-01-01T00:00:00Z"));

        create_discipline(&mut conn, Some("d2".into()), "Bio").expect("create d2");
        let ok_offset = trash_discipline(
            &mut conn,
            "d2",
            Some("b-off".into()),
            Some("2026-01-01T10:30:00.123-03:00".into()),
        )
        .expect("valid offset timestamp");
        assert_eq!(
            ok_offset.trashed_at.as_deref(),
            Some("2026-01-01T10:30:00.123-03:00")
        );
    }

    #[test]
    fn trash_discipline_rejects_missing_id_and_empty_batch_id() {
        let (_dir, mut conn) = open_temp_db();

        assert_eq!(
            trash_discipline(&mut conn, "missing", None, None)
                .unwrap_err()
                .code,
            "DISCIPLINE_NOT_FOUND"
        );

        create_discipline(&mut conn, Some("d1".into()), "Art").expect("create");
        assert_eq!(
            trash_discipline(&mut conn, "d1", Some("   ".into()), None)
                .unwrap_err()
                .code,
            "INVALID_IDENTIFIER"
        );
    }

    #[test]
    fn trash_discipline_rotates_sync_metadata() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("d1".into()), "Music").expect("create");
        conn.execute(
            "UPDATE disciplines SET updated_at = '2020-01-01T00:00:00Z' WHERE id = 'd1'",
            [],
        )
        .expect("seed old updated_at");
        let (rev1, _, hash1, updated1) = read_sync_metadata(&conn, "d1");
        assert_eq!(updated1, "2020-01-01T00:00:00Z");

        trash_discipline(
            &mut conn,
            "d1",
            Some("b1".into()),
            Some("2026-01-01T00:00:00Z".into()),
        )
        .expect("trash");

        let (rev2, base2, hash2, updated2) = read_sync_metadata(&conn, "d1");
        assert_eq!(base2.as_deref(), Some(rev1.as_str()));
        assert_ne!(rev2, rev1);
        assert_ne!(hash2, hash1);
        assert_ne!(updated2, updated1);
        assert!(updated2.as_str() > updated1.as_str());
    }

    #[test]
    fn save_disciplines_batch_rolls_back_on_invalid_trashed_timestamp() {
        let (_dir, mut conn) = open_temp_db();

        let err = save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "valid-item".into(),
                    name: "Valid Item".into(),
                    status: "active".into(),
                    trashed_at: None,
                    trash_batch_id: None,
                },
                DisciplineRecord {
                    id: "bad-trashed".into(),
                    name: "Bad Trashed".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01".into()),
                    trash_batch_id: Some("b1".into()),
                },
            ],
        )
        .expect_err("invalid trashed timestamp in batch must fail");
        assert_eq!(err.code, "INVALID_TRASH_TIMESTAMP");
        assert!(find_discipline_by_id(&conn, "valid-item").unwrap().is_none());
        assert!(find_discipline_by_id(&conn, "bad-trashed").unwrap().is_none());
    }

    #[test]
    fn restore_discipline_rejects_empty_missing_and_active_targets() {
        let (_dir, mut conn) = open_temp_db();

        assert_eq!(
            restore_discipline(&mut conn, "").unwrap_err().code,
            "INVALID_IDENTIFIER"
        );
        assert_eq!(
            restore_discipline(&mut conn, "missing").unwrap_err().code,
            "DISCIPLINE_NOT_FOUND"
        );

        create_discipline(&mut conn, Some("a1".into()), "Active").expect("create");
        assert_eq!(
            restore_discipline(&mut conn, "a1").unwrap_err().code,
            "DISCIPLINE_NOT_TRASHED"
        );
    }

    #[test]
    fn restore_discipline_rolls_back_entire_batch_on_nfc_nfd_active_conflict() {
        let (_dir, mut conn) = open_temp_db();

        create_discipline(&mut conn, Some("active-math".into()), "Matemática")
            .expect("create active NFC");
        save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "b-phys".into(),
                    name: "Physics".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-conflict".into()),
                },
                DisciplineRecord {
                    id: "b-math".into(),
                    name: "Matema\u{0301}tica".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-conflict".into()),
                },
            ],
        )
        .expect("seed batch");

        let meta_phys = read_sync_metadata(&conn, "b-phys");
        let meta_math = read_sync_metadata(&conn, "b-math");

        let err = restore_discipline(&mut conn, "b-phys")
            .expect_err("batch restore with NFC/NFD conflict must fail");
        assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME");

        assert_eq!(
            find_discipline_by_id(&conn, "b-phys")
                .unwrap()
                .unwrap()
                .status,
            "trashed"
        );
        assert_eq!(
            find_discipline_by_id(&conn, "b-math")
                .unwrap()
                .unwrap()
                .status,
            "trashed"
        );
        assert_eq!(read_sync_metadata(&conn, "b-phys"), meta_phys);
        assert_eq!(read_sync_metadata(&conn, "b-math"), meta_math);
    }

    #[test]
    fn restore_discipline_rolls_back_entire_batch_on_intra_batch_name_conflict() {
        let (_dir, mut conn) = open_temp_db();

        save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "intra-1".into(),
                    name: "Matemática".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-intra".into()),
                },
                DisciplineRecord {
                    id: "intra-2".into(),
                    name: "matema\u{0301}tica".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-intra".into()),
                },
            ],
        )
        .expect("seed intra-batch conflict");

        let meta_1 = read_sync_metadata(&conn, "intra-1");
        let meta_2 = read_sync_metadata(&conn, "intra-2");

        let err = restore_discipline(&mut conn, "intra-1")
            .expect_err("intra-batch conflict must fail");
        assert_eq!(err.code, "DUPLICATE_DISCIPLINE_NAME");

        assert_eq!(
            find_discipline_by_id(&conn, "intra-1")
                .unwrap()
                .unwrap()
                .status,
            "trashed"
        );
        assert_eq!(
            find_discipline_by_id(&conn, "intra-2")
                .unwrap()
                .unwrap()
                .status,
            "trashed"
        );
        assert_eq!(read_sync_metadata(&conn, "intra-1"), meta_1);
        assert_eq!(read_sync_metadata(&conn, "intra-2"), meta_2);
    }

    #[test]
    fn restore_discipline_does_not_affect_other_batches_and_rotates_sync_metadata() {
        let (_dir, mut conn) = open_temp_db();

        save_disciplines_batch(
            &mut conn,
            &[
                DisciplineRecord {
                    id: "t1".into(),
                    name: "Batch A One".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-a".into()),
                },
                DisciplineRecord {
                    id: "t2".into(),
                    name: "Batch A Two".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-01T10:00:00Z".into()),
                    trash_batch_id: Some("batch-a".into()),
                },
                DisciplineRecord {
                    id: "other".into(),
                    name: "Batch B One".into(),
                    status: "trashed".into(),
                    trashed_at: Some("2026-01-02T10:00:00Z".into()),
                    trash_batch_id: Some("batch-b".into()),
                },
            ],
        )
        .expect("seed batches");

        conn.execute(
            "UPDATE disciplines SET updated_at = '2020-01-01T00:00:00Z' WHERE id IN ('t1', 't2')",
            [],
        )
        .expect("seed old updated_at");

        let (rev_t1_before, _, hash_t1_before, updated_t1_before) = read_sync_metadata(&conn, "t1");
        let (rev_t2_before, _, hash_t2_before, updated_t2_before) = read_sync_metadata(&conn, "t2");
        assert_eq!(updated_t1_before, "2020-01-01T00:00:00Z");
        assert_eq!(updated_t2_before, "2020-01-01T00:00:00Z");
        let meta_other_before = read_sync_metadata(&conn, "other");

        let restored = restore_discipline(&mut conn, "t1").expect("restore batch A");
        assert_eq!(restored.len(), 2);

        let (rev_t1_after, base_t1_after, hash_t1_after, updated_t1_after) =
            read_sync_metadata(&conn, "t1");
        assert_eq!(base_t1_after.as_deref(), Some(rev_t1_before.as_str()));
        assert_ne!(rev_t1_after, rev_t1_before);
        assert_ne!(hash_t1_after, hash_t1_before);
        assert_ne!(updated_t1_after, updated_t1_before);
        assert!(updated_t1_after.as_str() > updated_t1_before.as_str());

        let (rev_t2_after, base_t2_after, hash_t2_after, updated_t2_after) =
            read_sync_metadata(&conn, "t2");
        assert_eq!(base_t2_after.as_deref(), Some(rev_t2_before.as_str()));
        assert_ne!(rev_t2_after, rev_t2_before);
        assert_ne!(hash_t2_after, hash_t2_before);
        assert_ne!(updated_t2_after, updated_t2_before);
        assert!(updated_t2_after.as_str() > updated_t2_before.as_str());

        assert_eq!(
            find_discipline_by_id(&conn, "other")
                .unwrap()
                .unwrap()
                .status,
            "trashed"
        );
        assert_eq!(read_sync_metadata(&conn, "other"), meta_other_before);
    }
}
