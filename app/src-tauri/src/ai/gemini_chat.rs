use crate::ai::cancellation::CancelToken;
use crate::ai::gemini_client::sanitize_secret;
use crate::security::SecretVault;
use bytes::Bytes;
use futures_util::{Stream, StreamExt};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

pub const GEMINI_API_KEY_REF: &str = "keychain://studyapp/gemini-api-key";
pub const GEMINI_API_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";
pub const GENERATE_TIMEOUT_SECS: u64 = 45;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AiErrorCode {
    InvalidKey,
    RateLimited,
    Network,
    Timeout,
    ServerUnavailable,
    BadRequest,
    SafetyBlocked,
    EmptyResponse,
    MalformedResponse,
    Cancelled,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCommandError {
    pub code: AiErrorCode,
    pub message: String,
}

impl AiCommandError {
    pub fn new(code: AiErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn cancelled() -> Self {
        Self::new(AiErrorCode::Cancelled, "Geração cancelada pelo usuário.")
    }

    pub fn sanitized(mut self, api_key: &str) -> Self {
        self.message = sanitize_secret(&self.message, api_key);
        self
    }
}

impl std::fmt::Display for AiCommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for AiCommandError {}

/// Maps a non-2xx HTTP status from Gemini into a typed `AiCommandError` with a
/// friendly PT-BR message. Raw Google API JSON bodies are NEVER exposed to the
/// frontend — they are logged only after secret redaction.
pub fn map_gemini_http_error(
    status: reqwest::StatusCode,
    raw_body: &str,
    api_key: &str,
) -> AiCommandError {
    let sanitized_body = sanitize_secret(raw_body, api_key);
    let excerpt: String = sanitized_body.chars().take(400).collect();
    if !excerpt.trim().is_empty() {
        eprintln!(
            "[ai][gemini] HTTP {} error body (sanitized): {}",
            status.as_u16(),
            excerpt
        );
    }

    match status.as_u16() {
        401 | 403 => AiCommandError::new(
            AiErrorCode::InvalidKey,
            "Chave de API Gemini inválida ou sem permissão. Verifique em Sync & Ajustes.",
        ),
        400 => {
            let lower = sanitized_body.to_ascii_lowercase();
            if lower.contains("api_key_invalid")
                || lower.contains("api key not valid")
                || lower.contains("invalid api key")
            {
                AiCommandError::new(
                    AiErrorCode::InvalidKey,
                    "Chave de API Gemini inválida. Verifique sua chave em Sync & Ajustes.",
                )
            } else {
                AiCommandError::new(
                    AiErrorCode::BadRequest,
                    "Não foi possível processar a solicitação enviada ao modelo de IA. Tente reformular a mensagem.",
                )
            }
        }
        429 => AiCommandError::new(
            AiErrorCode::RateLimited,
            "Limite de requisições da API Gemini atingido. Aguarde alguns instantes e tente novamente.",
        ),
        408 | 504 => AiCommandError::new(
            AiErrorCode::Timeout,
            "O Tutor demorou mais do que o esperado para responder. Tente novamente.",
        ),
        500 | 502 | 503 => AiCommandError::new(
            AiErrorCode::ServerUnavailable,
            "O serviço de IA está temporariamente indisponível. Tente novamente em instantes.",
        ),
        _ => AiCommandError::new(
            AiErrorCode::Unknown,
            "Não foi possível obter resposta do Tutor agora. Tente novamente.",
        ),
    }
}

pub fn map_reqwest_transport_error(err: &reqwest::Error, api_key: &str) -> AiCommandError {
    let sanitized = sanitize_secret(&err.to_string(), api_key);
    eprintln!("[ai][gemini] transport error (sanitized): {}", sanitized);
    if err.is_timeout() {
        AiCommandError::new(
            AiErrorCode::Timeout,
            "O Tutor demorou mais do que o esperado para responder. Tente novamente.",
        )
    } else {
        AiCommandError::new(
            AiErrorCode::Network,
            "Não foi possível conectar ao serviço de IA. Verifique sua conexão com a internet e tente novamente.",
        )
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurnInput {
    pub role: String, // "user" | "assistant"
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RagContextChunkInput {
    pub material_title: String,
    pub heading_path: String,
    pub excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolDeclarationInput {
    pub name: String,
    pub description: String,
    pub parameters_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolCallPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub call_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub args: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opaque_metadata: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolResultPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub call_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub result: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToolTurnInput {
    #[serde(default)]
    pub calls: Vec<ToolCallPayload>,
    #[serde(default)]
    pub results: Vec<ToolResultPayload>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OllamaOptionsInput {
    #[serde(default)]
    pub num_ctx: Option<u32>,
    #[serde(default)]
    pub num_predict: Option<u32>,
    #[serde(default)]
    pub num_thread: Option<u32>,
    #[serde(default)]
    pub num_gpu: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateContentRequest {
    pub model_id: String,
    pub system_instruction: String,
    pub user_prompt: String,
    #[serde(default)]
    pub history: Vec<ChatTurnInput>,
    #[serde(default)]
    pub rag_context: Vec<RagContextChunkInput>,
    #[serde(default)]
    pub tool_declarations: Vec<ToolDeclarationInput>,
    #[serde(default)]
    pub tool_turns: Vec<ToolTurnInput>,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub ollama_base_url: Option<String>,
    #[serde(default)]
    pub ollama_options: Option<OllamaOptionsInput>,
    #[serde(default)]
    pub request_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GenerateContentResponse {
    pub text: String,
    pub model_id: String,
    #[serde(default)]
    pub tool_calls: Vec<ToolCallPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreamChunk {
    pub delta: String,
    pub done: bool,
    #[serde(default)]
    pub tool_calls: Vec<ToolCallPayload>,
}

pub type GenerateFuture<'a> =
    Pin<Box<dyn Future<Output = Result<String, AiCommandError>> + Send + 'a>>;

pub trait GenerateTransport: Send + Sync {
    fn send_generate<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        payload: Value,
    ) -> GenerateFuture<'a>;
}

pub type ByteChunkStream = Pin<Box<dyn Stream<Item = Result<Bytes, AiCommandError>> + Send>>;

pub type OpenStreamFuture<'a> =
    Pin<Box<dyn Future<Output = Result<ByteChunkStream, AiCommandError>> + Send + 'a>>;

pub trait StreamGenerateTransport: Send + Sync {
    fn open_stream<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        payload: Value,
    ) -> OpenStreamFuture<'a>;
}

fn model_id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[a-zA-Z0-9._-]+$").expect("valid model_id regex"))
}

/// Validates `model_id` strictly against `^[a-zA-Z0-9._-]+$` (and rejects `..`)
/// and builds the Gemini `generateContent` endpoint URL.
/// NEVER includes the API key in the URL.
pub fn build_generate_url(model_id: &str) -> Result<String, AiCommandError> {
    let trimmed = model_id.trim();
    if trimmed.is_empty() || trimmed.contains("..") || !model_id_regex().is_match(trimmed) {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Identificador de modelo Gemini inválido. Use apenas letras, números, '.', '_' ou '-'.",
        ));
    }

    Ok(format!("{}/{}:generateContent", GEMINI_API_BASE_URL, trimmed))
}

/// Validates `model_id` strictly and builds the Gemini `streamGenerateContent?alt=sse` endpoint URL.
/// NEVER includes the API key in the URL.
pub fn build_stream_generate_url(model_id: &str) -> Result<String, AiCommandError> {
    let trimmed = model_id.trim();
    if trimmed.is_empty() || trimmed.contains("..") || !model_id_regex().is_match(trimmed) {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "Identificador de modelo Gemini inválido. Use apenas letras, números, '.', '_' ou '-'.",
        ));
    }

    Ok(format!(
        "{}/{}:streamGenerateContent?alt=sse",
        GEMINI_API_BASE_URL, trimmed
    ))
}

/// Parses a single SSE `data:` line from Gemini `streamGenerateContent?alt=sse`.
pub fn parse_gemini_sse_data_line(line: &str) -> Result<Option<StreamChunk>, AiCommandError> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with(':') {
        return Ok(None);
    }
    let Some(data) = trimmed.strip_prefix("data:") else {
        return Ok(None);
    };
    let payload = data.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return Ok(Some(StreamChunk {
            delta: String::new(),
            done: true,
            tool_calls: Vec::new(),
        }));
    }

    match parse_generate_response_parts(payload) {
        Ok((delta, tool_calls)) => Ok(Some(StreamChunk {
            delta,
            done: false,
            tool_calls,
        })),
        Err(err) if err.code == AiErrorCode::EmptyResponse => Ok(None),
        Err(err) => Err(err),
    }
}

/// Parses an entire SSE stream response body from Gemini into ordered `StreamChunk`s.
pub fn parse_gemini_sse_stream(sse_body: &str) -> Result<Vec<StreamChunk>, AiCommandError> {
    let mut chunks = Vec::new();
    for line in sse_body.lines() {
        if let Some(chunk) = parse_gemini_sse_data_line(line)? {
            chunks.push(chunk);
        }
    }
    if chunks.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo de IA retornou um stream vazio. Tente novamente.",
        ));
    }
    if !chunks.last().map(|c| c.done).unwrap_or(false) {
        chunks.push(StreamChunk {
            delta: String::new(),
            done: true,
            tool_calls: Vec::new(),
        });
    }
    Ok(chunks)
}

/// Streams content from Gemini using the OS SecretVault and invokes `on_chunk` for each parsed chunk.
pub async fn stream_with_vault<F>(
    vault: &Arc<dyn SecretVault>,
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

    let api_key = vault
        .get_secret(GEMINI_API_KEY_REF)
        .map_err(|e| {
            eprintln!("[ai][gemini] vault read error: {}", e);
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Não foi possível acessar a chave de API Gemini no cofre do sistema. Verifique em Sync & Ajustes.",
            )
        })?
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
        .ok_or_else(|| {
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Chave de API Gemini não configurada. Configure em Sync & Ajustes.",
            )
        })?;

    let url = build_stream_generate_url(&request.model_id)?;
    let payload = build_generate_payload(request);

    let raw_sse = transport
        .send_generate(&url, &api_key, payload)
        .await
        .map_err(|err| err.sanitized(&api_key))?;

    let chunks = parse_gemini_sse_stream(&raw_sse).map_err(|err| err.sanitized(&api_key))?;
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

/// Streams content incrementally from Gemini via `bytes_stream()` and aborts
/// immediately when `cancel` is signalled, dropping the underlying HTTP stream.
pub async fn stream_with_vault_cancellable<F>(
    vault: &Arc<dyn SecretVault>,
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

    let api_key = vault
        .get_secret(GEMINI_API_KEY_REF)
        .map_err(|e| {
            eprintln!("[ai][gemini] vault read error: {}", e);
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Não foi possível acessar a chave de API Gemini no cofre do sistema. Verifique em Sync & Ajustes.",
            )
        })?
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
        .ok_or_else(|| {
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Chave de API Gemini não configurada. Configure em Sync & Ajustes.",
            )
        })?;

    let url = build_stream_generate_url(&request.model_id)?;
    let payload = build_generate_payload(request);

    let mut stream = {
        let cancel_fut = std::pin::pin!(cancel.cancelled());
        let open_fut = std::pin::pin!(transport.open_stream(&url, &api_key, payload));
        match futures_util::future::select(cancel_fut, open_fut).await {
            futures_util::future::Either::Left((_, _)) => return Err(AiCommandError::cancelled()),
            futures_util::future::Either::Right((res, _)) => res.map_err(|err| err.sanitized(&api_key))?,
        }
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
                    if let Some(chunk) = parse_gemini_sse_data_line(trimmed)
                        .map_err(|err| err.sanitized(&api_key))?
                    {
                        full_text.push_str(&chunk.delta);
                        all_tool_calls.extend(chunk.tool_calls.clone());
                        on_chunk(chunk);
                    }
                }
            }
            Some(Err(err)) => {
                return Err(err.sanitized(&api_key));
            }
            None => break,
        }
    }

    if !pending_bytes.is_empty() {
        let line = String::from_utf8_lossy(&pending_bytes);
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            if let Some(chunk) = parse_gemini_sse_data_line(trimmed)
                .map_err(|err| err.sanitized(&api_key))?
            {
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
            "O modelo retornou uma resposta vazia.",
        ));
    }

    Ok(GenerateContentResponse {
        text: full_text,
        model_id: request.model_id.trim().to_string(),
        tool_calls: all_tool_calls,
    })
}

/// Builds the JSON payload for Gemini `generateContent`, preserving `system_instruction`
/// (including `AntiSpoilerPolicy` `AI-03`), injecting formatted `rag_context` chunks as
/// citable sources, and mapping conversation `history` (`assistant` -> `model`).
pub fn build_generate_payload(request: &GenerateContentRequest) -> Value {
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

    let mut contents = Vec::new();
    for turn in &request.history {
        let text = turn.content.trim();
        if text.is_empty() {
            continue;
        }
        let role = match turn.role.trim().to_ascii_lowercase().as_str() {
            "assistant" | "model" => "model",
            _ => "user",
        };
        contents.push(json!({
            "role": role,
            "parts": [{ "text": text }]
        }));
    }

    contents.push(json!({
        "role": "user",
        "parts": [{ "text": request.user_prompt.trim() }]
    }));

    for turn in &request.tool_turns {
        if !turn.calls.is_empty() {
            contents.push(json!({
                "role": "model",
                "parts": turn
                    .calls
                    .iter()
                    .map(|c| {
                        let mut part = json!({
                            "functionCall": {
                                "name": c.name,
                                "args": c.args
                            }
                        });
                        if let Some(sig) = c
                            .opaque_metadata
                            .as_ref()
                            .and_then(|meta| meta.get("thoughtSignature"))
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                        {
                            part["thoughtSignature"] = json!(sig);
                        }
                        part
                    })
                    .collect::<Vec<_>>()
            }));
        }
        if !turn.results.is_empty() {
            contents.push(json!({
                "role": "user",
                "parts": turn
                    .results
                    .iter()
                    .map(|r| json!({
                        "functionResponse": {
                            "name": r.name,
                            "response": r.result
                        }
                    }))
                    .collect::<Vec<_>>()
            }));
        }
    }

    let mut payload = json!({
        "contents": contents
    });

    if !system_parts.is_empty() {
        payload["systemInstruction"] = json!({
            "parts": [{ "text": system_parts.join("\n\n") }]
        });
    }

    if !request.tool_declarations.is_empty() {
        payload["tools"] = json!([{
            "functionDeclarations": request
                .tool_declarations
                .iter()
                .map(|t| json!({
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters_schema
                }))
                .collect::<Vec<_>>()
        }]);
    }

    payload
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGenerateResponse {
    #[serde(default)]
    candidates: Vec<RawCandidate>,
    prompt_feedback: Option<RawPromptFeedback>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPromptFeedback {
    block_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawCandidate {
    content: Option<RawContent>,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawContent {
    #[serde(default)]
    parts: Vec<RawPart>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawFunctionCall {
    name: String,
    #[serde(default)]
    args: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPart {
    text: Option<String>,
    #[serde(default)]
    thought: Option<bool>,
    #[serde(default, alias = "thought_signature")]
    thought_signature: Option<String>,
    function_call: Option<RawFunctionCall>,
}

/// Parses the JSON response from Gemini `generateContent`, extracting both text parts
/// and `functionCall` tool calls from `candidates[0].content.parts[]`.
/// Returns clear Portuguese errors for safety blocks or completely empty responses.
pub fn parse_generate_response_parts(
    json_str: &str,
) -> Result<(String, Vec<ToolCallPayload>), AiCommandError> {
    let parsed: RawGenerateResponse = serde_json::from_str(json_str).map_err(|e| {
        eprintln!("[ai][gemini] malformed JSON response: {}", e);
        AiCommandError::new(
            AiErrorCode::MalformedResponse,
            "Recebemos uma resposta inesperada do serviço de IA. Tente novamente.",
        )
    })?;

    if let Some(feedback) = parsed.prompt_feedback {
        if let Some(reason) = feedback.block_reason {
            if !reason.trim().is_empty() {
                eprintln!("[ai][gemini] prompt blocked: {}", reason);
                return Err(AiCommandError::new(
                    AiErrorCode::SafetyBlocked,
                    "A solicitação foi bloqueada pelas políticas de segurança da IA. Reformule a pergunta.",
                ));
            }
        }
    }

    let candidate = parsed.candidates.into_iter().next().ok_or_else(|| {
        AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo de IA não retornou resposta. Tente novamente.",
        )
    })?;

    if matches!(
        candidate.finish_reason.as_deref(),
        Some("SAFETY") | Some("PROHIBITED_CONTENT") | Some("BLOCKLIST")
    ) {
        return Err(AiCommandError::new(
            AiErrorCode::SafetyBlocked,
            "A resposta foi bloqueada pelos filtros de segurança da IA. Reformule a pergunta.",
        ));
    }

    let mut text_parts = Vec::new();
    let mut tool_calls = Vec::new();

    if let Some(content) = candidate.content {
        for part in content.parts {
            if let Some(t) = part.text {
                if !part.thought.unwrap_or(false) {
                    text_parts.push(t);
                }
            }
            if let Some(fc) = part.function_call {
                let opaque_metadata = part
                    .thought_signature
                    .filter(|s| !s.is_empty())
                    .map(|sig| json!({ "thoughtSignature": sig }));
                tool_calls.push(ToolCallPayload {
                    call_id: None,
                    name: fc.name,
                    args: fc.args,
                    opaque_metadata,
                });
            }
        }
    }

    let text = text_parts.join("");

    if text.trim().is_empty() && tool_calls.is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo de IA retornou uma resposta vazia. Tente novamente.",
        ));
    }

    Ok((text, tool_calls))
}

/// Parses the JSON response from Gemini `generateContent`, extracting `candidates[0].content.parts[].text`
/// and returning clear Portuguese errors for safety blocks or empty responses.
pub fn parse_generate_response(json_str: &str) -> Result<String, AiCommandError> {
    let (text, _tool_calls) = parse_generate_response_parts(json_str)?;

    if text.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::EmptyResponse,
            "O modelo de IA retornou uma resposta vazia. Tente novamente.",
        ));
    }

    Ok(text)
}

pub async fn generate_with_vault(
    vault: &Arc<dyn SecretVault>,
    request: &GenerateContentRequest,
    transport: &dyn GenerateTransport,
) -> Result<GenerateContentResponse, AiCommandError> {
    if request.user_prompt.trim().is_empty() {
        return Err(AiCommandError::new(
            AiErrorCode::BadRequest,
            "A mensagem do usuário não pode estar vazia.",
        ));
    }

    let api_key = vault
        .get_secret(GEMINI_API_KEY_REF)
        .map_err(|e| {
            eprintln!("[ai][gemini] vault read error: {}", e);
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Não foi possível acessar a chave de API Gemini no cofre do sistema. Verifique em Sync & Ajustes.",
            )
        })?
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
        .ok_or_else(|| {
            AiCommandError::new(
                AiErrorCode::InvalidKey,
                "Chave de API Gemini não configurada. Configure em Sync & Ajustes.",
            )
        })?;

    let url = build_generate_url(&request.model_id)?;
    let payload = build_generate_payload(request);

    let raw_body = transport
        .send_generate(&url, &api_key, payload)
        .await
        .map_err(|err| err.sanitized(&api_key))?;

    let (text, tool_calls) = parse_generate_response_parts(&raw_body)
        .map_err(|err| err.sanitized(&api_key))?;

    Ok(GenerateContentResponse {
        text,
        model_id: request.model_id.trim().to_string(),
        tool_calls,
    })
}

#[derive(Clone)]
pub struct GeminiChatClient {
    client: reqwest::Client,
}

impl GeminiChatClient {
    pub fn new() -> Result<Self, AiCommandError> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(GENERATE_TIMEOUT_SECS))
            .build()
            .map_err(|e| {
                eprintln!("[ai][gemini] failed to build HTTP client: {}", e);
                AiCommandError::new(
                    AiErrorCode::Unknown,
                    "Não foi possível inicializar a conexão com o serviço de IA.",
                )
            })?;

        Ok(Self { client })
    }
}

impl GenerateTransport for GeminiChatClient {
    fn send_generate<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        payload: Value,
    ) -> GenerateFuture<'a> {
        Box::pin(async move {
            let resp = self
                .client
                .post(url)
                .header("x-goog-api-key", api_key)
                .json(&payload)
                .send()
                .await
                .map_err(|e| map_reqwest_transport_error(&e, api_key))?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_gemini_http_error(status, &body, api_key));
            }

            resp.text()
                .await
                .map_err(|e| map_reqwest_transport_error(&e, api_key))
        })
    }
}

impl StreamGenerateTransport for GeminiChatClient {
    fn open_stream<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        payload: Value,
    ) -> OpenStreamFuture<'a> {
        Box::pin(async move {
            let resp = self
                .client
                .post(url)
                .header("x-goog-api-key", api_key)
                .json(&payload)
                .send()
                .await
                .map_err(|e| map_reqwest_transport_error(&e, api_key))?;

            let status = resp.status();
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                return Err(map_gemini_http_error(status, &body, api_key));
            }

            let owned_key = api_key.to_string();
            let stream = resp
                .bytes_stream()
                .map(move |res| res.map_err(|e| map_reqwest_transport_error(&e, &owned_key)));

            Ok(Box::pin(stream) as ByteChunkStream)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::InMemorySecretVault;

    struct MockTransport {
        result: Result<String, AiCommandError>,
    }

    impl GenerateTransport for MockTransport {
        fn send_generate<'a>(
            &'a self,
            _url: &'a str,
            _api_key: &'a str,
            _payload: Value,
        ) -> GenerateFuture<'a> {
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
    fn build_generate_url_validates_model_id_and_never_includes_key() {
        let url = build_generate_url("gemini-2.5-flash").expect("valid model id");
        assert_eq!(
            url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
        );
        assert!(!url.contains("key="));

        assert!(build_generate_url("../models").is_err());
        assert!(build_generate_url("gemini/../../secret").is_err());
        assert!(build_generate_url("gemini?key=123").is_err());
        assert!(build_generate_url("   ").is_err());
    }

    #[test]
    fn build_stream_generate_url_and_parse_sse_stream_work_end_to_end() {
        let url = build_stream_generate_url("gemini-2.5-flash").expect("valid stream url");
        assert_eq!(
            url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
        );
        assert!(!url.contains("key="));

        let sse = concat!(
            "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Olá, \"}]}}]}\n\n",
            "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"estudante!\"}]}}]}\n\n",
            "data: [DONE]\n"
        );
        let chunks = parse_gemini_sse_stream(sse).expect("valid sse stream");
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0].delta, "Olá, ");
        assert!(!chunks[0].done);
        assert_eq!(chunks[1].delta, "estudante!");
        assert!(chunks[2].done);

        run_async(async {
            let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
            vault
                .set_secret(GEMINI_API_KEY_REF, "test-secret-key")
                .expect("set secret");
            let transport = MockTransport {
                result: Ok(sse.to_string()),
            };
            let req = GenerateContentRequest {
                model_id: "gemini-2.5-flash".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Oi".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![],
                tool_turns: vec![],
                provider: None,
                ollama_base_url: None,
            ollama_options: None,
            request_id: None,
            };
            let mut seen = Vec::new();
            let resp = stream_with_vault(&vault, &req, &transport, |c| seen.push(c))
                .await
                .expect("stream should succeed");
            assert_eq!(resp.text, "Olá, estudante!");
            assert_eq!(seen.len(), 3);
        });
    }

    #[test]
    fn build_generate_payload_includes_system_instruction_history_and_rag_context() {
        let req = GenerateContentRequest {
            model_id: "gemini-2.5-flash".to_string(),
            system_instruction: "Regra Anti-Spoiler AI-03 ativa.".to_string(),
            user_prompt: "Explique controle de constitucionalidade.".to_string(),
            history: vec![
                ChatTurnInput {
                    role: "user".to_string(),
                    content: "Olá".to_string(),
                },
                ChatTurnInput {
                    role: "assistant".to_string(),
                    content: "Olá! Como posso ajudar?".to_string(),
                },
            ],
            rag_context: vec![RagContextChunkInput {
                material_title: "Direito Constitucional.pdf".to_string(),
                heading_path: "Capítulo 2 > Controle Difuso".to_string(),
                excerpt: "Qualquer juiz pode declarar inconstitucionalidade no caso concreto."
                    .to_string(),
            }],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: None,
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let payload = build_generate_payload(&req);

        let sys_text = payload["systemInstruction"]["parts"][0]["text"]
            .as_str()
            .expect("systemInstruction text");
        assert!(sys_text.contains("Regra Anti-Spoiler AI-03 ativa."));
        assert!(sys_text.contains("Direito Constitucional.pdf"));
        assert!(sys_text.contains("Capítulo 2 > Controle Difuso"));
        assert!(sys_text.contains("Qualquer juiz pode declarar inconstitucionalidade"));

        let contents = payload["contents"].as_array().expect("contents array");
        assert_eq!(contents.len(), 3);
        assert_eq!(contents[0]["role"], "user");
        assert_eq!(contents[0]["parts"][0]["text"], "Olá");
        assert_eq!(contents[1]["role"], "model");
        assert_eq!(contents[1]["parts"][0]["text"], "Olá! Como posso ajudar?");
        assert_eq!(contents[2]["role"], "user");
        assert_eq!(
            contents[2]["parts"][0]["text"],
            "Explique controle de constitucionalidade."
        );
    }

    #[test]
    fn parse_generate_response_extracts_text_and_handles_safety_and_empty() {
        let ok_json = r#"{
            "candidates": [
                {
                    "content": {
                        "parts": [
                            { "text": "Parte 1. " },
                            { "text": "Parte 2." }
                        ]
                    },
                    "finishReason": "STOP"
                }
            ]
        }"#;
        let text = parse_generate_response(ok_json).expect("valid response");
        assert_eq!(text, "Parte 1. Parte 2.");

        let safety_json = r#"{
            "candidates": [
                {
                    "finishReason": "SAFETY"
                }
            ]
        }"#;
        let safety_err = parse_generate_response(safety_json).expect_err("safety must error");
        assert_eq!(safety_err.code, AiErrorCode::SafetyBlocked);
        assert!(safety_err.message.to_lowercase().contains("segurança"));

        let empty_json = r#"{ "candidates": [] }"#;
        let empty_err = parse_generate_response(empty_json).expect_err("empty must error");
        assert_eq!(empty_err.code, AiErrorCode::EmptyResponse);
    }

    #[test]
    fn generate_with_vault_returns_friendly_error_when_key_missing() {
        run_async(async {
            let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
            let transport = MockTransport {
                result: Ok(r#"{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}"#.to_string()),
            };
            let req = GenerateContentRequest {
                model_id: "gemini-2.5-flash".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Oi".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![],
                tool_turns: vec![],
                provider: None,
                ollama_base_url: None,
            ollama_options: None,
            request_id: None,
            };

            let err = generate_with_vault(&vault, &req, &transport)
                .await
                .expect_err("missing key must fail");
            assert_eq!(err.code, AiErrorCode::InvalidKey);
            assert_eq!(
                err.message,
                "Chave de API Gemini não configurada. Configure em Sync & Ajustes."
            );
        });
    }

    #[test]
    fn generate_with_vault_sanitizes_api_key_in_errors() {
        run_async(async {
            let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
            let secret_key = "AIzaSySuperSecretKey987654321";
            vault
                .set_secret(GEMINI_API_KEY_REF, secret_key)
                .expect("set secret");

            let transport = MockTransport {
                result: Err(AiCommandError::new(
                    AiErrorCode::Network,
                    format!("Network error with key {}", secret_key),
                )),
            };
            let req = GenerateContentRequest {
                model_id: "gemini-2.5-flash".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Oi".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![],
                tool_turns: vec![],
                provider: None,
                ollama_base_url: None,
            ollama_options: None,
            request_id: None,
            };

            let err = generate_with_vault(&vault, &req, &transport)
                .await
                .expect_err("transport error must propagate");
            assert_eq!(err.code, AiErrorCode::Network);
            assert!(!err.message.contains(secret_key));
            assert!(err.message.contains("[REDACTED_API_KEY]"));
        });
    }

    #[test]
    fn build_generate_payload_serializes_function_declarations_and_tool_turns() {
        let req = GenerateContentRequest {
            model_id: "gemini-2.5-flash".to_string(),
            system_instruction: "Orquestrador de estudos.".to_string(),
            user_prompt: "Busque questões de Direito Administrativo.".to_string(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![ToolDeclarationInput {
                name: "search_questions".to_string(),
                description: "Busca questões no banco local.".to_string(),
                parameters_schema: json!({
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" }
                    },
                    "required": ["query"]
                }),
            }],
            tool_turns: vec![ToolTurnInput {
                calls: vec![ToolCallPayload {
                    call_id: Some("call-1".to_string()),
                    name: "search_questions".to_string(),
                    args: json!({ "query": "atos administrativos" }),
                    opaque_metadata: None,
                }],
                results: vec![ToolResultPayload {
                    call_id: Some("call-1".to_string()),
                    name: "search_questions".to_string(),
                    result: json!({ "count": 2, "items": ["Q1", "Q2"] }),
                }],
            }],
            provider: None,
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let payload = build_generate_payload(&req);

        let decls = payload["tools"][0]["functionDeclarations"]
            .as_array()
            .expect("functionDeclarations array");
        assert_eq!(decls.len(), 1);
        assert_eq!(decls[0]["name"], "search_questions");
        assert_eq!(decls[0]["description"], "Busca questões no banco local.");
        assert_eq!(decls[0]["parameters"]["type"], "object");

        let contents = payload["contents"].as_array().expect("contents array");
        assert_eq!(contents.len(), 3);
        assert_eq!(contents[0]["role"], "user");
        assert_eq!(
            contents[0]["parts"][0]["text"],
            "Busque questões de Direito Administrativo."
        );
        assert_eq!(contents[1]["role"], "model");
        assert_eq!(
            contents[1]["parts"][0]["functionCall"]["name"],
            "search_questions"
        );
        assert_eq!(
            contents[1]["parts"][0]["functionCall"]["args"]["query"],
            "atos administrativos"
        );
        assert_eq!(contents[2]["role"], "user");
        assert_eq!(
            contents[2]["parts"][0]["functionResponse"]["name"],
            "search_questions"
        );
        assert_eq!(
            contents[2]["parts"][0]["functionResponse"]["response"]["count"],
            2
        );
    }

    #[test]
    fn parse_generate_response_parts_handles_function_call_without_and_with_text() {
        let only_call_json = r#"{
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "functionCall": {
                                    "name": "list_weak_points",
                                    "args": { "limit": 5 }
                                }
                            }
                        ]
                    },
                    "finishReason": "STOP"
                }
            ]
        }"#;

        let (text, calls) =
            parse_generate_response_parts(only_call_json).expect("functionCall without text");
        assert!(text.is_empty());
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].call_id, None);
        assert_eq!(calls[0].name, "list_weak_points");
        assert_eq!(calls[0].args, json!({ "limit": 5 }));

        // Backwards-compatible parser still requires non-empty text
        assert!(parse_generate_response(only_call_json).is_err());

        let text_and_call_json = r#"{
            "candidates": [
                {
                    "content": {
                        "parts": [
                            { "text": "Vou consultar seus pontos fracos." },
                            {
                                "functionCall": {
                                    "name": "list_weak_points",
                                    "args": { "limit": 3 }
                                }
                            }
                        ]
                    },
                    "finishReason": "STOP"
                }
            ]
        }"#;

        let (text2, calls2) =
            parse_generate_response_parts(text_and_call_json).expect("text + functionCall");
        assert_eq!(text2, "Vou consultar seus pontos fracos.");
        assert_eq!(calls2.len(), 1);
        assert_eq!(calls2[0].name, "list_weak_points");
        assert_eq!(calls2[0].args, json!({ "limit": 3 }));
    }

    #[test]
    fn generate_with_vault_returns_tool_calls_from_response() {
        run_async(async {
            let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
            vault
                .set_secret(GEMINI_API_KEY_REF, "AIzaSyValidTestKey123456")
                .expect("set secret");

            let transport = MockTransport {
                result: Ok(r#"{
                    "candidates": [{
                        "content": {
                            "parts": [{
                                "functionCall": {
                                    "name": "search_rag",
                                    "args": { "topic": "controle difuso" }
                                }
                            }]
                        },
                        "finishReason": "STOP"
                    }]
                }"#
                .to_string()),
            };

            let req = GenerateContentRequest {
                model_id: "gemini-2.5-flash".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Pesquise nos meus PDFs sobre controle difuso.".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![ToolDeclarationInput {
                    name: "search_rag".to_string(),
                    description: "Pesquisa no índice RAG local.".to_string(),
                    parameters_schema: json!({ "type": "object" }),
                }],
                tool_turns: vec![],
                provider: None,
                ollama_base_url: None,
            ollama_options: None,
            request_id: None,
            };

            let resp = generate_with_vault(&vault, &req, &transport)
                .await
                .expect("generate_with_vault should succeed with tool_calls");
            assert_eq!(resp.model_id, "gemini-2.5-flash");
            assert!(resp.text.is_empty());
            assert_eq!(resp.tool_calls.len(), 1);
            assert_eq!(resp.tool_calls[0].name, "search_rag");
            assert_eq!(resp.tool_calls[0].args, json!({ "topic": "controle difuso" }));
        });
    }

    #[test]
    fn roundtrips_thought_signature_and_skips_thought_text_parts() {
        let model_json = r#"{
            "candidates": [{
                "content": {
                    "parts": [
                        { "thought": true, "text": "Internal model reasoning that must not leak." },
                        {
                            "functionCall": {
                                "name": "search_documents",
                                "args": { "query": "controle difuso" }
                            },
                            "thoughtSignature": "A3Qt_sig=="
                        }
                    ]
                },
                "finishReason": "STOP"
            }]
        }"#;

        let (text, calls) =
            parse_generate_response_parts(model_json).expect("parses thoughtSignature + functionCall");
        assert!(text.is_empty());
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "search_documents");
        assert_eq!(
            calls[0].opaque_metadata,
            Some(json!({ "thoughtSignature": "A3Qt_sig==" }))
        );

        let req = GenerateContentRequest {
            model_id: "gemini-2.5-flash".to_string(),
            system_instruction: "Tutor".to_string(),
            user_prompt: "Busque nos documentos".to_string(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![ToolTurnInput {
                calls,
                results: vec![ToolResultPayload {
                    call_id: None,
                    name: "search_documents".to_string(),
                    result: json!({ "matches": 1 }),
                }],
            }],
            provider: None,
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let payload = build_generate_payload(&req);
        let model_part = &payload["contents"][1]["parts"][0];
        assert_eq!(model_part["functionCall"]["name"], "search_documents");
        assert_eq!(model_part["thoughtSignature"], "A3Qt_sig==");
    }

    #[test]
    fn map_gemini_http_error_returns_typed_codes_without_leaking_raw_json() {
        let raw_google_json = r#"{"error":{"code":429,"message":"Quota exceeded for quota metric 'generativelanguage.googleapis.com/generate_content_free_tier_requests'","status":"RESOURCE_EXHAUSTED"}}"#;
        let api_key = "AIzaSySecretKey12345";

        let err_401 = map_gemini_http_error(reqwest::StatusCode::UNAUTHORIZED, raw_google_json, api_key);
        assert_eq!(err_401.code, AiErrorCode::InvalidKey);
        assert!(!err_401.message.contains("RESOURCE_EXHAUSTED"));

        let err_403 = map_gemini_http_error(reqwest::StatusCode::FORBIDDEN, raw_google_json, api_key);
        assert_eq!(err_403.code, AiErrorCode::InvalidKey);

        let err_400_key = map_gemini_http_error(
            reqwest::StatusCode::BAD_REQUEST,
            r#"{"error":{"status":"INVALID_ARGUMENT","message":"API key not valid. Please pass a valid API key."}}"#,
            api_key,
        );
        assert_eq!(err_400_key.code, AiErrorCode::InvalidKey);
        assert!(!err_400_key.message.contains("INVALID_ARGUMENT"));

        let err_400_bad = map_gemini_http_error(
            reqwest::StatusCode::BAD_REQUEST,
            r#"{"error":{"status":"INVALID_ARGUMENT","message":"Invalid JSON payload received"}}"#,
            api_key,
        );
        assert_eq!(err_400_bad.code, AiErrorCode::BadRequest);
        assert!(!err_400_bad.message.contains("INVALID_ARGUMENT"));

        let err_429 = map_gemini_http_error(reqwest::StatusCode::TOO_MANY_REQUESTS, raw_google_json, api_key);
        assert_eq!(err_429.code, AiErrorCode::RateLimited);
        assert!(!err_429.message.contains("RESOURCE_EXHAUSTED"));
        assert!(!err_429.message.contains("generativelanguage"));

        let err_503 = map_gemini_http_error(reqwest::StatusCode::SERVICE_UNAVAILABLE, raw_google_json, api_key);
        assert_eq!(err_503.code, AiErrorCode::ServerUnavailable);
        assert!(!err_503.message.contains("RESOURCE_EXHAUSTED"));

        let err_504 = map_gemini_http_error(reqwest::StatusCode::GATEWAY_TIMEOUT, raw_google_json, api_key);
        assert_eq!(err_504.code, AiErrorCode::Timeout);

        let err_unknown = map_gemini_http_error(reqwest::StatusCode::IM_A_TEAPOT, raw_google_json, api_key);
        assert_eq!(err_unknown.code, AiErrorCode::Unknown);

        // Verify JSON serialization shape { code, message }
        let serialized = serde_json::to_value(&err_429).expect("serialize AiCommandError");
        assert_eq!(serialized["code"], "RateLimited");
        assert!(serialized["message"].as_str().unwrap().contains("Limite"));
    }

    #[test]
    fn stream_with_vault_cancellable_drops_stream_immediately_on_cancel() {
        run_async(async {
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
                    let chunk = r#"data: {"candidates":[{"content":{"parts":[{"text":"Olá"}]}}]}"#.to_string() + "\n";
                    return Poll::Ready(Some(Ok(Bytes::from(chunk))));
                }
                Poll::Pending
            }
        }

        struct MockStreamTransport {
            dropped: Arc<AtomicBool>,
        }

        impl StreamGenerateTransport for MockStreamTransport {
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

        let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
        vault.set_secret(GEMINI_API_KEY_REF, "AIzaTestKey123").unwrap();

        let dropped = Arc::new(AtomicBool::new(false));
        let transport = MockStreamTransport {
            dropped: Arc::clone(&dropped),
        };
        let cancel = Arc::new(CancelToken::new());
        let cancel_clone = Arc::clone(&cancel);

        let request = GenerateContentRequest {
            model_id: "gemini-2.5-flash".into(),
            system_instruction: "Sys".into(),
            user_prompt: "Pergunta".into(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: None,
            ollama_base_url: None,
            ollama_options: None,
            request_id: Some("req-drop-1".into()),
        };

        let mut chunks_seen = Vec::new();
        let err = stream_with_vault_cancellable(&vault, &request, &transport, cancel, |chunk| {
            chunks_seen.push(chunk.delta);
            cancel_clone.cancel();
        })
        .await
        .unwrap_err();

        assert_eq!(err.code, AiErrorCode::Cancelled);
        assert_eq!(chunks_seen, vec!["Olá".to_string()]);
        assert!(dropped.load(Ordering::SeqCst));
        });
    }

    #[test]
    fn stream_with_vault_cancellable_reassembles_split_utf8_and_sse_lines() {
        run_async(async {
        struct SplitChunksTransport;

        impl StreamGenerateTransport for SplitChunksTransport {
            fn open_stream<'a>(
                &'a self,
                _url: &'a str,
                _api_key: &'a str,
                _payload: Value,
            ) -> OpenStreamFuture<'a> {
                Box::pin(async move {
                    let full = b"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"A\xc3\xa7\xc3\xa3o pedag\xc3\xb3gica\"}]}}]}\n";
                    // Split right in the middle of multi-byte UTF-8 'ç' (0xC3, 0xA7)
                    let split1 = full.iter().position(|&b| b == 0xC3).unwrap() + 1;
                    let split2 = split1 + 12;
                    let chunks: Vec<Result<Bytes, AiCommandError>> = vec![
                        Ok(Bytes::copy_from_slice(&full[..split1])),
                        Ok(Bytes::copy_from_slice(&full[split1..split2])),
                        Ok(Bytes::copy_from_slice(&full[split2..])),
                    ];
                    Ok(Box::pin(futures_util::stream::iter(chunks)) as ByteChunkStream)
                })
            }
        }

        let vault: Arc<dyn SecretVault> = Arc::new(InMemorySecretVault::new());
        vault.set_secret(GEMINI_API_KEY_REF, "AIzaTestKey123").unwrap();

        let request = GenerateContentRequest {
            model_id: "gemini-2.5-flash".into(),
            system_instruction: "Sys".into(),
            user_prompt: "Pergunta".into(),
            history: vec![],
            rag_context: vec![],
            tool_declarations: vec![],
            tool_turns: vec![],
            provider: None,
            ollama_base_url: None,
            ollama_options: None,
            request_id: None,
        };

        let cancel = Arc::new(CancelToken::new());
        let resp = stream_with_vault_cancellable(&vault, &request, &SplitChunksTransport, cancel, |_| {})
            .await
            .unwrap();

        assert_eq!(resp.text, "Ação pedagógica");
        });
    }
}
