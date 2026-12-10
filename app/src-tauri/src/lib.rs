pub mod ai;
pub mod backup;
pub mod db;
pub mod rag;
pub mod security;
pub mod sync;

use db::SqliteDbManager;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::Manager;

pub fn resolve_db_path(env_override: Option<String>, app_data_dir: PathBuf) -> PathBuf {
    match env_override {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
        _ => app_data_dir.join("studyapp.db"),
    }
}

pub fn init_db_manager(
    env_override: Option<String>,
    app_data_dir: PathBuf,
) -> Result<SqliteDbManager, String> {
    let db_path = resolve_db_path(env_override, app_data_dir);
    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create database directory: {}", e))?;
        }
    }
    SqliteDbManager::new_file(&db_path)
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg(all(not(debug_assertions), feature = "dev-env"))]
compile_error!("Feature `dev-env` (dotenvy) is strictly forbidden in release/production builds.");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(all(debug_assertions, feature = "dev-env"))]
    {
        match dotenvy::dotenv() {
            Ok(path) => eprintln!("[dev-env] Loaded .env from: {}", path.display()),
            Err(err) => eprintln!("[dev-env] Could not load .env: {}", err),
        }
    }

    let secret_vault: Arc<dyn security::SecretVault> =
        Arc::new(security::OsKeyringSecretVault::default_studyapp());
    let ai_cancellation_registry = Arc::new(ai::cancellation::AiCancellationRegistry::new());

    let vault_for_setup = secret_vault.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(secret_vault)
        .manage(ai_cancellation_registry)
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("studyapp"));

            let db_manager = Arc::new(
                init_db_manager(std::env::var("STUDYAPP_DB_PATH").ok(), data_dir.clone())
                    .map_err(Box::<dyn std::error::Error>::from)?,
            );
            app.manage(db_manager);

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

            app.manage(catalog_service);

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
            security::pin_set,
            security::pin_verify,
            security::pin_has_configured,
            security::pin_remove,
            ai::ai_get_model_catalog,
            ai::ai_clear_model_catalog,
            ai::ai_generate_content,
            ai::ai_stream_content,
            ai::ai_cancel_generation,
            ai::ai_list_ollama_models,
            backup::backup_create_archive,
            backup::backup_list_archives,
            backup::backup_read_archive,
            backup::backup_delete_archive,
            rag::rag_extract_document_text,
            rag::rag_save_material_file,
            rag::rag_read_material_file,
            rag::rag_embed_texts,
            db::rag_replace_chunks_batch,
            sync::sync_validate_local_folder,
            sync::sync_local_folder_pull,
            sync::sync_local_folder_push,
            sync::sync_local_folder_gc_blobs,
            sync::sync_delete_material_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    #[test]
    fn resolve_db_path_uses_app_data_dir_when_no_override() {
        let dir = PathBuf::from("C:/studyapp/data");
        assert_eq!(resolve_db_path(None, dir.clone()), dir.join("studyapp.db"));
    }

    #[test]
    fn resolve_db_path_ignores_blank_override() {
        let dir = PathBuf::from("C:/studyapp/data");
        assert_eq!(
            resolve_db_path(Some("   ".to_string()), dir.clone()),
            dir.join("studyapp.db")
        );
    }

    #[test]
    fn resolve_db_path_uses_non_empty_override() {
        let dir = PathBuf::from("C:/studyapp/data");
        assert_eq!(
            resolve_db_path(Some("/custom/dev.db".to_string()), dir),
            PathBuf::from("/custom/dev.db")
        );
    }

    #[test]
    fn init_db_manager_creates_nested_dirs_enforces_pragmas_and_persists_across_reopen() {
        let root = std::env::temp_dir().join(format!("studyapp_init_test_{}", Uuid::new_v4()));
        let nested_dir = root.join("nested").join("app_local_data");

        {
            let manager =
                init_db_manager(None, nested_dir.clone()).expect("failed to init db manager");
            let pragmas = manager.verify_pragmas().expect("failed to verify pragmas");

            assert_eq!(pragmas.journal_mode, "wal");
            assert_eq!(pragmas.synchronous, 1);
            assert_eq!(pragmas.foreign_keys, 1);
            assert_eq!(pragmas.busy_timeout, 5000);
            assert_eq!(pragmas.trusted_schema, 0);

            let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z');";
            manager
                .execute_sql(
                    None,
                    insert_sql,
                    &[
                        serde_json::Value::String("disc-persist-1".to_string()),
                        serde_json::Value::String("Anatomia".to_string()),
                        serde_json::Value::String("Persistência local".to_string()),
                    ],
                )
                .expect("failed to insert discipline");
        }

        // Reopen the same database file and verify the row persisted
        let reopened =
            init_db_manager(None, nested_dir.clone()).expect("failed to reopen db manager");
        let rows = reopened
            .query_sql(
                None,
                "SELECT id, name FROM disciplines WHERE id = ?1;",
                &[serde_json::Value::String("disc-persist-1".to_string())],
            )
            .expect("failed to query persisted discipline");

        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["id"], "disc-persist-1");
        assert_eq!(rows[0]["name"], "Anatomia");

        drop(reopened);
        let _ = std::fs::remove_dir_all(&root);
    }
}


