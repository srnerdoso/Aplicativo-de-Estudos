pub mod cancellation;
pub mod catalog_service;
pub mod gemini_chat;
pub mod gemini_client;
pub mod model_catalog;
pub mod ollama_chat;

use crate::security::SecretVault;
use cancellation::{AiCancellationRegistry, CancelToken};
use catalog_service::ModelCatalogService;
use gemini_chat::{
    stream_with_vault_cancellable, AiCommandError, GeminiChatClient, GenerateContentRequest,
    GenerateContentResponse,
};
use model_catalog::AiModelCatalogResponse;
use ollama_chat::{
    list_ollama_models_with_transport, stream_with_ollama_cancellable, OllamaChatClient,
    OllamaModelInfo,
};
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

#[tauri::command]
pub fn ai_cancel_generation(
    registry: tauri::State<'_, Arc<AiCancellationRegistry>>,
    request_id: String,
) -> Result<bool, AiCommandError> {
    let trimmed = request_id.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }
    Ok(registry.cancel(trimmed))
}

#[tauri::command]
pub async fn ai_generate_content(
    vault: tauri::State<'_, Arc<dyn SecretVault>>,
    registry: tauri::State<'_, Arc<AiCancellationRegistry>>,
    request: GenerateContentRequest,
) -> Result<GenerateContentResponse, AiCommandError> {
    let (cancel_token, _guard) = match request
        .request_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
    {
        Some(id) => {
            let (token, guard) = registry.register(id);
            (token, Some(guard))
        }
        None => (Arc::new(CancelToken::new()), None),
    };

    if request
        .provider
        .as_deref()
        .map(|p| p.trim().eq_ignore_ascii_case("ollama"))
        .unwrap_or(false)
    {
        let client = OllamaChatClient::new()?;
        return stream_with_ollama_cancellable(&request, &client, cancel_token, |_| {}).await;
    }

    let client = GeminiChatClient::new()?;
    stream_with_vault_cancellable(&vault, &request, &client, cancel_token, |_| {}).await
}

#[tauri::command]
pub async fn ai_stream_content(
    app_handle: tauri::AppHandle,
    vault: tauri::State<'_, Arc<dyn SecretVault>>,
    registry: tauri::State<'_, Arc<AiCancellationRegistry>>,
    request: GenerateContentRequest,
) -> Result<GenerateContentResponse, AiCommandError> {
    let (cancel_token, _guard) = match request
        .request_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
    {
        Some(id) => {
            let (token, guard) = registry.register(id);
            (token, Some(guard))
        }
        None => (Arc::new(CancelToken::new()), None),
    };

    if request
        .provider
        .as_deref()
        .map(|p| p.trim().eq_ignore_ascii_case("ollama"))
        .unwrap_or(false)
    {
        let client = OllamaChatClient::new()?;
        return stream_with_ollama_cancellable(&request, &client, cancel_token, |chunk| {
            let _ = app_handle.emit("ai-stream-chunk", &chunk);
        })
        .await;
    }

    let client = GeminiChatClient::new()?;
    stream_with_vault_cancellable(&vault, &request, &client, cancel_token, |chunk| {
        let _ = app_handle.emit("ai-stream-chunk", &chunk);
    })
    .await
}

#[tauri::command]
pub async fn ai_list_ollama_models(
    base_url: Option<String>,
) -> Result<Vec<OllamaModelInfo>, AiCommandError> {
    let client = OllamaChatClient::new()?;
    list_ollama_models_with_transport(base_url.as_deref(), &client).await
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
