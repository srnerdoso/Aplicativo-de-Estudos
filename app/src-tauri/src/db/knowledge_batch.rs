use std::collections::{HashMap, HashSet};

use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use uuid::Uuid;

use crate::db::discipline_store::{
    compute_content_hash as compute_discipline_content_hash,
    normalize_name as normalize_discipline_name, validate_name as validate_discipline_name,
    validate_trash_timestamp, DisciplineRecord,
};
use crate::db::subject_store::{
    compute_subject_content_hash, normalize_subject_name, validate_subject_name, SubjectRecord,
};
use crate::error::AppError;

fn now_iso() -> String {
    Timestamp::now().to_string()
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
            let ts = match trashed_at {
                Some(raw) => validate_trash_timestamp(raw)?,
                None => {
                    return Err(AppError::invalid_trash_timestamp(
                        "Trashed record requires a valid trashedAt timestamp.",
                    ));
                }
            };
            let batch_id = trash_batch_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::invalid_identifier("Trashed record requires a trashBatchId.")
                })?;
            Ok((Some(ts), Some(batch_id.to_string())))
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
    let mut staged_discipline_ids: HashSet<String> = HashSet::new();
    let mut staged_active_discipline_names: HashSet<String> = HashSet::new();
    let mut sanitized_disciplines: Vec<DisciplineRecord> = Vec::with_capacity(disciplines.len());

    for d in disciplines {
        let id = validate_id(&d.id)?;
        let name = validate_discipline_name(&d.name)?;
        let (trashed_at, trash_batch_id) = validate_lifecycle_fields(
            &d.status,
            d.trashed_at.as_deref(),
            d.trash_batch_id.as_deref(),
        )?;

        if d.status == "active" {
            let norm = normalize_discipline_name(&name);
            if !staged_active_discipline_names.insert(norm) {
                return Err(AppError::duplicate_discipline_name(format!(
                    "Duplicate active discipline name '{name}' in batch."
                )));
            }
        }

        staged_discipline_ids.insert(id.clone());
        staged_discipline_statuses.insert(id.clone(), d.status.clone());
        sanitized_disciplines.push(DisciplineRecord {
            id,
            name,
            status: d.status.clone(),
            trashed_at,
            trash_batch_id,
        });
    }

    // Validate active discipline uniqueness against persisted active disciplines not overridden in this batch.
    if !staged_active_discipline_names.is_empty() {
        let mut stmt = tx.prepare(
            "SELECT id, name FROM disciplines WHERE lifecycle_status = 'active'",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        for row in rows {
            let (row_id, row_name) = row?;
            if staged_discipline_ids.contains(&row_id) {
                continue;
            }
            let norm = normalize_discipline_name(&row_name);
            if staged_active_discipline_names.contains(&norm) {
                return Err(AppError::duplicate_discipline_name(format!(
                    "An active discipline named '{row_name}' already exists."
                )));
            }
        }
    }

    for sanitized in &sanitized_disciplines {
        let new_rev = Uuid::new_v4().to_string();
        let content_hash = compute_discipline_content_hash(sanitized);

        tx.execute(
            "INSERT INTO disciplines (
                id, name, lifecycle_status, trashed_at, trash_batch_id,
                sync_revision, sync_base_revision, sync_content_hash, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8)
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
                content_hash,
                updated_at,
            ],
        )
        .map_err(|err| match err {
            rusqlite::Error::SqliteFailure(f, _)
                if f.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                AppError::duplicate_discipline_name(format!(
                    "An active discipline named '{}' already exists.",
                    sanitized.name
                ))
            }
            other => AppError::from(other),
        })?;
    }

    let mut staged_subject_ids: HashSet<String> = HashSet::new();
    let mut staged_active_subject_names: HashSet<(String, String)> = HashSet::new();
    let mut sanitized_subjects: Vec<SubjectRecord> = Vec::with_capacity(subjects.len());

    for s in subjects {
        let id = validate_id(&s.id)?;
        let incoming_discipline_id = validate_id(&s.discipline_id)?;
        let name = validate_subject_name(&s.name)?;
        let (trashed_at, trash_batch_id) = validate_lifecycle_fields(
            &s.status,
            s.trashed_at.as_deref(),
            s.trash_batch_id.as_deref(),
        )?;

        // Resolve effective_discipline_id from persisted record if it exists (discipline_id is immutable).
        let existing_disc_id: Option<String> = tx
            .query_row(
                "SELECT discipline_id FROM subjects WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()?;
        let effective_discipline_id = existing_disc_id.unwrap_or(incoming_discipline_id);

        let parent_status = if let Some(status) = staged_discipline_statuses.get(&effective_discipline_id) {
            status.clone()
        } else {
            tx.query_row(
                "SELECT lifecycle_status FROM disciplines WHERE id = ?1",
                params![effective_discipline_id],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .ok_or_else(|| {
                AppError::discipline_not_found(format!(
                    "Discipline '{effective_discipline_id}' was not found."
                ))
            })?
        };

        if s.status == "active" && parent_status != "active" {
            return Err(AppError::discipline_not_active(format!(
                "Discipline '{effective_discipline_id}' is not active."
            )));
        }

        if s.status == "active" {
            let norm = normalize_subject_name(&name);
            if !staged_active_subject_names.insert((effective_discipline_id.clone(), norm)) {
                return Err(AppError::new(
                    "DUPLICATE_SUBJECT_NAME",
                    format!("Duplicate active subject name '{name}' in discipline."),
                ));
            }
        }

        staged_subject_ids.insert(id.clone());
        sanitized_subjects.push(SubjectRecord {
            id,
            discipline_id: effective_discipline_id,
            name,
            status: s.status.clone(),
            trashed_at,
            trash_batch_id,
        });
    }

    // Validate active subject uniqueness against persisted active subjects not overridden in this batch.
    if !staged_active_subject_names.is_empty() {
        let mut stmt = tx.prepare(
            "SELECT id, discipline_id, name FROM subjects WHERE lifecycle_status = 'active'",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (row_id, row_disc_id, row_name) = row?;
            if staged_subject_ids.contains(&row_id) {
                continue;
            }
            let norm = normalize_subject_name(&row_name);
            if staged_active_subject_names.contains(&(row_disc_id, norm)) {
                return Err(AppError::new(
                    "DUPLICATE_SUBJECT_NAME",
                    format!("An active subject named '{row_name}' already exists in this discipline."),
                ));
            }
        }
    }

    for sanitized in &sanitized_subjects {
        let new_rev = Uuid::new_v4().to_string();
        let content_hash = compute_subject_content_hash(sanitized);

        // Never overwrite discipline_id on conflict.
        tx.execute(
            "INSERT INTO subjects (
                id, discipline_id, name, lifecycle_status, trashed_at, trash_batch_id,
                sync_revision, sync_base_revision, sync_content_hash, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9)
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
                content_hash,
                updated_at,
            ],
        )
        .map_err(|err| match err {
            rusqlite::Error::SqliteFailure(f, _)
                if f.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                AppError::new(
                    "DUPLICATE_SUBJECT_NAME",
                    format!(
                        "An active subject named '{}' already exists in this discipline.",
                        sanitized.name
                    ),
                )
            }
            other => AppError::from(other),
        })?;
    }

    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::connection::open_connection;
    use crate::db::discipline_store::{create_discipline, find_discipline_by_id};
    use crate::db::migrations::run_migrations;
    use crate::db::subject_store::{create_subject, get_subject_by_id};
    use tempfile::TempDir;

    fn open_temp_db() -> (TempDir, Connection) {
        let dir = TempDir::new().expect("create temp dir");
        let db_path = dir.path().join("studyapp-batch-test.db");
        let conn = open_connection(&db_path).expect("open sqlite connection");
        run_migrations(&conn).expect("run migrations");
        (dir, conn)
    }

    fn read_discipline_sync(conn: &Connection, id: &str) -> (String, Option<String>, String, String) {
        conn.query_row(
            "SELECT sync_revision, sync_base_revision, sync_content_hash, updated_at
             FROM disciplines WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("read discipline sync")
    }

    fn read_subject_sync(conn: &Connection, id: &str) -> (String, Option<String>, String, String) {
        conn.query_row(
            "SELECT sync_revision, sync_base_revision, sync_content_hash, updated_at
             FROM subjects WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("read subject sync")
    }

    #[test]
    fn saves_cascade_trash_and_restore_atomically_with_full_sync_rotation() {
        let (_dir, mut conn) = open_temp_db();
        let d = create_discipline(&mut conn, Some("d1".into()), "Matemática").unwrap();
        let s = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap();

        let old_ts = "2020-01-01T00:00:00Z";
        conn.execute("UPDATE disciplines SET updated_at = ?1 WHERE id = 'd1'", params![old_ts]).unwrap();
        conn.execute("UPDATE subjects SET updated_at = ?1 WHERE id = 's1'", params![old_ts]).unwrap();

        let (d_rev0, _, d_hash0, _) = read_discipline_sync(&conn, "d1");
        let (s_rev0, _, s_hash0, _) = read_subject_sync(&conn, "s1");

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

        assert_eq!(find_discipline_by_id(&conn, "d1").unwrap().unwrap().status, "trashed");
        assert_eq!(get_subject_by_id(&conn, "s1").unwrap().unwrap().status, "trashed");

        let (d_rev1, d_base1, d_hash1, d_upd1) = read_discipline_sync(&conn, "d1");
        assert_ne!(d_rev1, d_rev0);
        assert_eq!(d_base1.as_deref(), Some(d_rev0.as_str()));
        assert_ne!(d_hash1, d_hash0);
        assert_ne!(d_upd1, old_ts);

        let (s_rev1, s_base1, s_hash1, s_upd1) = read_subject_sync(&conn, "s1");
        assert_ne!(s_rev1, s_rev0);
        assert_eq!(s_base1.as_deref(), Some(s_rev0.as_str()));
        assert_ne!(s_hash1, s_hash0);
        assert_ne!(s_upd1, old_ts);

        // Seed old_ts again and restore both in same batch
        conn.execute("UPDATE disciplines SET updated_at = ?1 WHERE id = 'd1'", params![old_ts]).unwrap();
        conn.execute("UPDATE subjects SET updated_at = ?1 WHERE id = 's1'", params![old_ts]).unwrap();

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

        let (d_rev2, d_base2, d_hash2, d_upd2) = read_discipline_sync(&conn, "d1");
        assert_ne!(d_rev2, d_rev1);
        assert_eq!(d_base2.as_deref(), Some(d_rev1.as_str()));
        assert_ne!(d_hash2, d_hash1);
        assert_ne!(d_upd2, old_ts);

        let (s_rev2, s_base2, s_hash2, s_upd2) = read_subject_sync(&conn, "s1");
        assert_ne!(s_rev2, s_rev1);
        assert_eq!(s_base2.as_deref(), Some(s_rev1.as_str()));
        assert_ne!(s_hash2, s_hash1);
        assert_ne!(s_upd2, old_ts);
    }

    #[test]
    fn rolls_back_entire_batch_preserving_both_tables_when_second_subject_fails() {
        let (_dir, mut conn) = open_temp_db();
        let d1 = create_discipline(&mut conn, Some("d1".into()), "Matemática").unwrap();
        let s1 = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap();

        let d1_snap = read_discipline_sync(&conn, "d1");
        let s1_snap = read_subject_sync(&conn, "s1");

        let mut d1_trashed = d1.clone();
        d1_trashed.status = "trashed".to_string();
        d1_trashed.trashed_at = Some("2026-12-30T10:00:00Z".to_string());
        d1_trashed.trash_batch_id = Some("b1".to_string());

        let mut s1_trashed = s1.clone();
        s1_trashed.status = "trashed".to_string();
        s1_trashed.trashed_at = Some("2026-12-30T10:00:00Z".to_string());
        s1_trashed.trash_batch_id = Some("b1".to_string());

        // Second subject fails with invalid trashed_at (:60).
        let s2_bad = SubjectRecord {
            id: "s2".to_string(),
            discipline_id: "d1".to_string(),
            name: "Geometria".to_string(),
            status: "trashed".to_string(),
            trashed_at: Some("2026-12-30T10:00:60Z".to_string()),
            trash_batch_id: Some("b1".to_string()),
        };

        let err = save_knowledge_batch(&mut conn, &[d1_trashed], &[s1_trashed, s2_bad]).unwrap_err();
        assert_eq!(err.code, "INVALID_TRASH_TIMESTAMP");

        // Both tables must be completely untouched.
        assert_eq!(find_discipline_by_id(&conn, "d1").unwrap().unwrap().status, "active");
        assert_eq!(get_subject_by_id(&conn, "s1").unwrap().unwrap().status, "active");
        assert_eq!(read_discipline_sync(&conn, "d1"), d1_snap);
        assert_eq!(read_subject_sync(&conn, "s1"), s1_snap);
    }

    #[test]
    fn enforces_persisted_uniqueness_parent_active_and_discipline_id_immutability() {
        let (_dir, mut conn) = open_temp_db();
        create_discipline(&mut conn, Some("d1".into()), "Matemática").unwrap();
        create_discipline(&mut conn, Some("d2".into()), "Física").unwrap();
        let s1 = create_subject(&mut conn, "s1", "d1", "Álgebra").unwrap();

        // Unicode case-insensitive conflict against existing DB subject.
        let s_dup = SubjectRecord {
            id: "s2".to_string(),
            discipline_id: "d1".to_string(),
            name: "ÁLGEBRA".to_string(),
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
        };
        assert_eq!(
            save_knowledge_batch(&mut conn, &[], &[s_dup]).unwrap_err().code,
            "DUPLICATE_SUBJECT_NAME"
        );

        // Unicode case-insensitive conflict against existing DB discipline.
        let d_dup = DisciplineRecord {
            id: "d3".to_string(),
            name: "MATEMÁTICA".to_string(),
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
        };
        assert_eq!(
            save_knowledge_batch(&mut conn, &[d_dup], &[]).unwrap_err().code,
            "DUPLICATE_DISCIPLINE_NAME"
        );

        // Active subject under trashed parent discipline in effective batch state fails with DISCIPLINE_NOT_ACTIVE.
        let d2_trashed = DisciplineRecord {
            id: "d2".to_string(),
            name: "Física".to_string(),
            status: "trashed".to_string(),
            trashed_at: Some("2026-12-30T10:00:00Z".to_string()),
            trash_batch_id: Some("b1".to_string()),
        };
        let s_under_trashed = SubjectRecord {
            id: "s3".to_string(),
            discipline_id: "d2".to_string(),
            name: "Óptica".to_string(),
            status: "active".to_string(),
            trashed_at: None,
            trash_batch_id: None,
        };
        assert_eq!(
            save_knowledge_batch(&mut conn, &[d2_trashed], &[s_under_trashed])
                .unwrap_err()
                .code,
            "DISCIPLINE_NOT_ACTIVE"
        );

        // Preserves persisted discipline_id on ON CONFLICT DO UPDATE and computes consistent sync_content_hash.
        let mut s1_moved = s1.clone();
        s1_moved.discipline_id = "d2".to_string();
        s1_moved.name = "Álgebra II".to_string();
        save_knowledge_batch(&mut conn, &[], &[s1_moved]).unwrap();

        let persisted = get_subject_by_id(&conn, "s1").unwrap().unwrap();
        assert_eq!(persisted.discipline_id, "d1");
        assert_eq!(persisted.name, "Álgebra II");
        let (_, _, hash, _) = read_subject_sync(&conn, "s1");
        assert_eq!(hash, compute_subject_content_hash(&persisted));
    }
}
