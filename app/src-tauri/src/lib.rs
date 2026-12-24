pub mod commands;
pub mod db;
pub mod error;

use std::sync::Mutex;

use tauri::Manager;

use crate::commands::disciplines::DbState;
use crate::db::connection::open_connection;
use crate::db::migrations::run_migrations;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let db_path = data_dir.join("studyapp.db");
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
