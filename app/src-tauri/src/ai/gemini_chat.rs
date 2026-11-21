use crate::ai::gemini_client::sanitize_secret;
use crate::security::SecretVault;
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
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GenerateContentResponse {
    pub text: String,
    pub model_id: String,
    #[serde(default)]
    pub tool_calls: Vec<ToolCallPayload>,
}

pub type GenerateFuture<'a> = Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>>;

pub trait GenerateTransport: Send + Sync {
    fn send_generate<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        payload: Value,
    ) -> GenerateFuture<'a>;
}

fn model_id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[a-zA-Z0-9._-]+$").expect("valid model_id regex"))
}

/// Validates `model_id` strictly against `^[a-zA-Z0-9._-]+$` (and rejects `..`)
/// and builds the Gemini `generateContent` endpoint URL.
/// NEVER includes the API key in the URL.
pub fn build_generate_url(model_id: &str) -> Result<String, String> {
    let trimmed = model_id.trim();
    if trimmed.is_empty() || trimmed.contains("..") || !model_id_regex().is_match(trimmed) {
        return Err(
            "Identificador de modelo Gemini inválido. Use apenas letras, números, '.', '_' ou '-'."
                .to_string(),
        );
    }

    Ok(format!("{}/{}:generateContent", GEMINI_API_BASE_URL, trimmed))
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
) -> Result<(String, Vec<ToolCallPayload>), String> {
    let parsed: RawGenerateResponse = serde_json::from_str(json_str)
        .map_err(|e| format!("Resposta JSON inválida retornada pela API Gemini: {}", e))?;

    if let Some(feedback) = parsed.prompt_feedback {
        if let Some(reason) = feedback.block_reason {
            if !reason.trim().is_empty() {
                return Err(format!(
                    "A solicitação foi bloqueada pelas políticas de segurança do Gemini ({}).",
                    reason
                ));
            }
        }
    }

    let candidate = parsed.candidates.into_iter().next().ok_or_else(|| {
        "A API Gemini retornou uma resposta vazia (nenhum candidato gerado).".to_string()
    })?;

    if matches!(
        candidate.finish_reason.as_deref(),
        Some("SAFETY") | Some("PROHIBITED_CONTENT") | Some("BLOCKLIST")
    ) {
        return Err(
            "A resposta foi bloqueada pelos filtros de segurança do Gemini. Reformule a pergunta."
                .to_string(),
        );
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
        return Err("A API Gemini não retornou texto na resposta.".to_string());
    }

    Ok((text, tool_calls))
}

/// Parses the JSON response from Gemini `generateContent`, extracting `candidates[0].content.parts[].text`
/// and returning clear Portuguese errors for safety blocks or empty responses.
pub fn parse_generate_response(json_str: &str) -> Result<String, String> {
    let (text, _tool_calls) = parse_generate_response_parts(json_str)?;

    if text.trim().is_empty() {
        return Err("A API Gemini não retornou texto na resposta.".to_string());
    }

    Ok(text)
}

pub async fn generate_with_vault(
    vault: &Arc<dyn SecretVault>,
    request: &GenerateContentRequest,
    transport: &dyn GenerateTransport,
) -> Result<GenerateContentResponse, String> {
    if request.user_prompt.trim().is_empty() {
        return Err("A mensagem do usuário não pode estar vazia.".to_string());
    }

    let api_key = vault
        .get_secret(GEMINI_API_KEY_REF)?
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
        .ok_or_else(|| {
            "Chave de API Gemini não configurada. Configure em Sync & Ajustes.".to_string()
        })?;

    let url = build_generate_url(&request.model_id)?;
    let payload = build_generate_payload(request);

    let raw_body = transport
        .send_generate(&url, &api_key, payload)
        .await
        .map_err(|err| sanitize_secret(&err, &api_key))?;

    let (text, tool_calls) = parse_generate_response_parts(&raw_body)
        .map_err(|err| sanitize_secret(&err, &api_key))?;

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
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(GENERATE_TIMEOUT_SECS))
            .build()
            .map_err(|e| format!("Falha ao inicializar cliente HTTP Gemini: {}", e))?;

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
                .map_err(|e| {
                    format!(
                        "Falha de rede ao comunicar com a API Gemini: {}",
                        sanitize_secret(&e.to_string(), api_key)
                    )
                })?;

            let status = resp.status();
            if status == reqwest::StatusCode::UNAUTHORIZED
                || status == reqwest::StatusCode::FORBIDDEN
            {
                return Err(
                    "Chave de API Gemini inválida ou sem permissão (HTTP 401/403). Verifique em Sync & Ajustes."
                        .to_string(),
                );
            }
            if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                return Err(
                    "Limite de requisições da API Gemini atingido (HTTP 429). Aguarde alguns instantes e tente novamente."
                        .to_string(),
                );
            }
            if !status.is_success() {
                let body = resp.text().await.unwrap_or_default();
                let sanitized = sanitize_secret(&body, api_key);
                let excerpt: String = sanitized.chars().take(300).collect();
                return Err(format!(
                    "Erro na API Gemini (HTTP {}): {}",
                    status.as_u16(),
                    excerpt
                ));
            }

            resp.text().await.map_err(|e| {
                format!(
                    "Falha ao ler resposta da API Gemini: {}",
                    sanitize_secret(&e.to_string(), api_key)
                )
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::InMemorySecretVault;

    struct MockTransport {
        result: Result<String, String>,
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
        assert!(safety_err.to_lowercase().contains("segurança"));

        let empty_json = r#"{ "candidates": [] }"#;
        assert!(parse_generate_response(empty_json).is_err());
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
            };

            let err = generate_with_vault(&vault, &req, &transport)
                .await
                .expect_err("missing key must fail");
            assert_eq!(
                err,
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
                result: Err(format!("Network error with key {}", secret_key)),
            };
            let req = GenerateContentRequest {
                model_id: "gemini-2.5-flash".to_string(),
                system_instruction: "Tutor".to_string(),
                user_prompt: "Oi".to_string(),
                history: vec![],
                rag_context: vec![],
                tool_declarations: vec![],
                tool_turns: vec![],
            };

            let err = generate_with_vault(&vault, &req, &transport)
                .await
                .expect_err("transport error must propagate");
            assert!(!err.contains(secret_key));
            assert!(err.contains("[REDACTED_API_KEY]"));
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
        };

        let payload = build_generate_payload(&req);
        let model_part = &payload["contents"][1]["parts"][0];
        assert_eq!(model_part["functionCall"]["name"], "search_documents");
        assert_eq!(model_part["thoughtSignature"], "A3Qt_sig==");
    }
}
