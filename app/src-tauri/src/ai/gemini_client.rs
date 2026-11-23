use super::model_catalog::{filter_generation_models, AiModelInfo};
use serde::Deserialize;
use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

pub const GEMINI_MODELS_ENDPOINT: &str = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_PAGES: usize = 5;
const REQUEST_TIMEOUT_SECS: u64 = 10;

#[derive(Debug, PartialEq, Eq)]
pub enum CatalogFetchError {
    InvalidApiKey(String),
    Forbidden(String),
    RateLimited(String),
    Network(String),
    MalformedResponse(String),
}

impl std::fmt::Display for CatalogFetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidApiKey(msg) => write!(f, "{}", msg),
            Self::Forbidden(msg) => write!(f, "{}", msg),
            Self::RateLimited(msg) => write!(f, "{}", msg),
            Self::Network(msg) => write!(f, "{}", msg),
            Self::MalformedResponse(msg) => write!(f, "{}", msg),
        }
    }
}

impl std::error::Error for CatalogFetchError {}

/// Builds models request URL with pageSize query parameter and optional pageToken.
/// NEVER includes the API key in the URL query string.
pub fn build_models_url(endpoint: &str, page_token: Option<&str>) -> String {
    let base = endpoint.trim_end_matches('/');
    match page_token {
        Some(token) if !token.trim().is_empty() => {
            format!("{}?pageSize=1000&pageToken={}", base, token.trim())
        }
        _ => format!("{}?pageSize=1000", base),
    }
}

/// Sanitizes sensitive secrets by replacing exact raw key occurrences and running through SensitiveContentRedactor.
pub fn sanitize_secret(msg: &str, api_key: &str) -> String {
    let trimmed = api_key.trim();
    let intermediate = if !trimmed.is_empty() {
        msg.replace(trimmed, "[REDACTED_API_KEY]")
    } else {
        msg.to_string()
    };
    crate::security::SensitiveContentRedactor::redact(&intermediate)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGeminiListResponse {
    #[serde(default)]
    models: Vec<RawGeminiModel>,
    next_page_token: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGeminiModel {
    name: String,
    base_model_id: Option<String>,
    display_name: Option<String>,
    description: Option<String>,
    input_token_limit: Option<u32>,
    output_token_limit: Option<u32>,
    supported_generation_methods: Option<Vec<String>>,
}

/// Parses a single page of Gemini models JSON into AiModelInfo entries and next_page_token.
pub fn parse_gemini_models_page(
    json_str: &str,
) -> Result<(Vec<AiModelInfo>, Option<String>), CatalogFetchError> {
    let raw: RawGeminiListResponse = serde_json::from_str(json_str)
        .map_err(|e| CatalogFetchError::MalformedResponse(format!("JSON inválido retornado pela API Gemini: {}", e)))?;

    let models = raw
        .models
        .into_iter()
        .map(|m| {
            let id = match m.base_model_id {
                Some(ref b) if !b.trim().is_empty() => b.trim().to_string(),
                _ => m
                    .name
                    .strip_prefix("models/")
                    .unwrap_or(&m.name)
                    .trim()
                    .to_string(),
            };

            let display_name = match m.display_name {
                Some(ref d) if !d.trim().is_empty() => d.trim().to_string(),
                _ => id.clone(),
            };

            AiModelInfo {
                id,
                name: m.name,
                display_name,
                description: m.description.unwrap_or_default(),
                input_token_limit: m.input_token_limit.unwrap_or(0),
                output_token_limit: m.output_token_limit.unwrap_or(0),
                supported_generation_methods: m.supported_generation_methods.unwrap_or_default(),
            }
        })
        .collect();

    Ok((models, raw.next_page_token))
}

pub type FetchFuture<'a> =
    Pin<Box<dyn Future<Output = Result<Vec<AiModelInfo>, CatalogFetchError>> + Send + 'a>>;

pub trait ModelCatalogFetcher: Send + Sync {
    fn fetch_models<'a>(&'a self, api_key: &'a str) -> FetchFuture<'a>;
}

#[derive(Clone)]
pub struct GeminiModelCatalogClient {
    client: reqwest::Client,
    endpoint: String,
}

impl GeminiModelCatalogClient {
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .build()
            .map_err(|e| format!("Falha ao inicializar reqwest client: {}", e))?;

        Ok(Self {
            client,
            endpoint: GEMINI_MODELS_ENDPOINT.to_string(),
        })
    }

    pub fn with_endpoint(endpoint: impl Into<String>) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .build()
            .map_err(|e| format!("Falha ao inicializar reqwest client: {}", e))?;

        Ok(Self {
            client,
            endpoint: endpoint.into(),
        })
    }

    pub fn endpoint(&self) -> &str {
        &self.endpoint
    }
}

impl ModelCatalogFetcher for GeminiModelCatalogClient {
    fn fetch_models<'a>(&'a self, api_key: &'a str) -> FetchFuture<'a> {
        Box::pin(async move {
            let trimmed_key = api_key.trim();
            if trimmed_key.is_empty() {
                return Err(CatalogFetchError::InvalidApiKey(
                    "Chave de API Gemini não informada ou vazia.".to_string(),
                ));
            }

            let mut all_models = Vec::new();
            let mut page_token: Option<String> = None;
            let mut previous_token: Option<String> = None;

            for _page in 0..MAX_PAGES {
                let url = build_models_url(&self.endpoint, page_token.as_deref());
                let req = self
                    .client
                    .get(&url)
                    .header("x-goog-api-key", trimmed_key);

                let resp = req.send().await.map_err(|e| {
                    CatalogFetchError::Network(sanitize_secret(&e.to_string(), trimmed_key))
                })?;

                let status = resp.status();
                if status == reqwest::StatusCode::BAD_REQUEST {
                    let body = resp.text().await.unwrap_or_default();
                    let sanitized = sanitize_secret(&body, trimmed_key);
                    let excerpt: String = sanitized.chars().take(300).collect();
                    eprintln!("[ai][gemini-catalog] HTTP 400 (sanitized): {}", excerpt);
                    return Err(CatalogFetchError::InvalidApiKey(
                        "Chave de API Gemini inválida. Verifique em Sync & Ajustes.".into(),
                    ));
                } else if status == reqwest::StatusCode::UNAUTHORIZED
                    || status == reqwest::StatusCode::FORBIDDEN
                {
                    let body = resp.text().await.unwrap_or_default();
                    let sanitized = sanitize_secret(&body, trimmed_key);
                    let excerpt: String = sanitized.chars().take(300).collect();
                    eprintln!(
                        "[ai][gemini-catalog] HTTP {} (sanitized): {}",
                        status.as_u16(),
                        excerpt
                    );
                    return Err(CatalogFetchError::Forbidden(
                        "Chave de API sem permissão para listar modelos. Verifique em Sync & Ajustes.".into(),
                    ));
                } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
                    let body = resp.text().await.unwrap_or_default();
                    let sanitized = sanitize_secret(&body, trimmed_key);
                    let excerpt: String = sanitized.chars().take(300).collect();
                    eprintln!("[ai][gemini-catalog] HTTP 429 (sanitized): {}", excerpt);
                    return Err(CatalogFetchError::RateLimited(
                        "Limite de requisições da API Gemini atingido. Aguarde alguns instantes e tente novamente.".into(),
                    ));
                } else if !status.is_success() {
                    let body = resp.text().await.unwrap_or_default();
                    let sanitized = sanitize_secret(&body, trimmed_key);
                    let excerpt: String = sanitized.chars().take(300).collect();
                    eprintln!(
                        "[ai][gemini-catalog] HTTP {} (sanitized): {}",
                        status.as_u16(),
                        excerpt
                    );
                    let friendly = match status.as_u16() {
                        408 | 504 => "O serviço Gemini demorou mais do que o esperado para responder.",
                        500 | 502 | 503 => "O serviço Gemini está temporariamente indisponível. Tente novamente em instantes.",
                        _ => "Não foi possível consultar o catálogo de modelos Gemini agora. Tente novamente.",
                    };
                    return Err(CatalogFetchError::Network(friendly.to_string()));
                }

                let body = resp.text().await.map_err(|e| {
                    CatalogFetchError::Network(sanitize_secret(&e.to_string(), trimmed_key))
                })?;

                let (page_models, next_token) =
                    parse_gemini_models_page(&body).map_err(|e| match e {
                        CatalogFetchError::MalformedResponse(m) => {
                            CatalogFetchError::MalformedResponse(sanitize_secret(&m, trimmed_key))
                        }
                        other => other,
                    })?;

                all_models.extend(page_models);

                match next_token {
                    Some(ref tok) if !tok.trim().is_empty() => {
                        let clean_tok = tok.trim().to_string();
                        if Some(&clean_tok) == previous_token.as_ref() {
                            break;
                        }
                        previous_token = Some(clean_tok.clone());
                        page_token = Some(clean_tok);
                    }
                    _ => break,
                }
            }

            Ok(filter_generation_models(all_models))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_secret_removes_raw_key_and_patterns() {
        let raw_key = "AIzaSyCustomKeyThatIsSecret123456789";
        let message = format!("Request failed with key: {} and token ya29.secret-token-here", raw_key);

        let sanitized = sanitize_secret(&message, raw_key);
        assert!(!sanitized.contains(raw_key));
        assert!(sanitized.contains("[REDACTED_API_KEY]"));
        assert!(sanitized.contains("[REDACTED_OAUTH_TOKEN]"));
    }

    #[test]
    fn test_build_models_url_never_includes_key() {
        let url_no_token = build_models_url(GEMINI_MODELS_ENDPOINT, None);
        assert_eq!(url_no_token, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000");
        assert!(!url_no_token.contains("key="));

        let url_with_token = build_models_url(GEMINI_MODELS_ENDPOINT, Some("test_token_123"));
        assert_eq!(url_with_token, "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&pageToken=test_token_123");
        assert!(!url_with_token.contains("key="));
    }

    #[test]
    fn test_parse_gemini_models_page_realistic_fixture() {
        let fixture = r#"{
            "models": [
                {
                    "name": "models/gemini-2.5-flash",
                    "baseModelId": "",
                    "displayName": "Gemini 2.5 Flash",
                    "description": "Fast generation model",
                    "inputTokenLimit": 1048576,
                    "outputTokenLimit": 8192,
                    "supportedGenerationMethods": ["generateContent", "countTokens"]
                },
                {
                    "name": "models/text-embedding-004",
                    "baseModelId": "",
                    "displayName": "Text Embedding 004",
                    "description": "Embedding model",
                    "inputTokenLimit": 2048,
                    "outputTokenLimit": 0,
                    "supportedGenerationMethods": ["embedContent"]
                },
                {
                    "name": "models/gemini-1.5-pro-latest",
                    "baseModelId": "gemini-1.5-pro",
                    "displayName": "",
                    "description": "Pro model",
                    "inputTokenLimit": 2097152,
                    "outputTokenLimit": 8192,
                    "supportedGenerationMethods": ["generateContent"]
                }
            ],
            "nextPageToken": "page_token_xyz"
        }"#;

        let (models, next_token) = parse_gemini_models_page(fixture).expect("valid fixture");
        assert_eq!(models.len(), 3);
        assert_eq!(next_token, Some("page_token_xyz".to_string()));

        // gemini-2.5-flash
        assert_eq!(models[0].id, "gemini-2.5-flash");
        assert_eq!(models[0].display_name, "Gemini 2.5 Flash");
        assert_eq!(models[0].input_token_limit, 1048576);

        // gemini-1.5-pro derived from baseModelId and display_name fallback
        assert_eq!(models[2].id, "gemini-1.5-pro");
        assert_eq!(models[2].display_name, "gemini-1.5-pro");

        let filtered = filter_generation_models(models);
        assert_eq!(filtered.len(), 2);
        assert_eq!(filtered[0].id, "gemini-2.5-flash");
        assert_eq!(filtered[1].id, "gemini-1.5-pro");
    }

    #[test]
    fn test_parse_gemini_models_page_malformed_json() {
        let bad_json = r#"{ "models": [ { "name": "incomplete" "#;
        let res = parse_gemini_models_page(bad_json);
        assert!(matches!(res, Err(CatalogFetchError::MalformedResponse(_))));
    }

    #[test]
    fn test_client_builder_never_includes_api_key_in_endpoint() {
        let client = GeminiModelCatalogClient::new().expect("client builds");
        assert_eq!(client.endpoint(), GEMINI_MODELS_ENDPOINT);
        assert!(!client.endpoint().contains("key="));
    }
}
