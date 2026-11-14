pub mod ai;
pub mod db;
pub mod security;

use db::SqliteDbManager;
use std::sync::Arc;
use tauri::Manager;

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

    let vault_for_setup = secret_vault.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(db_manager)
        .manage(secret_vault)
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("studyapp"));
            let cache_path = data_dir.join("ai-model-catalog.json");

            let client = ai::gemini_client::GeminiModelCatalogClient::new()
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            let fetcher: Arc<dyn ai::gemini_client::ModelCatalogFetcher> = Arc::new(client);

            let catalog_service = Arc::new(ai::catalog_service::ModelCatalogService::new(
                vault_for_setup.clone(),
                fetcher,
                cache_path,
                ai::catalog_service::DEFAULT_CATALOG_TTL_SECS,
            ));

            app.manage(catalog_service.clone());
            ai::spawn_periodic_catalog_refresh(app.handle().clone(), catalog_service);

            Ok(())
        })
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
            ai::ai_get_model_catalog,
            ai::ai_clear_model_catalog,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

