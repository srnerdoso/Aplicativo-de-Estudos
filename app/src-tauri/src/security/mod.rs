use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

// Pre-compiled regular expressions for redaction
static GEMINI_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"AIza[0-9A-Za-z\-_]{35}").expect("valid Gemini API key regex")
});

static OAUTH_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"ya29\.[0-9A-Za-z\-_]+").expect("valid Google OAuth token regex")
});

static BEARER_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)bearer\s+[A-Za-z0-9\-_\.]+").expect("valid Bearer token regex")
});

static JSON_SECRET_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"("(?i:apiKey|accessToken|refreshToken|clientSecret)")\s*:\s*"[^"]+""#)
        .expect("valid JSON secret regex")
});

pub struct SensitiveContentRedactor;

impl SensitiveContentRedactor {
    pub fn redact(input: &str) -> String {
        let step1 = GEMINI_RE.replace_all(input, "[REDACTED_GEMINI_KEY]");
        let step2 = OAUTH_RE.replace_all(&step1, "[REDACTED_OAUTH_TOKEN]");
        let step3 = BEARER_RE.replace_all(&step2, "Bearer [REDACTED_TOKEN]");
        let step4 = JSON_SECRET_RE.replace_all(&step3, r#"$1: "[REDACTED_SECRET]""#);
        step4.into_owned()
    }
}

pub struct PinVerifier;

impl PinVerifier {
    pub fn hash_pin(pin: &str, salt: &str) -> Result<String, String> {
        if pin.len() < 4 || pin.len() > 12 || !pin.chars().all(|c| c.is_ascii_digit()) {
            return Err("PIN must contain between 4 and 12 digits".to_string());
        }
        let mut hasher = Sha256::new();
        hasher.update(format!("studyapp-pin-v1:{}:{}", salt, pin).as_bytes());
        Ok(format!("{:x}", hasher.finalize()))
    }

    pub fn verify_pin(pin: &str, salt: &str, expected_hash: &str) -> bool {
        match Self::hash_pin(pin, salt) {
            Ok(computed) => computed == expected_hash,
            Err(_) => false,
        }
    }
}

pub trait SecretVault: Send + Sync {
    fn get_secret(&self, key: &str) -> Result<Option<String>, String>;
    fn set_secret(&self, key: &str, secret: &str) -> Result<(), String>;
    fn delete_secret(&self, key: &str) -> Result<(), String>;
    fn has_secret(&self, key: &str) -> Result<bool, String> {
        Ok(self.get_secret(key)?.is_some())
    }
}

#[derive(Default)]
pub struct InMemorySecretVault {
    secrets: Mutex<HashMap<String, String>>,
}

impl InMemorySecretVault {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SecretVault for InMemorySecretVault {
    fn get_secret(&self, key: &str) -> Result<Option<String>, String> {
        let map = self.secrets.lock().map_err(|e| e.to_string())?;
        Ok(map.get(key).cloned())
    }

    fn set_secret(&self, key: &str, secret: &str) -> Result<(), String> {
        let mut map = self.secrets.lock().map_err(|e| e.to_string())?;
        map.insert(key.to_string(), secret.to_string());
        Ok(())
    }

    fn delete_secret(&self, key: &str) -> Result<(), String> {
        let mut map = self.secrets.lock().map_err(|e| e.to_string())?;
        map.remove(key);
        Ok(())
    }
}

#[tauri::command]
pub fn vault_save_secret(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    key: String,
    secret: String,
) -> Result<(), String> {
    if key.trim().is_empty() {
        return Err("Vault key cannot be empty".to_string());
    }
    if secret.trim().len() < 8 {
        return Err("Secret must contain at least 8 characters".to_string());
    }
    state.set_secret(key.trim(), secret.trim())
}

#[tauri::command]
pub fn vault_has_secret(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    key: String,
) -> Result<bool, String> {
    state.has_secret(key.trim())
}

#[tauri::command]
pub fn vault_delete_secret(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    key: String,
) -> Result<(), String> {
    state.delete_secret(key.trim())
}

#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    fn test_redact_gemini_api_key() {
        let log = "Failed request to Gemini endpoint with key AIzaSyD-9876543210abcdefghijklmnopqrstu on model gemini-1.5-pro";
        let redacted = SensitiveContentRedactor::redact(log);

        assert!(!redacted.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));
        assert!(redacted.contains("[REDACTED_GEMINI_KEY]"));
    }

    #[test]
    fn test_redact_oauth_and_bearer_tokens() {
        let log = "Authorization: Bearer ya29.a0AfH6SMBx1234567890abcdef-ghijklmnop for Google Drive sync";
        let redacted = SensitiveContentRedactor::redact(log);

        assert!(!redacted.contains("ya29.a0AfH6SMBx1234567890abcdef-ghijklmnop"));
        assert!(redacted.contains("[REDACTED_TOKEN]") || redacted.contains("[REDACTED_OAUTH_TOKEN]"));
    }

    #[test]
    fn test_redact_json_secret_fields() {
        let json_log = r#"{"action": "saveSettings", "apiKey": "super-secret-key-12345", "theme": "dark"}"#;
        let redacted = SensitiveContentRedactor::redact(json_log);

        assert!(!redacted.contains("super-secret-key-12345"));
        assert!(redacted.contains(r#""apiKey": "[REDACTED_SECRET]""#));
        assert!(redacted.contains(r#""theme": "dark""#));
    }

    #[test]
    fn test_pin_verifier_hashing_and_verification() {
        let salt = "device-salt-uuid-42";
        let pin = "123456";

        let hash = PinVerifier::hash_pin(pin, salt).expect("hash_pin should succeed");
        assert!(!hash.is_empty());

        // Correct PIN verifies
        assert!(PinVerifier::verify_pin(pin, salt, &hash));

        // Wrong PIN fails
        assert!(!PinVerifier::verify_pin("654321", salt, &hash));

        // Wrong salt fails
        assert!(!PinVerifier::verify_pin(pin, "wrong-salt", &hash));
    }

    #[test]
    fn test_pin_verifier_rejects_invalid_pin_length_and_chars() {
        let salt = "salt";

        // Too short (< 4 digits)
        assert!(PinVerifier::hash_pin("123", salt).is_err());

        // Too long (> 12 digits)
        assert!(PinVerifier::hash_pin("1234567890123", salt).is_err());

        // Non-digit characters
        assert!(PinVerifier::hash_pin("123a", salt).is_err());
        assert!(PinVerifier::hash_pin("abcd", salt).is_err());
    }

    #[test]
    fn test_in_memory_secret_vault_crud() {
        let vault = InMemorySecretVault::new();

        // Initially empty
        assert_eq!(vault.get_secret("gemini_key").unwrap(), None);
        assert!(!vault.has_secret("gemini_key").unwrap());

        // Set secret
        vault.set_secret("gemini_key", "secret-value-1").unwrap();
        assert!(vault.has_secret("gemini_key").unwrap());
        assert_eq!(
            vault.get_secret("gemini_key").unwrap(),
            Some("secret-value-1".to_string())
        );

        // Update secret
        vault.set_secret("gemini_key", "secret-value-2").unwrap();
        assert!(vault.has_secret("gemini_key").unwrap());
        assert_eq!(
            vault.get_secret("gemini_key").unwrap(),
            Some("secret-value-2".to_string())
        );

        // Delete secret
        vault.delete_secret("gemini_key").unwrap();
        assert!(!vault.has_secret("gemini_key").unwrap());
        assert_eq!(vault.get_secret("gemini_key").unwrap(), None);
    }
}
