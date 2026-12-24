use std::sync::Mutex;

use rusqlite::Connection;
use tauri::State;

use crate::db::discipline_store::{self, DisciplineRecord};
use crate::error::AppError;

pub struct DbState(pub Mutex<Connection>);

fn lock_conn<'a>(
    state: &'a State<'_, DbState>,
) -> Result<std::sync::MutexGuard<'a, Connection>, AppError> {
    state
        .0
        .lock()
        .map_err(|_| AppError::storage_error("Database connection lock is poisoned."))
}

#[tauri::command]
pub fn list_disciplines(
    state: State<'_, DbState>,
    status: Option<String>,
) -> Result<Vec<DisciplineRecord>, AppError> {
    let conn = lock_conn(&state)?;
    discipline_store::list_disciplines(&conn, status.as_deref())
}

#[tauri::command]
pub fn create_discipline(
    state: State<'_, DbState>,
    id: Option<String>,
    name: String,
) -> Result<DisciplineRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    discipline_store::create_discipline(&mut conn, id, &name)
}

#[tauri::command]
pub fn rename_discipline(
    state: State<'_, DbState>,
    id: String,
    name: String,
) -> Result<DisciplineRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    discipline_store::rename_discipline(&mut conn, &id, &name)
}

#[tauri::command]
pub fn trash_discipline(
    state: State<'_, DbState>,
    id: String,
    batch_id: Option<String>,
    trashed_at: Option<String>,
) -> Result<DisciplineRecord, AppError> {
    let mut conn = lock_conn(&state)?;
    discipline_store::trash_discipline(&mut conn, &id, batch_id, trashed_at)
}

#[tauri::command]
pub fn restore_discipline(
    state: State<'_, DbState>,
    id: String,
) -> Result<Vec<DisciplineRecord>, AppError> {
    let mut conn = lock_conn(&state)?;
    discipline_store::restore_discipline(&mut conn, &id)
}

#[tauri::command]
pub fn get_discipline_by_id(
    state: State<'_, DbState>,
    id: String,
) -> Result<Option<DisciplineRecord>, AppError> {
    let conn = lock_conn(&state)?;
    discipline_store::find_discipline_by_id(&conn, &id)
}

#[tauri::command]
pub fn find_disciplines_by_trash_batch(
    state: State<'_, DbState>,
    batch_id: String,
) -> Result<Vec<DisciplineRecord>, AppError> {
    let conn = lock_conn(&state)?;
    discipline_store::find_disciplines_by_trash_batch(&conn, &batch_id)
}

#[tauri::command]
pub fn exists_active_discipline_name(
    state: State<'_, DbState>,
    normalized_name: String,
    exclude_id: Option<String>,
) -> Result<bool, AppError> {
    let conn = lock_conn(&state)?;
    discipline_store::exists_active_by_normalized_name(
        &conn,
        &normalized_name,
        exclude_id.as_deref(),
    )
}

#[tauri::command]
pub fn save_disciplines_batch(
    state: State<'_, DbState>,
    records: Vec<DisciplineRecord>,
) -> Result<(), AppError> {
    let mut conn = lock_conn(&state)?;
    discipline_store::save_disciplines_batch(&mut conn, &records)
}
