use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use uuid::Uuid;

use crate::db::discipline_store::DisciplineRecord;
use crate::db::subject_store::{
    compute_subject_content_hash, normalize_subject_name, validate_subject_name, SubjectRecord,
};
use crate::error::AppError;

fn now_iso() -> String {
    Timestamp::now().to_string()
}

fn compute_discipline_content_hash(record: &DisciplineRecord) -> String {
    let payload = format!(
        "{}\x1f{}\x1f{}\x1f{}\x1f{}",
        record.id,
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

fn validate_lifecycle_fields(
    status: &str,
    trashed_at: Option<&str>,
    trash_batch_id: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    match status {
        "active" => Ok((None, None)),
        "trashed" => {
            let ts = trashed_at
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::invalid_trash_timestamp(
                        "Trashed record requires a valid trashedAt timestamp.",
                    )
                })?;
            ts.parse::<Timestamp>().map_err(|_| {
                AppError::invalid_trash_timestamp(format!("Invalid trash timestamp: '{ts}'."))
            })?;
            let batch_id = trash_batch_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::invalid_identifier("Trashed record requires a trashBatchId.")
                })?;
            Ok((Some(ts.to_string()), Some(batch_id.to_string())))
        }
        other => Err(AppError::invalid_lifecycle_transition(format!(
            "Invalid lifecycle status: '{other}'."
        ))),
    }
}

pub fn save_knowledge_batch(
    conn: &mut Connection,
    disciplines: &[DisciplineRecord],
    subjects: &[SubjectRecord],
) -> Result<(), AppError> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let updated_at = now_iso();

    let mut staged_discipline_statuses: HashMap<String, String> = HashMap::new();
    let mut staged_active_discipline_names: HashSet<String> = HashSet::new();

    for d in disciplines {
        let id = validate_id(&d.id)?;
        let name = validate_subject_name(&d.name)?;
        let (trashed_at, trash_batch_id) = validate_lifecycle_fields(
            &d.status,
            d.trashed_at.as_deref(),
            d.trash_batch_id.as_deref(),
        )?;

        if d.status == "active" {
            let norm = name.to_lowercase();
            if !staged_active_discipline_names.insert(norm) {
                return Err(AppError::duplicate_discipline_name(format!(
                    "Duplicate active discipline name '{name}' in batch."
                )));
            }
        }

        staged_discipline_statuses.insert(id.clone(), d.status.clone());

        let sanitized = DisciplineRecord {
            id: id.clone(),
            name,
            status: d.status.clone(),
            trashed_at,
            trash_batch_id,
        };

        let existing_rev: Option<String> = tx
            .query_row(
                "SELECT sync_revision FROM disciplines WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;

        let new_rev = Uuid::new_v4().to_string();
        let content_hash = compute_discipline_content_hash(&sanitized);

        tx.execute(
            "INSERT INTO disciplines (
                id, name, lifecycle_status, trashed_at, trash_batch_id,
                sync_revision, sync_base_revision, sync_content_hash, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                lifecycle_status = excluded.lifecycle_status,
                trashed_at = excluded.trashed_at,
                trash_batch_id = excluded.trash_batch_id,
                sync_base_revision = disciplines.sync_revision,
                sync_revision = excluded.sync_revision,
                sync_content_hash = excluded.sync_content_hash,
                updated_at = excluded.updated_at",
            params![
                sanitized.id,
                sanitized.name,
                sanitized.status,
                sanitized.trashed_at,
                sanitized.trash_batch_id,
                new_rev,
                existing_rev,
                content_hash,
                updated_at,
            ],
        )?;
    }

    let mut staged_active_subject_names: HashSet<(String, String)> = HashSet::new();

    for s in subjects {
        let id = validate_id(&s.id)?;
        let discipline_id = validate_id(&s.discipline_id)?;
        let name = validate_subject_name(&s.name)?;
        let (trashed_at, trash_batch_id) = validate_lifecycle_fields(
            &s.status,
            s.trashed_at.as_deref(),
            s.trash_batch_id.as_deref(),
        )?;

        let parent_status = if let Some(status) = staged_discipline_statuses.get(&discipline_id) {
            status.clone()
        } else {
            tx.query_row(
                "SELECT lifecycle_status FROM disciplines WHERE id = ?1",
                params![discipline_id],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .ok_or_else(|| {
                AppError::discipline_not_found(format!(
                    "Discipline '{discipline_id}' was not found."
                ))
            })?
        };

        if s.status == "active" && parent_status != "active" {
            return Err(AppError::discipline_not_active(format!(
                "Discipline '{discipline_id}' is not active."
            )));
        }

        if s.status == "active" {
            let norm = normalize_subject_name(&name);
            if !staged_active_subject_names.insert((discipline_id.clone(), norm)) {
                return Err(AppError::new(
                    "DUPLICATE_SUBJECT_NAME",
                    format!("Duplicate active subject name '{name}' in discipline."),
                ));
            }
        }

        let existing: Option<(String, String)> = tx
            .query_row(
                "SELECT discipline_id, sync_revision FROM subjects WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;

        if let Some((existing_disc_id, _)) = &existing {
            if existing_disc_id != &discipline_id {
                return Err(AppError::invalid_lifecycle_transition(
                    "Subject disciplineId is immutable.",
                ));
            }
        }

        let sanitized = SubjectRecord {
            id: id.clone(),
            discipline_id: discipline_id.clone(),
            name,
            status: s.status.clone(),
            trashed_at,
            trash_batch_id,
        };

        let existing_rev = existing.map(|(_, rev)| rev);
        let new_rev = Uuid::new_v4().to_string();
        let content_hash = compute_subject_content_hash(&sanitized);

        // Never overwrite discipline_id on conflict.
        tx.execute(
            "INSERT INTO subjects (
                id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id,
                sync_revision, sync_base_revision, sync_content_hash, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                lifecycle_status = excluded.lifecycle_status,
                trashed_at = excluded.trashed_at,
                trash_batch_id = excluded.trash_batch_id,
                sync_base_revision = subjects.sync_revision,
                sync_revision = excluded.sync_revision,
                sync_content_hash = excluded.sync_content_hash,
                updated_at = excluded.updated_at",
            params![
                sanitized.id,
                sanitized.discipline_id,
                sanitized.name,
                sanitized.status,
                sanitized.trashed_at,
                sanitized.trash_batch_id,
                new_rev,
                existing_rev,
                content_hash,
                updated_at,
            ],
        )?;
    }

    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::discipline_store::{create_discipline, find_discipline_by_id};
    use crate::db::migrations::run_migrations;
    use crate::db::subject_store::{create_subject, get_subject_by_id};

    fn setup_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("run migrations");
        conn
    }

    #[test]
    fn saves_cascade_trash_and_restore_atomically_with_sync_rotation() {
        let mut conn = setup_conn();
        let d = create_discipline(&mut conn, Some("d1".to_string()), "Matemática").unwrap();
        let s = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap();

        let old_ts = "2020-01-01T00:00:00Z";
        conn.execute("UPDATE disciplines SET updated_at = ?1 WHERE id = 'd1'", params![old_ts]).unwrap();
        conn.execute("UPDATE subjects SET updated_at = ?1 WHERE id = 's1'", params![old_ts]).unwrap();

        let trashed_d = DisciplineRecord {
            status: "trashed".to_string(),
            trashed_at: Some("2026-12-30T10:00:00Z".to_string()),
            trash_batch_id: Some("batch-1".to_string()),
            ..d
        };
        let trashed_s = SubjectRecord {
            status: "trashed".to_string(),
            trashed_at: Some("2026-12-30T10:00:00Z".to_string()),
            trash_batch_id: Some("batch-1".to_string()),
            ..s
        };

        save_knowledge_batch(&mut conn, &[trashed_d.clone()], &[trashed_s.clone()]).unwrap();

        let d_after = find_discipline_by_id(&conn, "d1").unwrap().unwrap();
        let s_after = get_subject_by_id(&conn, "s1").unwrap().unwrap();
        assert_eq!(d_after.status, "trashed");
        assert_eq!(s_after.status, "trashed");
        assert_eq!(s_after.trash_batch_id.as_deref(), Some("batch-1"));

        let s_updated_at: String = conn
            .query_row("SELECT updated_at FROM subjects WHERE id = 's1'", [], |r| r.get(0))
            .unwrap();
        assert_ne!(s_updated_at, old_ts);

        // Restore both in same batch
        let active_d = DisciplineRecord {
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
            ..trashed_d
        };
        let active_s = SubjectRecord {
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
            ..trashed_s
        };
        save_knowledge_batch(&mut conn, &[active_d], &[active_s]).unwrap();

        assert_eq!(find_discipline_by_id(&conn, "d1").unwrap().unwrap().status, "active");
        assert_eq!(get_subject_by_id(&conn, "s1").unwrap().unwrap().status, "active");
    }

    #[test]
    fn rolls_back_entire_batch_on_failure_and_preserves_discipline_id_immutability() {
        let mut conn = setup_conn();
        let d1 = create_discipline(&mut conn, Some("d1".to_string()), "Matemática").unwrap();
        let s1 = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap();

        // Fail mid-batch because s_bad has invalid control character.
        let mut d1_trashed = d1.clone();
        d1_trashed.status = "trashed".to_string();
        d1_trashed.trashed_at = Some("2026-12-30T10:00:00Z".to_string());
        d1_trashed.trash_batch_id = Some("b1".to_string());

        let s_bad = SubjectRecord {
            id: "s2".to_string(),
            discipline_id: "d1".to_string(),
            name: "Bad\tName".to_string(),
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
        };

        let err = save_knowledge_batch(&mut conn, &[d1_trashed], &[s_bad]).unwrap_err();
        assert_eq!(err.code, "INVALID_NODE_NAME");

        // Discipline must remain active due to rollback.
        assert_eq!(find_discipline_by_id(&conn, "d1").unwrap().unwrap().status, "active");

        // Attempt to change discipline_id on existing subject must fail.
        let mut s1_moved = s1;
        s1_moved.discipline_id = "d2".to_string();
        create_discipline(&mut conn, Some("d2".to_string()), "Física").unwrap();
        let immut_err = save_knowledge_batch(&mut conn, &[], &[s1_moved]).unwrap_err();
        assert_eq!(immut_err.code, "INVALID_LIFECYCLE_TRANSITION");
    }
}
