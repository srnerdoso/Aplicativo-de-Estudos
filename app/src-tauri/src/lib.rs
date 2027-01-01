pub mod commands;
pub mod db;
pub mod error;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

use crate::commands::disciplines::DbState;
use crate::db::connection::open_connection;
use crate::db::migrations::run_migrations;

#[cfg(debug_assertions)]
fn resolve_db_path(_app: &tauri::App) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    Ok(manifest_dir
        .parent()
        .and_then(|dir| dir.parent())
        .unwrap_or(&manifest_dir)
        .join(".data")
        .join("studyapp.db"))
}

#[cfg(not(debug_assertions))]
fn resolve_db_path(app: &tauri::App) -> Result<PathBuf, Box<dyn std::error::Error>> {
    Ok(app.path().app_data_dir()?.join("studyapp.db"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let db_path = resolve_db_path(app)?;
            let conn = open_connection(&db_path)?;
            run_migrations(&conn)?;
            app.manage(DbState(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::disciplines::list_disciplines,
            commands::disciplines::create_discipline,
            commands::disciplines::rename_discipline,
            commands::disciplines::trash_discipline,
            commands::disciplines::restore_discipline,
            commands::disciplines::get_discipline_by_id,
            commands::disciplines::find_disciplines_by_trash_batch,
            commands::disciplines::exists_active_discipline_name,
            commands::disciplines::save_disciplines_batch,
            commands::subjects::list_subjects,
            commands::subjects::get_subject_by_id,
            commands::subjects::find_subjects_by_trash_batch,
            commands::subjects::exists_active_subject_by_normalized_name,
            commands::subjects::create_subject,
            commands::subjects::rename_subject,
            commands::subjects::trash_subject,
            commands::subjects::restore_subject,
            commands::subjects::save_knowledge_batch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
