pub mod catalog_service;
pub mod gemini_client;
pub mod model_catalog;

use catalog_service::ModelCatalogService;
use model_catalog::AiModelCatalogResponse;
use std::sync::Arc;
use std::time::Duration;
use tauri::Emitter;

#[tauri::command]
pub async fn ai_get_model_catalog(
    state: tauri::State<'_, Arc<ModelCatalogService>>,
    force_refresh: Option<bool>,
) -> Result<AiModelCatalogResponse, String> {
    state.get_catalog(force_refresh.unwrap_or(false)).await
}

#[tauri::command]
pub fn ai_clear_model_catalog(
    state: tauri::State<'_, Arc<ModelCatalogService>>,
) -> Result<(), String> {
    state.clear_cache()
}

pub fn spawn_periodic_catalog_refresh(
    app_handle: tauri::AppHandle,
    service: Arc<ModelCatalogService>,
) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(3600)).await;
            if let Ok(resp) = service.get_catalog(false).await {
                let _ = app_handle.emit("ai-model-catalog-updated", &resp);
            }
        }
    });
}
