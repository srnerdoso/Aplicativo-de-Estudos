pub mod db;
pub mod security;

use db::SqliteDbManager;
use std::sync::Arc;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db_manager = Arc::new(
        std::env::var("STUDYAPP_DB_PATH")
            .ok()
            .and_then(|p| SqliteDbManager::new_file(p).ok())
            .unwrap_or_else(|| SqliteDbManager::new_in_memory().expect("failed to init db")),
    );

    let secret_vault: Arc<dyn security::SecretVault> =
        Arc::new(security::InMemorySecretVault::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(db_manager)
        .manage(secret_vault)
        .invoke_handler(tauri::generate_handler![
            greet,
            db::plugin_sqlite_begin,
            db::plugin_sqlite_commit,
            db::plugin_sqlite_rollback,
            db::plugin_sqlite_execute,
            db::plugin_sqlite_query,
            db::db_begin_tx,
            db::db_commit_tx,
            db::db_rollback_tx,
            db::db_execute,
            db::db_query,
            security::vault_save_secret,
            security::vault_has_secret,
            security::vault_delete_secret,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
