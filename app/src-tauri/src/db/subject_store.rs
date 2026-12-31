use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use unicode_general_category::{get_general_category, GeneralCategory};
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SubjectRecord {
    pub id: String,
    pub discipline_id: String,
    pub name: String,
    pub status: String,
    pub trashed_at: Option<String>,
    pub trash_batch_id: Option<String>,
}

const MAX_NODE_NAME_LEN: usize = 120;

fn is_invisible_or_format(c: char) -> bool {
    c == '\u{2800}' || get_general_category(c) == GeneralCategory::Format
}

pub(crate) fn sanitize_subject_name(name: &str) -> String {
    name.trim()
        .nfc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub(crate) fn normalize_subject_name(name: &str) -> String {
    sanitize_subject_name(name).to_lowercase()
}

fn now_iso() -> String {
    Timestamp::now().to_string()
}

pub(crate) fn compute_subject_content_hash(record: &SubjectRecord) -> String {
    let payload = format!(
        "{}\x1f{}\x1f{}\x1f{}\x1f{}\x1f{}",
        record.id,
        record.discipline_id,
        record.name,
        record.status,
        record.trashed_at.as_deref().unwrap_or(""),
        record.trash_batch_id.as_deref().unwrap_or(""),
    );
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

pub(crate) fn validate_subject_name(name: &str) -> Result<String, AppError> {
    if name.chars().any(|c| c.is_control() || is_invisible_or_format(c)) {
        return Err(AppError::invalid_node_name(
            "Subject name contains invalid control or invisible characters.",
        ));
    }

    let collapsed = sanitize_subject_name(name);
    if collapsed.is_empty() {
        return Err(AppError::empty_node_name("Subject name cannot be empty."));
    }

    if collapsed.chars().count() > MAX_NODE_NAME_LEN {
        return Err(AppError::node_name_too_long(
            "Subject name cannot exceed 120 characters.",
        ));
    }

    Ok(collapsed)
}

fn validate_trash_timestamp(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_trash_timestamp(
            "Trash timestamp cannot be empty.",
        ));
    }
    if trimmed.contains('[') || trimmed.contains(']') || trimmed.contains(',') {
        return Err(AppError::invalid_trash_timestamp(format!(
            "Invalid trash timestamp: '{trimmed}'."
        )));
    }
    trimmed.parse::<Timestamp>().map_err(|_| {
        AppError::invalid_trash_timestamp(format!("Invalid trash timestamp: '{trimmed}'."))
    })?;
    Ok(trimmed.to_string())
}

fn validate_status_filter(status: &str) -> Result<&str, AppError> {
    match status {
        "active" | "trashed" => Ok(status),
        _ => Err(AppError::invalid_lifecycle_transition(format!(
            "Invalid lifecycle status: '{status}'."
        ))),
    }
}

fn map_subject_row(row: &rusqlite::Row<'_>) -> Result<SubjectRecord, rusqlite::Error> {
    Ok(SubjectRecord {
        id: row.get(0)?,
        discipline_id: row.get(1)?,
        name: row.get(2)?,
        status: row.get(3)?,
        trashed_at: row.get(4)?,
        trash_batch_id: row.get(5)?,
    })
}

fn ensure_parent_discipline_active(conn: &Connection, discipline_id: &str) -> Result<(), AppError> {
    let status: Option<String> = conn
        .query_row(
            "SELECT lifecycle_status FROM disciplines WHERE id = ?1",
            params![discipline_id],
            |row| row.get(0),
        )
        .optional()?;

    match status.as_deref() {
        None => Err(AppError::discipline_not_found(format!(
            "Discipline '{discipline_id}' was not found."
        ))),
        Some("active") => Ok(()),
        Some(_) => Err(AppError::discipline_not_active(format!(
            "Discipline '{discipline_id}' is not active."
        ))),
    }
}

pub fn list_subjects(
    conn: &Connection,
    status: Option<&str>,
    discipline_id: Option<&str>,
) -> Result<Vec<SubjectRecord>, AppError> {
    let validated_status = match status {
        Some(s) => Some(validate_status_filter(s)?),
        None => None,
    };
    let validated_discipline_id = match discipline_id {
        Some(d) => Some(validate_id(d)?),
        None => None,
    };

    let mut items = match (validated_status, validated_discipline_id) {
        (Some(s), Some(d)) => {
            let mut stmt = conn.prepare(
                "SELECT id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM subjects
                 WHERE lifecycle_status = ?1 AND discipline_id = ?2",
            )?;
            let rows = stmt.query_map(params![s, d], map_subject_row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
        (Some(s), None) => {
            let mut stmt = conn.prepare(
                "SELECT id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM subjects
                 WHERE lifecycle_status = ?1",
            )?;
            let rows = stmt.query_map(params![s], map_subject_row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
        (None, Some(d)) => {
            let mut stmt = conn.prepare(
                "SELECT id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM subjects
                 WHERE discipline_id = ?1",
            )?;
            let rows = stmt.query_map(params![d], map_subject_row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
        (None, None) => {
            let mut stmt = conn.prepare(
                "SELECT id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id
                 FROM subjects",
            )?;
            let rows = stmt.query_map([], map_subject_row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
    };

    items.sort_by(|a, b| {
        normalize_subject_name(&a.name)
            .cmp(&normalize_subject_name(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });

    Ok(items)
}

pub fn get_subject_by_id(conn: &Connection, id: &str) -> Result<Option<SubjectRecord>, AppError> {
    let valid_id = validate_id(id)?;
    conn.query_row(
        "SELECT id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id
         FROM subjects
         WHERE id = ?1",
        params![valid_id],
        map_subject_row,
    )
    .optional()
    .map_err(AppError::from)
}

pub fn exists_active_subject_by_normalized_name(
    conn: &Connection,
    discipline_id: &str,
    name: &str,
    exclude_id: Option<&str>,
) -> Result<bool, AppError> {
    let target = normalize_subject_name(name);
    let mut stmt = conn.prepare(
        "SELECT id, name FROM subjects
         WHERE discipline_id = ?1 AND lifecycle_status = 'active'",
    )?;
    let rows = stmt.query_map(params![discipline_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    for row in rows {
        let (row_id, row_name) = row?;
        if exclude_id == Some(row_id.as_str()) {
            continue;
        }
        if normalize_subject_name(&row_name) == target {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn create_subject(
    conn: &mut Connection,
    id: &str,
    discipline_id: &str,
    name: &str,
) -> Result<SubjectRecord, AppError> {
    let valid_id = validate_id(id)?;
    let valid_discipline_id = validate_id(discipline_id)?;
    let valid_name = validate_subject_name(name)?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    ensure_parent_discipline_active(&tx, &valid_discipline_id)?;

    if exists_active_subject_by_normalized_name(&tx, &valid_discipline_id, &valid_name, None)? {
        return Err(AppError::new(
            "DUPLICATE_SUBJECT_NAME",
            format!("An active subject named '{valid_name}' already exists in this discipline."),
        ));
    }

    let record = SubjectRecord {
        id: valid_id,
        discipline_id: valid_discipline_id,
        name: valid_name,
        status: "active".to_string(),
        trashed_at: None,
        trash_batch_id: None,
    };
    let sync_revision = Uuid::new_v4().to_string();
    let content_hash = compute_subject_content_hash(&record);
    let updated_at = now_iso();

    tx.execute(
        "INSERT INTO subjects (
            id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id,
            sync_revision, sync_base_revision, sync_content_hash, updated_at
        ) VALUES (?1, ?2, ?3, 'active', NULL, NULL, ?4, NULL, ?5, ?6)",
        params![
            record.id,
            record.discipline_id,
            record.name,
            sync_revision,
            content_hash,
            updated_at
        ],
    )?;

    tx.commit()?;
    Ok(record)
}

pub fn rename_subject(
    conn: &mut Connection,
    id: &str,
    name: &str,
) -> Result<SubjectRecord, AppError> {
    let valid_id = validate_id(id)?;
    let valid_name = validate_subject_name(name)?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    let existing = get_subject_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::new(
            "SUBJECT_NOT_FOUND",
            format!("Subject '{valid_id}' was not found."),
        )
    })?;

    if existing.status != "active" {
        return Err(AppError::new(
            "SUBJECT_NOT_ACTIVE",
            format!("Subject '{valid_id}' is not active."),
        ));
    }

    ensure_parent_discipline_active(&tx, &existing.discipline_id)?;

    if existing.name == valid_name {
        tx.commit()?;
        return Ok(existing);
    }

    if exists_active_subject_by_normalized_name(
        &tx,
        &existing.discipline_id,
        &valid_name,
        Some(&valid_id),
    )? {
        return Err(AppError::new(
            "DUPLICATE_SUBJECT_NAME",
            format!("An active subject named '{valid_name}' already exists in this discipline."),
        ));
    }

    let updated = SubjectRecord {
        id: existing.id,
        discipline_id: existing.discipline_id,
        name: valid_name,
        status: "active".to_string(),
        trashed_at: None,
        trash_batch_id: None,
    };

    let current_rev: String = tx.query_row(
        "SELECT sync_revision FROM subjects WHERE id = ?1",
        params![updated.id],
        |row| row.get(0),
    )?;
    let new_rev = Uuid::new_v4().to_string();
    let content_hash = compute_subject_content_hash(&updated);
    let updated_at = now_iso();

    tx.execute(
        "UPDATE subjects
         SET name = ?1,
             sync_base_revision = ?2,
             sync_revision = ?3,
             sync_content_hash = ?4,
             updated_at = ?5
         WHERE id = ?6",
        params![
            updated.name,
            current_rev,
            new_rev,
            content_hash,
            updated_at,
            updated.id
        ],
    )?;

    tx.commit()?;
    Ok(updated)
}

pub fn trash_subject(
    conn: &mut Connection,
    id: &str,
    trashed_at: &str,
    trash_batch_id: &str,
) -> Result<SubjectRecord, AppError> {
    let valid_id = validate_id(id)?;
    let valid_trashed_at = validate_trash_timestamp(trashed_at)?;
    let valid_batch_id = validate_id(trash_batch_id)?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    let existing = get_subject_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::new(
            "SUBJECT_NOT_FOUND",
            format!("Subject '{valid_id}' was not found."),
        )
    })?;

    if existing.status != "active" {
        return Err(AppError::new(
            "SUBJECT_NOT_ACTIVE",
            format!("Subject '{valid_id}' is already trashed."),
        ));
    }

    let updated = SubjectRecord {
        id: existing.id,
        discipline_id: existing.discipline_id,
        name: existing.name,
        status: "trashed".to_string(),
        trashed_at: Some(valid_trashed_at),
        trash_batch_id: Some(valid_batch_id),
    };

    let current_rev: String = tx.query_row(
        "SELECT sync_revision FROM subjects WHERE id = ?1",
        params![updated.id],
        |row| row.get(0),
    )?;
    let new_rev = Uuid::new_v4().to_string();
    let content_hash = compute_subject_content_hash(&updated);
    let updated_at = now_iso();

    tx.execute(
        "UPDATE subjects
         SET lifecycle_status = 'trashed',
             trashed_at = ?1,
             trash_batch_id = ?2,
             sync_base_revision = ?3,
             sync_revision = ?4,
             sync_content_hash = ?5,
             updated_at = ?6
         WHERE id = ?7",
        params![
            updated.trashed_at,
            updated.trash_batch_id,
            current_rev,
            new_rev,
            content_hash,
            updated_at,
            updated.id
        ],
    )?;

    tx.commit()?;
    Ok(updated)
}

pub fn restore_subject(conn: &mut Connection, id: &str) -> Result<SubjectRecord, AppError> {
    let valid_id = validate_id(id)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;

    let existing = get_subject_by_id(&tx, &valid_id)?.ok_or_else(|| {
        AppError::new(
            "SUBJECT_NOT_FOUND",
            format!("Subject '{valid_id}' was not found."),
        )
    })?;

    if existing.status != "trashed" {
        return Err(AppError::new(
            "SUBJECT_NOT_TRASHED",
            format!("Subject '{valid_id}' is not trashed."),
        ));
    }

    ensure_parent_discipline_active(&tx, &existing.discipline_id)?;

    if exists_active_subject_by_normalized_name(
        &tx,
        &existing.discipline_id,
        &existing.name,
        Some(&valid_id),
    )? {
        return Err(AppError::new(
            "DUPLICATE_SUBJECT_NAME",
            format!(
                "An active subject named '{}' already exists in this discipline.",
                existing.name
            ),
        ));
    }

    let updated = SubjectRecord {
        id: existing.id,
        discipline_id: existing.discipline_id,
        name: existing.name,
        status: "active".to_string(),
        trashed_at: None,
        trash_batch_id: None,
    };

    let current_rev: String = tx.query_row(
        "SELECT sync_revision FROM subjects WHERE id = ?1",
        params![updated.id],
        |row| row.get(0),
    )?;
    let new_rev = Uuid::new_v4().to_string();
    let content_hash = compute_subject_content_hash(&updated);
    let updated_at = now_iso();

    tx.execute(
        "UPDATE subjects
         SET lifecycle_status = 'active',
             trashed_at = NULL,
             trash_batch_id = NULL,
             sync_base_revision = ?1,
             sync_revision = ?2,
             sync_content_hash = ?3,
             updated_at = ?4
         WHERE id = ?5",
        params![current_rev, new_rev, content_hash, updated_at, updated.id],
    )?;

    tx.commit()?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::discipline_store::{create_discipline, trash_discipline};
    use crate::db::migrations::run_migrations;

    fn setup_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");
        conn
    }

    #[test]
    fn creates_lists_and_gets_subject_with_unicode_and_cross_discipline_uniqueness() {
        let mut conn = setup_conn();
        create_discipline(&mut conn, Some("d1".to_string()), "Matemática").unwrap();
        create_discipline(&mut conn, Some("d2".to_string()), "Física").unwrap();

        let s1 = create_subject(&mut conn, "s1", "d1", "  Álgebra   Linear  ").unwrap();
        assert_eq!(s1.name, "Álgebra Linear");
        assert_eq!(s1.discipline_id, "d1");
        assert_eq!(s1.status, "active");

        // Same name in another discipline is allowed.
        let s2 = create_subject(&mut conn, "s2", "d2", "álgebra linear").unwrap();
        assert_eq!(s2.discipline_id, "d2");

        // Duplicate case-insensitive in same discipline is rejected.
        let dup = create_subject(&mut conn, "s3", "d1", "A\u{0301}LGEBRA LINEAR").unwrap_err();
        assert_eq!(dup.code, "DUPLICATE_SUBJECT_NAME");

        let listed_d1 = list_subjects(&conn, Some("active"), Some("d1")).unwrap();
        assert_eq!(listed_d1.len(), 1);
        assert_eq!(listed_d1[0].id, "s1");

        let fetched = get_subject_by_id(&conn, "s1").unwrap().unwrap();
        assert_eq!(fetched.name, "Álgebra Linear");
    }

    #[test]
    fn rejects_creating_subject_under_missing_or_trashed_discipline_and_control_chars() {
        let mut conn = setup_conn();
        let missing = create_subject(&mut conn, "s1", "missing", "Álgebra").unwrap_err();
        assert_eq!(missing.code, "DISCIPLINE_NOT_FOUND");

        create_discipline(&mut conn, Some("d1".to_string()), "Matemática").unwrap();
        trash_discipline(
            &mut conn,
            "d1",
            Some("b1".to_string()),
            Some("2026-12-30T10:00:00Z".to_string()),
        )
        .unwrap();

        let inactive = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap_err();
        assert_eq!(inactive.code, "DISCIPLINE_NOT_ACTIVE");

        let ctrl = create_subject(&mut conn, "s2", "d1", "Álgebra\tLinear").unwrap_err();
        assert_eq!(ctrl.code, "INVALID_NODE_NAME");
    }

    #[test]
    fn renames_trashes_and_restores_subject_rotating_sync_metadata() {
        let mut conn = setup_conn();
        create_discipline(&mut conn, Some("d1".to_string()), "Direito").unwrap();
        create_subject(&mut conn, "s1", "d1", "Constitucional").unwrap();

        let old_ts = "2020-01-01T00:00:00Z";
        conn.execute(
            "UPDATE subjects SET updated_at = ?1 WHERE id = 's1'",
            params![old_ts],
        )
        .unwrap();

        let (rev_before, base_before): (String, Option<String>) = conn
            .query_row(
                "SELECT sync_revision, sync_base_revision FROM subjects WHERE id = 's1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert!(base_before.is_none());

        let renamed = rename_subject(&mut conn, "s1", "  Direito   Constitucional ").unwrap();
        assert_eq!(renamed.name, "Direito Constitucional");
        assert_eq!(renamed.discipline_id, "d1");

        let (rev_after, base_after, updated_after): (String, Option<String>, String) = conn
            .query_row(
                "SELECT sync_revision, sync_base_revision, updated_at FROM subjects WHERE id = 's1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_ne!(rev_after, rev_before);
        assert_eq!(base_after.as_deref(), Some(rev_before.as_str()));
        assert_ne!(updated_after, old_ts);

        let trashed = trash_subject(&mut conn, "s1", "2026-12-30T10:00:00Z", "b1").unwrap();
        assert_eq!(trashed.status, "trashed");

        let restored = restore_subject(&mut conn, "s1").unwrap();
        assert_eq!(restored.status, "active");
        assert!(restored.trashed_at.is_none());
        assert!(restored.trash_batch_id.is_none());
    }
}
