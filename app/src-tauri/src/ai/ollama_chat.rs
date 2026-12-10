use crate::ai::cancellation::CancelToken;
use crate::ai::gemini_chat::{
    AiCommandError, AiErrorCode, ByteChunkStream, GenerateContentRequest, GenerateContentResponse,
    GenerateFuture, GenerateTransport, OllamaOptionsInput, OpenStreamFuture, StreamChunk,
    StreamGenerateTransport, ToolCallPayload,
};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

pub const DEFAULT_OLLAMA_BASE_URL: &str = "http://localhost:11434";
pub const OLLAMA_GENERATE_TIMEOUT_SECS: u64 = 120;
pub const OLLAMA_TAGS_TIMEOUT_SECS: u64 = 10;
pub const OLLAMA_SHOW_TIMEOUT_SECS: u64 = 5;
pub const DEFAULT_OLLAMA_NUM_CTX: u32 = 4096;
pub const DEFAULT_OLLAMA_NUM_PREDICT: u32 = 1024;
pub const OLLAMA_NUM_CTX_MIN: u32 = 512;
pub const OLLAMA_NUM_CTX_MAX: u32 = 131072;
pub const OLLAMA_NUM_PREDICT_MIN: u32 = 64;
pub const OLLAMA_NUM_PREDICT_MAX: u32 = 16384;
pub const OLLAMA_NUM_THREAD_MIN: u32 = 1;
pub const OLLAMA_NUM_THREAD_MAX: u32 = 128;
pub const OLLAMA_NUM_GPU_MAX: u32 = 999;

pub fn build_ollama_options_value(input: Option<&OllamaOptionsInput>) -> Value {
    let num_ctx = input
        .and_then(|o| o.num_ctx)
        .unwrap_or(DEFAULT_OLLAMA_NUM_CTX)
        .clamp(OLLAMA_NUM_CTX_MIN, OLLAMA_NUM_CTX_MAX);
    let num_predict = input
        .and_then(|o| o.num_predict)
        .unwrap_or(DEFAULT_OLLAMA_NUM_PREDICT)
        .clamp(OLLAMA_NUM_PREDICT_MIN, OLLAMA_NUM_PREDICT_MAX);

    let mut map = serde_json::Map::new();
    map.insert("num_ctx".to_string(), json!(num_ctx));
    map.insert("num_predict".to_string(), json!(num_predict));

    if let Some(num_thread) = input.and_then(|o| o.num_thread) {
        map.insert(
            "num_thread".to_string(),
            json!(num_thread.clamp(OLLAMA_NUM_THREAD_MIN, OLLAMA_NUM_THREAD_MAX)),
        );
    }

    if let Some(num_gpu) = input.and_then(|o| o.num_gpu) {
        map.insert("num_gpu".to_string(), json!(num_gpu.min(OLLAMA_NUM_GPU_MAX)));
    }

    Value::Object(map)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaModelInfo {
    pub id: String,
    pub name: String,
    pub display_name: String,
    #[serde(default)]
    pub size_bytes: u64,
    #[serde(default)]
    pub parameter_size: String,
    #[serde(default)]
    pub family: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capabilities: Option<Vec<String>>,
    #[serde(default)]
    pub supports_tools: Option<bool>,
}

pub type TagsFuture<'a> = Pin<Box<dyn Future<Output = Result<String, AiCommandError>> + Send + 'a>>;

pub trait OllamaTagsTransport: Send + Sync {
    fn fetch_tags<'a>(&'a self, url: &'a str) -> TagsFuture<'a>;

    fn fetch_show<'a>(&'a self, _url: &'a str, _model_name: &'a str) -> TagsFuture<'a> {
        Box::pin(async { Ok("{}".to_string()) })
    }
}

/// Validates that `base_url` is a valid HTTP/HTTPS loopback URL (`localhost`, `127.0.0.1`, `[::1]`)
/// and returns it normalized without a trailing slash.
pub fn validate_ollama_base_url(base_url: Option<&str>) -> Result<String, AiCommandError> {
    let raw = base_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_OLLAMA_BASE_URL);

    let parsed = reqwest::Url::parse(raw).map_err(|_| {
        AiCommandError::new(
            AiErrorCode::BadRequest,
            "URL do Ollama inválida. Use um endereço local como http://localhost:11434.",
        )
    })?;

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "URL do Ollama deve usar http:// ou https://.",
        ));
    }

    let host = parsed.host_str().unwrap_or("");
    let is_loopback = matches!(host, "localhost" | "127.0.0.1" | "::1" | "[::1]");
    if !is_loopback {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Por segurança, o Ollama aceita apenas endereços locais (localhost, 127.0.0.1 ou [::1]).",
        ));
    }

    Ok(raw.trim_end_matches('/').to_string())
}

pub fn build_ollama_chat_url(base_url: Option<&str>) -> Result<String, AiCommandError> {
    let base = validate_ollama_base_url(base_url)?;
    Ok(format!("{}/api/chat", base))
}

pub fn build_ollama_tags_url(base_url: Option<&str>) -> Result<String, AiCommandError> {
    let base = validate_ollama_base_url(base_url)?;
    Ok(format!("{}/api/tags", base))
}

pub fn build_ollama_show_url(base_url: Option<&str>) -> Result<String, AiCommandError> {
    let base = validate_ollama_base_url(base_url)?;
    Ok(format!("{}/api/show", base))
}

/// Builds the Ollama `/api/chat` JSON payload.
/// Maps `system_instruction` + `rag_context` to a `system` message, `history` + `user_prompt` +
/// `tool_turns` to `messages`, and `tool_declarations` to `tools` (when `include_tools` is true).
pub fn build_ollama_chat_payload(request: &GenerateContentRequest, include_tools: bool) -> Value {
    let mut messages = Vec::new();

    let mut system_parts = Vec::new();
    let trimmed_sys = request.system_instruction.trim();
    if !trimmed_sys.is_empty() {
        system_parts.push(trimmed_sys.to_string());
    }

    if !request.rag_context.is_empty() {
        let mut rag_block = String::from(
            "Fontes recuperadas dos materiais de estudo do usuário (cite o título e a seção ao utilizar):",
        );
        for (idx, chunk) in request.rag_context.iter().enumerate() {
            let heading = if chunk.heading_path.trim().is_empty() {
                "Seção geral"
            } else {
                chunk.heading_path.trim()
            };
            rag_block.push_str(&format!(
                "\n\n[Fonte {}] {} — {}\n{}",
                idx + 1,
                chunk.material_title.trim(),
                heading,
                chunk.excerpt.trim()
            ));
        }
        system_parts.push(rag_block);
    }

    if !system_parts.is_empty() {
        messages.push(json!({
            "role": "system",
            "content": system_parts.join("\n\n")
        }));
    }

    for turn in &request.history {
        let text = turn.content.trim();
        if text.is_empty() {
            continue;
        }
        let role = match turn.role.trim().to_ascii_lowercase().as_str() {
            "assistant" | "model" => "assistant",
            _ => "user",
        };
        messages.push(json!({
            "role": role,
            "content": text
        }));
    }

    messages.push(json!({
        "role": "user",
        "content": request.user_prompt.trim()
    }));

    for turn in &request.tool_turns {
        if !turn.calls.is_empty() {
            messages.push(json!({
                "role": "assistant",
                "content": "",
                "tool_calls": turn
                    .calls
                    .iter()
                    .map(|c| json!({
                        "function": {
                            "name": c.name,
                            "arguments": c.args
                        }
                    }))
                    .collect::<Vec<_>>()
            }));
        }
        for res in &turn.results {
            messages.push(json!({
                "role": "tool",
                "content": res.result.to_string()
            }));
        }
    }

    let mut payload = json!({
        "model": request.model_id.trim(),
        "messages": messages,
        "stream": false,
        "options": build_ollama_options_value(request.ollama_options.as_ref())
    });

    if include_tools && !request.tool_declarations.is_empty() {
        payload["tools"] = json!(request
            .tool_declarations
            .iter()
            .map(|t| json!({
                "type": "function",
                "function": {
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters_schema
                }
            }))
            .collect::<Vec<_>>());
    }

    payload
}

/// Builds the Ollama `/api/chat` JSON payload with `"stream": true`.
pub fn build_ollama_chat_stream_payload(
    request: &GenerateContentRequest,
    include_tools: bool,
) -> Value {
    let mut payload = build_ollama_chat_payload(request, include_tools);
    payload["stream"] = json!(true);
    payload
}

#[derive(Debug, Deserialize)]
struct RawOllamaStreamLine {
    message: Option<RawOllamaMessage>,
    #[serde(default)]
    done: bool,
    error: Option<String>,
}

/// Parses a single NDJSON line from Ollama `/api/chat` streaming mode.
pub fn parse_ollama_stream_line(line: &str) -> Result<Option<StreamChunk>, AiCommandError> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let parsed: RawOllamaStreamLine = serde_json::from_str(trimmed).map_err(|e| {
        eprintln!("[ai][ollama] malformed stream NDJSON line: {}", e);
        AiCommandError::new(
            AiErrorCode::MalformedResponse,
            "Recebemos um fragmento inesperado do Ollama local. Tente novamente.",
        )
    })?;

    if let Some(err_msg) = parsed.error {
        if !err_msg.trim().is_empty() {
            eprintln!("[ai][ollama] stream error: {}", err_msg);
            return Err(AiCommandError::new(
                AiErrorCode::BadRequest,
                "O Ollama local não conseguiu processar a solicitação. Verifique se o modelo está instalado.",
            ));
        }
    }

    let (delta, tool_calls) = match parsed.message {
        Some(msg) => {
            let calls = msg
                .tool_calls
                .into_iter()
                .map(|tc| ToolCallPayload {
                    call_id: None,
                    name: tc.function.name,
                    args: tc.function.arguments,
                    opaque_metadata: None,
                })
                .collect();
            (msg.content, calls)
        }
        None => (String::new(), Vec::new()),
    };

    Ok(Some(StreamChunk {
        delta,
        done: parsed.done,
        tool_calls,
    }))
}

/// Parses a complete NDJSON stream body from Ollama into ordered `StreamChunk`s.
pub fn parse_ollama_ndjson_stream(ndjson_body: &str) -> Result<Vec<StreamChunk>, AiCommandError> {
    let mut chunks = Vec::new();
    for line in ndjson_body.lines() {
        if let Some(chunk) = parse_ollama_stream_line(line)? {
            chunks.push(chunk);
        }
    }
    if chunks.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo Ollama retornou um stream vazio. Tente novamente.",
        ));
    }
    Ok(chunks)
}

/// Streams content from Ollama `/api/chat` (`stream: true`), invoking `on_chunk` for each parsed chunk.
pub async fn stream_with_ollama<F>(
    request: &GenerateContentRequest,
    transport: &dyn GenerateTransport,
    mut on_chunk: F,
) -> Result<GenerateContentResponse, AiCommandError>
where
    F: FnMut(StreamChunk),
{
    if request.user_prompt.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "A mensagem do usuário não pode estar vazia.",
        ));
    }
    if request.model_id.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Selecione um modelo Ollama local em Sync & Ajustes.",
        ));
    }

    let url = build_ollama_chat_url(request.ollama_base_url.as_deref())?;
    let include_tools = !request.tool_declarations.is_empty();
    let payload = build_ollama_chat_stream_payload(request, include_tools);

    let raw_ndjson = match transport.send_generate(&url, "", payload).await {
        Ok(body) => body,
        Err(err)
            if include_tools
                && err.code == AiErrorCode::BadRequest
                && err.message == "OLLAMA_TOOLS_UNSUPPORTED" =>
        {
            let fallback_payload = build_ollama_chat_stream_payload(request, false);
            transport.send_generate(&url, "", fallback_payload).await?
        }
        Err(err) => return Err(err),
    };

    let chunks = parse_ollama_ndjson_stream(&raw_ndjson)?;
    let mut full_text = String::new();
    let mut all_tool_calls = Vec::new();

    for chunk in chunks {
        full_text.push_str(&chunk.delta);
        all_tool_calls.extend(chunk.tool_calls.clone());
        on_chunk(chunk);
    }

    Ok(GenerateContentResponse {
        text: full_text,
        model_id: request.model_id.trim().to_string(),
        tool_calls: all_tool_calls,
    })
}

/// Streams content incrementally from Ollama `/api/chat` (`stream: true`) via `bytes_stream()`,
/// supporting `OLLAMA_TOOLS_UNSUPPORTED` retry and immediate cancellation via `CancelToken`.
pub async fn stream_with_ollama_cancellable<F>(
    request: &GenerateContentRequest,
    transport: &dyn StreamGenerateTransport,
    cancel: Arc<CancelToken>,
    mut on_chunk: F,
) -> Result<GenerateContentResponse, AiCommandError>
where
    F: FnMut(StreamChunk),
{
    if cancel.is_cancelled() {
        return Err(AiCommandError::cancelled());
    }

    if request.user_prompt.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "A mensagem do usuário não pode estar vazia.",
        ));
    }
    if request.model_id.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Selecione um modelo Ollama local em Sync & Ajustes.",
        ));
    }

    let url = build_ollama_chat_url(request.ollama_base_url.as_deref())?;
    let include_tools = !request.tool_declarations.is_empty();
    let payload = build_ollama_chat_stream_payload(request, include_tools);

    let first_open = {
        let cancel_fut = std::pin::pin!(cancel.cancelled());
        let open_fut = std::pin::pin!(transport.open_stream(&url, "", payload));
        match futures_util::future::select(cancel_fut, open_fut).await {
            futures_util::future::Either::Left((_, _)) => return Err(AiCommandError::cancelled()),
            futures_util::future::Either::Right((res, _)) => res,
        }
    };

    let mut stream = match first_open {
        Ok(s) => s,
        Err(err)
            if include_tools
                && err.code == AiErrorCode::BadRequest
                && err.message == "OLLAMA_TOOLS_UNSUPPORTED" =>
        {
            if cancel.is_cancelled() {
                return Err(AiCommandError::cancelled());
            }
            let fallback_payload = build_ollama_chat_stream_payload(request, false);
            let cancel_fut = std::pin::pin!(cancel.cancelled());
            let open_fut = std::pin::pin!(transport.open_stream(&url, "", fallback_payload));
            match futures_util::future::select(cancel_fut, open_fut).await {
                futures_util::future::Either::Left((_, _)) => return Err(AiCommandError::cancelled()),
                futures_util::future::Either::Right((res, _)) => res?,
            }
        }
        Err(err) => return Err(err),
    };

    let mut pending_bytes: Vec<u8> = Vec::new();
    let mut full_text = String::new();
    let mut all_tool_calls = Vec::new();

    loop {
        let next_item = {
            let cancel_fut = std::pin::pin!(cancel.cancelled());
            let next_fut = std::pin::pin!(stream.next());
            match futures_util::future::select(cancel_fut, next_fut).await {
                futures_util::future::Either::Left((_, _)) => {
                    drop(stream);
                    return Err(AiCommandError::cancelled());
                }
                futures_util::future::Either::Right((item, _)) => item,
            }
        };

        match next_item {
            Some(Ok(chunk_bytes)) => {
                pending_bytes.extend_from_slice(&chunk_bytes);
                while let Some(newline_pos) = pending_bytes.iter().position(|&b| b == b'\n') {
                    if cancel.is_cancelled() {
                        drop(stream);
                        return Err(AiCommandError::cancelled());
                    }
                    let line_bytes: Vec<u8> = pending_bytes.drain(..=newline_pos).collect();
                    let line = String::from_utf8_lossy(&line_bytes);
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if let Some(chunk) = parse_ollama_stream_line(trimmed)? {
                        full_text.push_str(&chunk.delta);
                        all_tool_calls.extend(chunk.tool_calls.clone());
                        on_chunk(chunk);
                    }
                }
            }
            Some(Err(err)) => return Err(err),
            None => break,
        }
    }

    if !pending_bytes.is_empty() {
        let line = String::from_utf8_lossy(&pending_bytes);
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            if let Some(chunk) = parse_ollama_stream_line(trimmed)? {
                full_text.push_str(&chunk.delta);
                all_tool_calls.extend(chunk.tool_calls.clone());
                on_chunk(chunk);
            }
        }
    }

    if cancel.is_cancelled() {
        return Err(AiCommandError::cancelled());
    }

    if full_text.is_empty() && all_tool_calls.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo Ollama retornou um stream vazio. Tente novamente.",
        ));
    }

    Ok(GenerateContentResponse {
        text: full_text,
        model_id: request.model_id.trim().to_string(),
        tool_calls: all_tool_calls,
    })
}

#[derive(Debug, Deserialize)]
struct RawOllamaChatResponse {
    message: Option<RawOllamaMessage>,
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawOllamaMessage {
    #[serde(default)]
    content: String,
    #[serde(default)]
    tool_calls: Vec<RawOllamaToolCall>,
}

#[derive(Debug, Deserialize)]
struct RawOllamaToolCall {
    function: RawOllamaToolFunction,
}

#[derive(Debug, Deserialize)]
struct RawOllamaToolFunction {
    name: String,
    #[serde(default)]
    arguments: Value,
}

pub fn parse_ollama_chat_response(
    json_str: &str,
) -> Result<(String, Vec<ToolCallPayload>), AiCommandError> {
    let parsed: RawOllamaChatResponse = serde_json::from_str(json_str).map_err(|e| {
        eprintln!("[ai][ollama] malformed chat JSON: {}", e);
        AiCommandError::new(
            AiErrorCode::MalformedResponse,
            "Recebemos uma resposta inesperada do Ollama local. Tente novamente.",
        )
    })?;

    if let Some(err_msg) = parsed.error {
        if !err_msg.trim().is_empty() {
            eprintln!("[ai][ollama] response error: {}", err_msg);
            return Err(AiCommandError::new(
                AiErrorCode::BadRequest,
                "O Ollama local não conseguiu processar a solicitação. Verifique se o modelo está instalado.",
            ));
        }
    }

    let message = parsed.message.ok_or_else(|| {
        AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo Ollama retornou uma resposta vazia. Tente novamente.",
        )
    })?;

    let tool_calls: Vec<ToolCallPayload> = message
        .tool_calls
        .into_iter()
        .map(|tc| ToolCallPayload {
            call_id: None,
            name: tc.function.name,
            args: tc.function.arguments,
            opaque_metadata: None,
        })
        .collect();

    if message.content.trim().is_empty() && tool_calls.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo Ollama retornou uma resposta vazia. Tente novamente.",
        ));
    }

    Ok((message.content, tool_calls))
}

#[derive(Debug, Deserialize)]
struct RawOllamaTagsResponse {
    #[serde(default)]
    models: Vec<RawOllamaTagModel>,
}

#[derive(Debug, Deserialize)]
struct RawOllamaTagModel {
    name: String,
    #[serde(default)]
    size: u64,
    details: Option<RawOllamaModelDetails>,
}

#[derive(Debug, Deserialize)]
struct RawOllamaModelDetails {
    #[serde(default)]
    parameter_size: String,
    #[serde(default)]
    family: String,
}

pub fn parse_ollama_tags_response(json_str: &str) -> Result<Vec<OllamaModelInfo>, AiCommandError> {
    let parsed: RawOllamaTagsResponse = serde_json::from_str(json_str).map_err(|e| {
        eprintln!("[ai][ollama] malformed /api/tags JSON: {}", e);
        AiCommandError::new(
            AiErrorCode::MalformedResponse,
            "Não foi possível ler a lista de modelos do Ollama local.",
        )
    })?;

    if parsed.models.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "Nenhum modelo encontrado no Ollama local. Execute `ollama pull llama3.2` no terminal e atualize a lista.",
        ));
    }

    Ok(parsed
        .models
        .into_iter()
        .map(|m| {
            let details = m.details.unwrap_or(RawOllamaModelDetails {
                parameter_size: String::new(),
                family: String::new(),
            });
            let display = if details.parameter_size.is_empty() {
                m.name.clone()
            } else {
                format!("{} ({})", m.name, details.parameter_size)
            };
            OllamaModelInfo {
                id: m.name.clone(),
                name: m.name,
                display_name: display,
                size_bytes: m.size,
                parameter_size: details.parameter_size,
                family: details.family,
                capabilities: None,
                supports_tools: None,
            }
        })
        .collect())
}

#[derive(Debug, Deserialize)]
struct RawOllamaShowResponse {
    #[serde(default)]
    capabilities: Option<Vec<String>>,
}

pub fn parse_ollama_show_capabilities(json_str: &str) -> (Option<Vec<String>>, Option<bool>) {
    let Ok(parsed) = serde_json::from_str::<RawOllamaShowResponse>(json_str) else {
        return (None, None);
    };
    let Some(raw_caps) = parsed.capabilities else {
        return (None, None);
    };
    let caps: Vec<String> = raw_caps
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let supports_tools = caps.iter().any(|c| c.eq_ignore_ascii_case("tools"));
    (Some(caps), Some(supports_tools))
}

pub fn map_ollama_http_error(status: reqwest::StatusCode, raw_body: &str) -> AiCommandError {
    let excerpt: String = raw_body.chars().take(400).collect();
    if !excerpt.trim().is_empty() {
        eprintln!(
            "[ai][ollama] HTTP {} error body: {}",
            status.as_u16(),
            excerpt
        );
    }

    let lower = raw_body.to_ascii_lowercase();
    if status == reqwest::StatusCode::BAD_REQUEST && lower.contains("does not support tools") {
        return AiCommandError::new(
            AiErrorCode::BadRequest,
            "OLLAMA_TOOLS_UNSUPPORTED",
        );
    }

    match status.as_u16() {
        404 => AiCommandError::new(
            AiErrorCode::BadRequest,
            "Modelo não encontrado no Ollama local. Verifique o nome do modelo ou baixe-o com `ollama pull`.",
        ),
        408 | 504 => AiCommandError::new(
            AiErrorCode::Timeout,
            "O Ollama local demorou mais do que o esperado para responder. Reduza num_ctx ou num_predict nas configurações avançadas em Sync & Ajustes e tente novamente.",
        ),
        500 | 502 | 503 => AiCommandError::new(
            AiErrorCode::ServerUnavailable,
            "O serviço Ollama local está temporariamente indisponível. Verifique se ele está em execução.",
        ),
        _ => AiCommandError::new(
            AiErrorCode::Unknown,
            "Não foi possível obter resposta do Ollama local. Verifique se o serviço está ativo.",
        ),
    }
}

pub async fn generate_with_ollama(
    request: &GenerateContentRequest,
    transport: &dyn GenerateTransport,
) -> Result<GenerateContentResponse, AiCommandError> {
    if request.user_prompt.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "A mensagem do usuário não pode estar vazia.",
        ));
    }
    if request.model_id.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Selecione um modelo Ollama local em Sync & Ajustes.",
        ));
    }

    let url = build_ollama_chat_url(request.ollama_base_url.as_deref())?;
    let include_tools = !request.tool_declarations.is_empty();
    let payload = build_ollama_chat_payload(request, include_tools);

    let raw_body = match transport.send_generate(&url, "", payload).await {
        Ok(body) => body,
        Err(err)
            if include_tools
                && err.code == AiErrorCode::BadRequest
                && err.message == "OLLAMA_TOOLS_UNSUPPORTED" =>
        {
            eprintln!(
                "[ai][ollama] model '{}' does not support tools; retrying text-only",
                request.model_id.trim()
            );
            let fallback_payload = build_ollama_chat_payload(request, false);
            transport.send_generate(&url, "", fallback_payload).await?
        }
        Err(err) => return Err(err),
    };

    let (text, tool_calls) = parse_ollama_chat_response(&raw_body)?;

    Ok(GenerateContentResponse {
        text,
        model_id: request.model_id.trim().to_string(),
        tool_calls,
    })
}

pub async fn list_ollama_models_with_transport(
    base_url: Option<&str>,
    transport: &dyn OllamaTagsTransport,
) -> Result<Vec<OllamaModelInfo>, AiCommandError> {
    let url = build_ollama_tags_url(base_url)?;
    let raw_body = transport.fetch_tags(&url).await?;
    let mut models = parse_ollama_tags_response(&raw_body)?;
    let show_url = build_ollama_show_url(base_url)?;

    for model in &mut models {
        match transport.fetch_show(&show_url, &model.name).await {
            Ok(show_body) => {
                let (caps, supports_tools) = parse_ollama_show_capabilities(&show_body);
                model.capabilities = caps;
                model.supports_tools = supports_tools;
            }
            Err(err) if err.code == AiErrorCode::Network => {
                eprintln!(
                    "[ai][ollama] /api/show network error for {}: {}",
                    model.name, err.message
                );
                break;
            }
            Err(err) => {
                eprintln!(
                    "[ai][ollama] /api/show error for {}: {}",
                    model.name, err.message
                );
            }
        }
    }

    Ok(models)
}

#[derive(Clone)]
pub struct OllamaChatClient {
    client: reqwest::Client,
    tags_client: reqwest::Client,
}

impl OllamaChatClient {
    pub fn new() -> Result<Self, AiCommandError> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(OLLAMA_GENERATE_TIMEOUT_SECS))
            .build()
            .map_err(|e| {
                eprintln!("[ai][ollama] failed to build HTTP client: {}", e);
                AiCommandError::new(
                    AiErrorCode::Unknown,
                    "Não foi possível inicializar a conexão com o Ollama local.",
                )
            })?;

        let tags_client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(OLLAMA_TAGS_TIMEOUT_SECS))
            .build()
            .map_err(|e| {
                eprintln!("[ai][ollama] failed to build tags HTTP client: {}", e);
                AiCommandError::new(
                    AiErrorCode::Unknown,
                    "Não foi possível inicializar a conexão com o Ollama local.",
                )
            })?;

        Ok(Self {
            client,
            tags_client,
        })
    }
}

impl GenerateTransport for OllamaChatClient {
    fn send_generate<'a>(
        &'a self,
        url: &'a str,
        _api_key: &'a str,
        payload: Value,
    ) -> GenerateFuture<'a> {
        Box::pin(async move {
            let resp = self
                .client
                .post(url)
                .json(&payload)
                .send()
                .await
                .map_err(|e| {
                    eprintln!("[ai][ollama] transport error: {}", e);
                    if e.is_timeout() {
                        AiCommandError::new(
                            AiErrorCode::Timeout,
                            "O Ollama local demorou mais do que o esperado para responder. Reduza num_ctx ou num_predict nas configurações avançadas em Sync & Ajustes e tente novamente.",
                        )
                    } else {
                        AiCommandError::new(
                            AiErrorCode::Network,
                            "Não foi possível conectar ao Ollama local. Verifique se o Ollama está em execução (http://localhost:11434).",
                        )
                    }
                })?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_ollama_http_error(status, &body));
            }

            resp.text().await.map_err(|e| {
                eprintln!("[ai][ollama] body read error: {}", e);
                AiCommandError::new(
                    AiErrorCode::Network,
                    "Falha ao ler resposta do Ollama local. Tente novamente.",
                )
            })
        })
    }
}

impl StreamGenerateTransport for OllamaChatClient {
    fn open_stream<'a>(
        &'a self,
        url: &'a str,
        _api_key: &'a str,
        payload: Value,
    ) -> OpenStreamFuture<'a> {
        Box::pin(async move {
            let resp = self
                .client
                .post(url)
                .json(&payload)
                .send()
                .await
                .map_err(|e| {
                    eprintln!("[ai][ollama] transport error: {}", e);
                    if e.is_timeout() {
                        AiCommandError::new(
                            AiErrorCode::Timeout,
                            "O Ollama local demorou mais do que o esperado para responder. Reduza num_ctx ou num_predict nas configurações avançadas em Sync & Ajustes e tente novamente.",
                        )
                    } else {
                        AiCommandError::new(
                            AiErrorCode::Network,
                            "Não foi possível conectar ao Ollama local. Verifique se o Ollama está em execução (http://localhost:11434).",
                        )
                    }
                })?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_ollama_http_error(status, &body));
            }

            let stream = resp.bytes_stream().map(|res| {
                res.map_err(|e| {
                    eprintln!("[ai][ollama] stream read error: {}", e);
                    AiCommandError::new(
                        AiErrorCode::Network,
                        "Falha ao ler stream do Ollama local. Tente novamente.",
                    )
                })
            });

            Ok(Box::pin(stream) as ByteChunkStream)
        })
    }
}

impl OllamaTagsTransport for OllamaChatClient {
    fn fetch_tags<'a>(&'a self, url: &'a str) -> TagsFuture<'a> {
        Box::pin(async move {
            let resp = self.tags_client.get(url).send().await.map_err(|e| {
                eprintln!("[ai][ollama] /api/tags error: {}", e);
                if e.is_timeout() {
                    AiCommandError::new(
                        AiErrorCode::Timeout,
                        "O Ollama local demorou para responder ao listar modelos.",
                    )
                } else {
                    AiCommandError::new(
                        AiErrorCode::Network,
                        "Ollama local offline ou inacessível. Inicie o serviço Ollama e tente novamente.",
                    )
                }
            })?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_ollama_http_error(status, &body));
            }

            resp.text().await.map_err(|e| {
                eprintln!("[ai][ollama] /api/tags read error: {}", e);
                AiCommandError::new(
                    AiErrorCode::Network,
                    "Falha ao ler lista de modelos do Ollama local.",
                )
            })
        })
    }

    fn fetch_show<'a>(&'a self, url: &'a str, model_name: &'a str) -> TagsFuture<'a> {
        Box::pin(async move {
            let resp = self
                .tags_client
                .post(url)
                .timeout(Duration::from_secs(OLLAMA_SHOW_TIMEOUT_SECS))
                .json(&json!({ "model": model_name }))
                .send()
                .await
                .map_err(|e| {
                    eprintln!("[ai][ollama] /api/show error: {}", e);
                    if e.is_timeout() {
                        AiCommandError::new(
                            AiErrorCode::Timeout,
                            "O Ollama local demorou para responder ao consultar capacidades do modelo.",
                        )
                    } else {
                        AiCommandError::new(
                            AiErrorCode::Network,
                            "Ollama local offline ou inacessível ao consultar capacidades do modelo.",
                        )
                    }
                })?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_ollama_http_error(status, &body));
            }

            resp.text().await.map_err(|e| {
                eprintln!("[ai][ollama] /api/show read error: {}", e);
                AiCommandError::new(
                    AiErrorCode::Network,
                    "Falha ao ler capacidades do modelo no Ollama local.",
                )
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::gemini_chat::{ChatTurnInput, RagContextChunkInput, ToolDeclarationInput};
    use std::sync::Mutex;

    #[test]
    fn build_ollama_chat_payload_always_includes_safe_default_options() {
        let req = GenerateContentRequest {
            model_id: "qwen2.5:1.5b".to_string(),
            system_instruction: "Tutor".to_string(),
            user_prompt: "Oi".to_string(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: Some("ollama".to_string()),
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let payload = build_ollama_chat_payload(&req, false);
        assert_eq!(payload["options"]["num_ctx"], DEFAULT_OLLAMA_NUM_CTX);
        assert_eq!(payload["options"]["num_predict"], DEFAULT_OLLAMA_NUM_PREDICT);
        assert!(payload["options"].get("num_thread").is_none());
        assert!(payload["options"].get("num_gpu").is_none());

        let stream_payload = build_ollama_chat_stream_payload(&req, false);
        assert_eq!(stream_payload["stream"], true);
        assert_eq!(stream_payload["options"]["num_ctx"], DEFAULT_OLLAMA_NUM_CTX);
        assert_eq!(stream_payload["options"]["num_predict"], DEFAULT_OLLAMA_NUM_PREDICT);
    }

    #[test]
    fn build_ollama_options_applies_overrides_preserves_zero_gpu_and_clamps_bounds() {
        let opts = OllamaOptionsInput {
            num_ctx: Some(8192),
            num_predict: Some(2048),
            num_thread: Some(6),
            num_gpu: Some(0),
        };
        let resolved = build_ollama_options_value(Some(&opts));
        assert_eq!(resolved["num_ctx"], 8192);
        assert_eq!(resolved["num_predict"], 2048);
        assert_eq!(resolved["num_thread"], 6);
        assert_eq!(resolved["num_gpu"], 0);

        let extreme = OllamaOptionsInput {
            num_ctx: Some(10),
            num_predict: Some(999_999),
            num_thread: Some(0),
            num_gpu: Some(5000),
        };
        let clamped = build_ollama_options_value(Some(&extreme));
        assert_eq!(clamped["num_ctx"], OLLAMA_NUM_CTX_MIN);
        assert_eq!(clamped["num_predict"], OLLAMA_NUM_PREDICT_MAX);
        assert_eq!(clamped["num_thread"], OLLAMA_NUM_THREAD_MIN);
        assert_eq!(clamped["num_gpu"], OLLAMA_NUM_GPU_MAX);
    }

    #[test]
    fn map_ollama_timeout_error_includes_actionable_resource_guidance() {
        let err = map_ollama_http_error(reqwest::StatusCode::GATEWAY_TIMEOUT, "");
        assert_eq!(err.code, AiErrorCode::Timeout);
        assert!(err.message.contains("num_ctx") || err.message.contains("num_predict"));
        assert!(err.message.contains("Sync & Ajustes"));
    }

    struct SequencedMockTransport {
        responses: Mutex<Vec<Result<String, AiCommandError>>>,
        captured_payloads: Mutex<Vec<Value>>,
    }

    impl SequencedMockTransport {
        fn new(responses: Vec<Result<String, AiCommandError>>) -> Self {
            Self {
                responses: Mutex::new(responses),
                captured_payloads: Mutex::new(Vec::new()),
            }
        }
    }

    impl GenerateTransport for SequencedMockTransport {
        fn send_generate<'a>(
            &'a self,
            _url: &'a str,
            _api_key: &'a str,
            payload: Value,
        ) -> GenerateFuture<'a> {
            self.captured_payloads.lock().unwrap().push(payload);
            let next = self.responses.lock().unwrap().remove(0);
            Box::pin(async move { next })
        }
    }

    struct MockTagsTransport {
        result: Result<String, AiCommandError>,
    }

    impl OllamaTagsTransport for MockTagsTransport {
        fn fetch_tags<'a>(&'a self, _url: &'a str) -> TagsFuture<'a> {
            let res = self.result.clone();
            Box::pin(async move { res })
        }
    }

    fn run_async<F: Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("tokio runtime")
            .block_on(f)
    }

    #[test]
    fn validate_ollama_base_url_enforces_loopback_only() {
        assert_eq!(
            validate_ollama_base_url(None).expect("default localhost"),
            "http://localhost:11434"
        );
        assert_eq!(
            validate_ollama_base_url(Some("http://127.0.0.1:11434/")).expect("127.0.0.1"),
            "http://127.0.0.1:11434"
        );
        assert_eq!(
            validate_ollama_base_url(Some("http://[::1]:11434")).expect("ipv6 loopback"),
            "http://[::1]:11434"
        );

        let remote_err = validate_ollama_base_url(Some("http://192.168.1.50:11434"))
            .expect_err("non-loopback must fail");
        assert_eq!(remote_err.code, AiErrorCode::BadRequest);

        let external_err = validate_ollama_base_url(Some("https://evil.example.com"))
            .expect_err("external host must fail");
        assert_eq!(external_err.code, AiErrorCode::BadRequest);
    }

    #[test]
    fn build_ollama_chat_payload_maps_system_history_rag_and_tools() {
        let req = GenerateContentRequest {
            model_id: "llama3.2".to_string(),
            system_instruction: "Regra Anti-Spoiler AI-03".to_string(),
            user_prompt: "Explique controle difuso.".to_string(),
            history: vec![
                ChatTurnInput {
                    role: "user".to_string(),
                    content: "Oi".to_string(),
                },
                ChatTurnInput {
                    role: "assistant".to_string(),
                    content: "Olá!".to_string(),
                },
            ],
            rag_context: vec![RagContextChunkInput {
                material_title: "Constitucional.pdf".to_string(),
                heading_path: "Cap 1".to_string(),
                excerpt: "Controle difuso é exercido por qualquer juiz.".to_string(),
            }],
            tool_declarations: vec![ToolDeclarationInput {
                name: "search_rag".to_string(),
                description: "Busca no RAG".to_string(),
                parameters_schema: json!({ "type": "object" }),
            }],
            tool_turns: vec![],
            provider: Some("ollama".to_string()),
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let payload = build_ollama_chat_payload(&req, true);
        assert_eq!(payload["model"], "llama3.2");
        assert_eq!(payload["stream"], false);
        assert_eq!(payload["messages"][0]["role"], "system");
        assert!(payload["messages"][0]["content"]
            .as_str()
            .unwrap()
            .contains("Constitucional.pdf"));
        assert_eq!(payload["messages"][1]["role"], "user");
        assert_eq!(payload["messages"][2]["role"], "assistant");
        assert_eq!(payload["messages"][3]["role"], "user");
        assert_eq!(payload["tools"][0]["function"]["name"], "search_rag");
    }

    #[test]
    fn generate_with_ollama_parses_tool_calls_and_degrades_gracefully_when_tools_unsupported() {
        run_async(async {
            let req = GenerateContentRequest {
                model_id: "phi3:mini".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Olá".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![ToolDeclarationInput {
                    name: "search_rag".to_string(),
                    description: "Busca".to_string(),
                    parameters_schema: json!({ "type": "object" }),
                }],
                tool_turns: vec![],
                provider: Some("ollama".to_string()),
                ollama_base_url: Some("http://127.0.0.1:11434".to_string()),
                ollama_options: None,
                request_id: None,
            };

            let transport = SequencedMockTransport::new(vec![
                Err(AiCommandError::new(
                    AiErrorCode::BadRequest,
                    "OLLAMA_TOOLS_UNSUPPORTED",
                )),
                Ok(r#"{"message":{"role":"assistant","content":"Resposta em texto puro."}}"#
                    .to_string()),
            ]);

            let resp = generate_with_ollama(&req, &transport)
                .await
                .expect("should fallback to text-only");
            assert_eq!(resp.text, "Resposta em texto puro.");
            assert!(resp.tool_calls.is_empty());

            let payloads = transport.captured_payloads.lock().unwrap();
            assert_eq!(payloads.len(), 2);
            assert!(payloads[0].get("tools").is_some());
            assert!(payloads[1].get("tools").is_none());
        });
    }

    #[test]
    fn list_ollama_models_parses_tags_and_handles_empty_and_offline() {
        run_async(async {
            let ok_transport = MockTagsTransport {
                result: Ok(r#"{
                    "models": [
                        {
                            "name": "llama3.2:latest",
                            "size": 2000000000,
                            "details": { "parameter_size": "3B", "family": "llama" }
                        }
                    ]
                }"#
                .to_string()),
            };
            let models = list_ollama_models_with_transport(None, &ok_transport)
                .await
                .expect("parses models");
            assert_eq!(models.len(), 1);
            assert_eq!(models[0].id, "llama3.2:latest");
            assert_eq!(models[0].display_name, "llama3.2:latest (3B)");

            let empty_transport = MockTagsTransport {
                result: Ok(r#"{"models":[]}"#.to_string()),
            };
            let empty_err = list_ollama_models_with_transport(None, &empty_transport)
                .await
                .expect_err("empty must error");
            assert_eq!(empty_err.code, AiErrorCode::EmptyResponse);
            assert!(empty_err.message.contains("ollama pull"));
        });
    }

    #[test]
    fn stream_with_ollama_parses_ndjson_chunks_and_sets_stream_true() {
        run_async(async {
            let req = GenerateContentRequest {
                model_id: "llama3.2".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Oi".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![],
                tool_turns: vec![],
                provider: Some("ollama".to_string()),
                ollama_base_url: Some("http://127.0.0.1:11434".to_string()),
                ollama_options: None,
                request_id: None,
            };

            let ndjson = concat!(
                "{\"message\":{\"role\":\"assistant\",\"content\":\"Olá \"},\"done\":false}\n",
                "{\"message\":{\"role\":\"assistant\",\"content\":\"mundo!\"},\"done\":true}\n"
            );
            let transport = SequencedMockTransport::new(vec![Ok(ndjson.to_string())]);
            let mut received = Vec::new();
            let resp = stream_with_ollama(&req, &transport, |c| received.push(c))
                .await
                .expect("ollama stream should succeed");

            assert_eq!(resp.text, "Olá mundo!");
            assert_eq!(received.len(), 2);
            assert!(!received[0].done);
            assert!(received[1].done);

            let payloads = transport.captured_payloads.lock().unwrap();
            assert_eq!(payloads[0]["stream"], true);
        });
    }

    struct MockTagsAndShowTransport {
        tags_result: Result<String, AiCommandError>,
        show_results: std::collections::HashMap<String, Result<String, AiCommandError>>,
        show_calls: std::sync::atomic::AtomicUsize,
    }

    impl MockTagsAndShowTransport {
        fn new(
            tags_result: Result<String, AiCommandError>,
            show_results: Vec<(&str, Result<String, AiCommandError>)>,
        ) -> Self {
            Self {
                tags_result,
                show_results: show_results
                    .into_iter()
                    .map(|(k, v)| (k.to_string(), v))
                    .collect(),
                show_calls: std::sync::atomic::AtomicUsize::new(0),
            }
        }

        fn show_calls(&self) -> usize {
            self.show_calls.load(std::sync::atomic::Ordering::SeqCst)
        }
    }

    impl OllamaTagsTransport for MockTagsAndShowTransport {
        fn fetch_tags<'a>(&'a self, _url: &'a str) -> TagsFuture<'a> {
            let res = self.tags_result.clone();
            Box::pin(async move { res })
        }

        fn fetch_show<'a>(&'a self, _url: &'a str, model_name: &'a str) -> TagsFuture<'a> {
            self.show_calls
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let res = self
                .show_results
                .get(model_name)
                .cloned()
                .unwrap_or_else(|| Ok("{}".to_string()));
            Box::pin(async move { res })
        }
    }

    #[test]
    fn parse_ollama_show_capabilities_distinguishes_tools_no_tools_and_missing() {
        let (caps_yes, sup_yes) =
            parse_ollama_show_capabilities(r#"{"capabilities":["completion","Tools","vision"]}"#);
        assert_eq!(
            caps_yes,
            Some(vec!["completion".into(), "Tools".into(), "vision".into()])
        );
        assert_eq!(sup_yes, Some(true));

        let (caps_no, sup_no) =
            parse_ollama_show_capabilities(r#"{"capabilities":["completion","vision"]}"#);
        assert_eq!(caps_no, Some(vec!["completion".into(), "vision".into()]));
        assert_eq!(sup_no, Some(false));

        let (caps_empty, sup_empty) = parse_ollama_show_capabilities(r#"{"capabilities":[]}"#);
        assert_eq!(caps_empty, Some(vec![]));
        assert_eq!(sup_empty, Some(false));

        assert_eq!(
            parse_ollama_show_capabilities(r#"{"license":"MIT"}"#),
            (None, None)
        );
        assert_eq!(
            parse_ollama_show_capabilities(r#"{"capabilities":null}"#),
            (None, None)
        );
        assert_eq!(parse_ollama_show_capabilities("not-json"), (None, None));
    }

    #[test]
    fn list_ollama_models_enriches_capabilities_and_degrades_gracefully_on_show_errors() {
        run_async(async {
            let mock_transport = MockTagsAndShowTransport::new(
                Ok(r#"{
                    "models": [
                        { "name": "qwen2.5:7b", "size": 1, "details": { "parameter_size": "7B", "family": "qwen2" } },
                        { "name": "gemma3:4b", "size": 2, "details": { "parameter_size": "4B", "family": "gemma3" } },
                        { "name": "legacy:1b", "size": 3, "details": { "parameter_size": "1B", "family": "llama" } },
                        { "name": "broken:1b", "size": 4, "details": { "parameter_size": "1B", "family": "llama" } }
                    ]
                }"#
                .to_string()),
                vec![
                    ("qwen2.5:7b", Ok(r#"{"capabilities":["completion","tools"]}"#.to_string())),
                    ("gemma3:4b", Ok(r#"{"capabilities":["completion","vision"]}"#.to_string())),
                    ("legacy:1b", Ok(r#"{"details":{"family":"llama"}}"#.to_string())),
                    (
                        "broken:1b",
                        Err(AiCommandError::new(
                            AiErrorCode::BadRequest,
                            "bad request",
                        )),
                    ),
                ],
            );

            let models = list_ollama_models_with_transport(None, &mock_transport)
                .await
                .expect("should still succeed on partial /api/show failure");
            assert_eq!(models.len(), 4);
            assert_eq!(models[0].supports_tools, Some(true));
            assert_eq!(models[1].supports_tools, Some(false));
            assert_eq!(models[2].supports_tools, None);
            assert_eq!(models[3].supports_tools, None);

            let json_val = serde_json::to_value(&models[1]).expect("serialize");
            assert_eq!(json_val["supportsTools"], false);
            assert_eq!(json_val["capabilities"], json!(["completion", "vision"]));
            let json_null = serde_json::to_value(&models[2]).expect("serialize");
            assert!(json_null["supportsTools"].is_null());
            assert!(json_null.get("capabilities").is_none());
        });
    }

    #[test]
    fn list_ollama_models_short_circuits_show_loop_on_network_error_and_validates_show_url() {
        assert_eq!(
            build_ollama_show_url(Some("http://127.0.0.1:11434/")).unwrap(),
            "http://127.0.0.1:11434/api/show"
        );
        assert!(build_ollama_show_url(Some("http://169.254.169.254:11434")).is_err());

        run_async(async {
            let network_fail_transport = MockTagsAndShowTransport::new(
                Ok(r#"{
                    "models": [
                        { "name": "m1:latest", "size": 1 },
                        { "name": "m2:latest", "size": 2 },
                        { "name": "m3:latest", "size": 3 }
                    ]
                }"#
                .to_string()),
                vec![(
                    "m1:latest",
                    Err(AiCommandError::new(
                        AiErrorCode::Network,
                        "offline",
                    )),
                )],
            );

            let models = list_ollama_models_with_transport(None, &network_fail_transport)
                .await
                .expect("tags list must still be returned");
            assert_eq!(models.len(), 3);
            assert!(models.iter().all(|m| m.supports_tools.is_none()));
            assert_eq!(network_fail_transport.show_calls(), 1);
        });
    }

    #[test]
    fn stream_with_ollama_cancellable_drops_stream_immediately_on_cancel() {
        run_async(async {
        use bytes::Bytes;
        use futures_util::Stream;
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::task::{Context, Poll};

        struct DropTrackingStream {
            emitted_first: bool,
            dropped: Arc<AtomicBool>,
        }

        impl Drop for DropTrackingStream {
            fn drop(&mut self) {
                self.dropped.store(true, Ordering::SeqCst);
            }
        }

        impl Stream for DropTrackingStream {
            type Item = Result<Bytes, AiCommandError>;

            fn poll_next(mut self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
                if !self.emitted_first {
                    self.emitted_first = true;
                    let line = r#"{"message":{"role":"assistant","content":"Parcial"},"done":false}"#.to_string() + "\n";
                    return Poll::Ready(Some(Ok(Bytes::from(line))));
                }
                Poll::Pending
            }
        }

        struct MockOllamaStreamTransport {
            dropped: Arc<AtomicBool>,
        }

        impl StreamGenerateTransport for MockOllamaStreamTransport {
            fn open_stream<'a>(
                &'a self,
                _url: &'a str,
                _api_key: &'a str,
                _payload: Value,
            ) -> OpenStreamFuture<'a> {
                let dropped = Arc::clone(&self.dropped);
                Box::pin(async move {
                    Ok(Box::pin(DropTrackingStream {
                        emitted_first: false,
                        dropped,
                    }) as ByteChunkStream)
                })
            }
        }

        let dropped = Arc::new(AtomicBool::new(false));
        let transport = MockOllamaStreamTransport {
            dropped: Arc::clone(&dropped),
        };
        let cancel = Arc::new(CancelToken::new());
        let cancel_clone = Arc::clone(&cancel);

        let request = GenerateContentRequest {
            model_id: "llama3.1:8b".into(),
            system_instruction: "Sys".into(),
            user_prompt: "Pergunta".into(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: Some("ollama".into()),
            ollama_base_url: None,
            ollama_options: None,
            request_id: Some("req-ollama-drop".into()),
        };

        let mut chunks_seen = Vec::new();
        let err = stream_with_ollama_cancellable(&request, &transport, cancel, |chunk| {
            chunks_seen.push(chunk.delta);
            cancel_clone.cancel();
        })
        .await
        .unwrap_err();

        assert_eq!(err.code, AiErrorCode::Cancelled);
        assert_eq!(chunks_seen, vec!["Parcial".to_string()]);
        assert!(dropped.load(Ordering::SeqCst));
        });
    }

    #[test]
    fn stream_with_ollama_cancellable_retries_without_tools_and_aborts_if_cancelled_before_retry() {
        run_async(async {
        use bytes::Bytes;
        use std::sync::atomic::{AtomicUsize, Ordering};

        struct RetryStreamTransport {
            calls: AtomicUsize,
            cancel_on_first_err: Option<Arc<CancelToken>>,
        }

        impl StreamGenerateTransport for RetryStreamTransport {
            fn open_stream<'a>(
                &'a self,
                _url: &'a str,
                _api_key: &'a str,
                payload: Value,
            ) -> OpenStreamFuture<'a> {
                let call_idx = self.calls.fetch_add(1, Ordering::SeqCst);
                let cancel_on_first_err = self.cancel_on_first_err.clone();
                Box::pin(async move {
                    if call_idx == 0 {
                        assert!(payload.get("tools").is_some());
                        if let Some(token) = cancel_on_first_err {
                            token.cancel();
                        }
                        return Err(AiCommandError::new(
                            AiErrorCode::BadRequest,
                            "OLLAMA_TOOLS_UNSUPPORTED",
                        ));
                    }
                    assert!(payload.get("tools").is_none());
                    let line = r#"{"message":{"role":"assistant","content":"Sem tools"},"done":true}"#.to_string() + "\n";
                    let chunks: Vec<Result<Bytes, AiCommandError>> = vec![Ok(Bytes::from(line))];
                    Ok(Box::pin(futures_util::stream::iter(chunks)) as ByteChunkStream)
                })
            }
        }

        let request = GenerateContentRequest {
            model_id: "llama3.1:8b".into(),
            system_instruction: "Sys".into(),
            user_prompt: "Pergunta".into(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![crate::ai::gemini_chat::ToolDeclarationInput {
                name: "get_stats".into(),
                description: "stats".into(),
                parameters_schema: json!({}),
            }],
            tool_turns: vec![],
            provider: Some("ollama".into()),
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let retry_transport = RetryStreamTransport {
            calls: AtomicUsize::new(0),
            cancel_on_first_err: None,
        };
        let resp = stream_with_ollama_cancellable(&request, &retry_transport, Arc::new(CancelToken::new()), |_| {})
            .await
            .unwrap();
        assert_eq!(resp.text, "Sem tools");
        assert_eq!(retry_transport.calls.load(Ordering::SeqCst), 2);

        let cancel = Arc::new(CancelToken::new());
        let aborted_transport = RetryStreamTransport {
            calls: AtomicUsize::new(0),
            cancel_on_first_err: Some(Arc::clone(&cancel)),
        };
        let err = stream_with_ollama_cancellable(&request, &aborted_transport, cancel, |_| {})
            .await
            .unwrap_err();
        assert_eq!(err.code, AiErrorCode::Cancelled);
        assert_eq!(aborted_transport.calls.load(Ordering::SeqCst), 1);
        });
    }
}
