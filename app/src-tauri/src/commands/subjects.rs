use rusqlite::Connection;
use tauri::State;

use crate::commands::disciplines::DbState;
use crate::db::discipline_store::DisciplineRecord;
use crate::db::knowledge_batch;
use crate::db::subject_store::{self, SubjectRecord};
use crate::error::AppError;

fn lock_conn<'a>(
    state: &'a State<'_, DbState>,
) -> Result<std::sync::MutexGuard<'a, Connection>, AppError> {
    state
        .0
        .lock()
        .map_err(|_| AppError::storage_error("Database connection lock is poisoned."))
}

#[tauri::command]
pub fn list_subjects(
    state: State<'_, DbState>,
    status: Option<String>,
    discipline_id: Option<String>,
) -> Result<Vec<SubjectRecord>, AppError> {
    let conn = lock_conn(&state)?;
    subject_store::list_subjects(&conn, status.as_deref(), discipline_id.as_deref())
}

#[tauri::command]
pub fn get_subject_by_id(
    state: State<'_, DbState>,
    id: String,
) -> Result<Option<SubjectRecord>, AppError> {
    let conn = lock_conn(&state)?;
    subject_store::get_subject_by_id(&conn, &id)
}

#[tauri::command]
pub fn find_subjects_by_trash_batch(
    state: State<'_, DbState>,
    batch_id: String,
) -> Result<Vec<SubjectRecord>, AppError> {
    let conn = lock_conn(&state)?;
    subject_store::find_subjects_by_trash_batch(&conn, &batch_id)
}

#[tauri::command]
pub fn exists_active_subject_by_normalized_name(
    state: State<'_, DbState>,
    discipline_id: String,
    normalized_name: String,
    exclude_id: Option<String>,
) -> Result<bool, AppError> {
    let conn = lock_conn(&state)?;
    subject_store::exists_active_subject_by_normalized_name(
        &conn,
        &discipline_id,
        &normalized_name,
        exclude_id.as_deref(),
    )
}

#[tauri::command]
pub fn create_subject(
    state: State<'_, DbState>,
    id: String,
    discipline_id: String,
    name: String,
) -> Result<SubjectRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    subject_store::create_subject(&mut conn, &id, &discipline_id, &name)
}

#[tauri::command]
pub fn rename_subject(
    state: State<'_, DbState>,
    id: String,
    name: String,
) -> Result<SubjectRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    subject_store::rename_subject(&mut conn, &id, &name)
}

#[tauri::command]
pub fn trash_subject(
    state: State<'_, DbState>,
    id: String,
    batch_id: Option<String>,
    trashed_at: Option<String>,
) -> Result<SubjectRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    subject_store::trash_subject(&mut conn, &id, batch_id, trashed_at)
}

#[tauri::command]
pub fn restore_subject(
    state: State<'_, DbState>,
    id: String,
) -> Result<SubjectRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    subject_store::restore_subject(&mut conn, &id)
}

#[tauri::command]
pub fn save_knowledge_batch(
    state: State<'_, DbState>,
    disciplines: Vec<DisciplineRecord>,
    subjects: Vec<SubjectRecord>,
) -> Result<(), AppError> {
    let mut conn = lock_conn(&state)?;
    knowledge_batch::save_knowledge_batch(&mut conn, &disciplines, &subjects)
}
