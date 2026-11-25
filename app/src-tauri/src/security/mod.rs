use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Algorithm, Argon2, Params, Version,
};
use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use uuid::Uuid;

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
    fn argon2_instance() -> Result<Argon2<'static>, String> {
        // OWASP minimum recommended Argon2id parameters: m=19456 KiB (19 MiB), t=2, p=1
        let params = Params::new(19_456, 2, 1, Some(32))
            .map_err(|e| format!("Invalid Argon2id parameters: {}", e))?;
        Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
    }

    fn derive_salt_string(salt: &str) -> Result<SaltString, String> {
        if salt.trim().is_empty() {
            return Err("Salt cannot be empty".to_string());
        }
        let digest = Sha256::digest(format!("studyapp-pin-salt-v2:{}", salt).as_bytes());
        SaltString::encode_b64(&digest[..16])
            .map_err(|e| format!("Failed to encode Argon2id salt: {}", e))
    }

    pub fn hash_pin(pin: &str, salt: &str) -> Result<String, String> {
        if pin.len() < 4 || pin.len() > 12 || !pin.chars().all(|c| c.is_ascii_digit()) {
            return Err("PIN must contain between 4 and 12 digits".to_string());
        }
        let argon2 = Self::argon2_instance()?;
        let salt_string = Self::derive_salt_string(salt)?;
        let hash = argon2
            .hash_password(pin.as_bytes(), &salt_string)
            .map_err(|e| format!("Argon2id hashing failed: {}", e))?;
        Ok(hash.to_string())
    }

    pub fn verify_pin(pin: &str, salt: &str, expected_hash: &str) -> bool {
        if pin.len() < 4 || pin.len() > 12 || !pin.chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
        let Ok(argon2) = Self::argon2_instance() else {
            return false;
        };
        let Ok(expected_salt) = Self::derive_salt_string(salt) else {
            return false;
        };
        let Ok(parsed_hash) = PasswordHash::new(expected_hash) else {
            return false;
        };
        if parsed_hash.algorithm.as_str() != Algorithm::Argon2id.as_str() {
            return false;
        }
        if parsed_hash.salt.map(|s| s.as_str()) != Some(expected_salt.as_str()) {
            return false;
        }
        argon2.verify_password(pin.as_bytes(), &parsed_hash).is_ok()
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

pub const DEFAULT_KEYRING_SERVICE: &str = "com.studyapp.desktop";

pub struct OsKeyringSecretVault {
    service_name: String,
}

impl OsKeyringSecretVault {
    pub fn new(service_name: impl Into<String>) -> Self {
        Self {
            service_name: service_name.into(),
        }
    }

    pub fn default_studyapp() -> Self {
        Self::new(DEFAULT_KEYRING_SERVICE)
    }

    pub fn service_name(&self) -> &str {
        &self.service_name
    }

    fn format_keyring_error(op: &str, err: &keyring::Error) -> String {
        SensitiveContentRedactor::redact(&format!("OS keyring {} failed: {}", op, err))
    }

    fn map_keyring_get_result(
        result: Result<String, keyring::Error>,
    ) -> Result<Option<String>, String> {
        match result {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(Self::format_keyring_error("read", &err)),
        }
    }

    fn map_keyring_delete_result(result: Result<(), keyring::Error>) -> Result<(), String> {
        match result {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(Self::format_keyring_error("delete", &err)),
        }
    }
}

impl SecretVault for OsKeyringSecretVault {
    fn get_secret(&self, key: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(&self.service_name, key)
            .map_err(|e| Self::format_keyring_error("init", &e))?;
        Self::map_keyring_get_result(entry.get_password())
    }

    fn set_secret(&self, key: &str, secret: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(&self.service_name, key)
            .map_err(|e| Self::format_keyring_error("init", &e))?;
        entry
            .set_password(secret)
            .map_err(|e| Self::format_keyring_error("write", &e))
    }

    fn delete_secret(&self, key: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(&self.service_name, key)
            .map_err(|e| Self::format_keyring_error("init", &e))?;
        Self::map_keyring_delete_result(entry.delete_credential())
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

pub const PIN_HASH_VAULT_KEY: &str = "studyapp_pin_hash";
pub const PIN_SALT_VAULT_KEY: &str = "studyapp_pin_salt";
pub const DB_ENCRYPTION_KEY_VAULT_KEY: &str = "studyapp_db_dek";

/// Validates a 256-bit (64 hex chars) database encryption key (DEK) for SQLCipher (RF-122).
pub fn validate_hex_dek(key_hex: &str) -> Result<(), String> {
    if key_hex.len() != 64 || !key_hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Database encryption key must be exactly 64 hexadecimal characters (256-bit)".to_string());
    }
    Ok(())
}

/// Retrieves or generates a 256-bit hex DEK stored exclusively in the OS Keyring (`SecretVault`).
pub fn ensure_database_encryption_key(vault: &dyn SecretVault) -> Result<String, String> {
    if let Some(existing) = vault.get_secret(DB_ENCRYPTION_KEY_VAULT_KEY)? {
        validate_hex_dek(&existing)?;
        return Ok(existing);
    }
    // 256 bits of CSPRNG entropy via two UUID v4 values (32 random bytes = 64 hex chars)
    let u1 = Uuid::new_v4();
    let u2 = Uuid::new_v4();
    let key_hex = format!("{:032x}{:032x}", u1.as_u128(), u2.as_u128());
    validate_hex_dek(&key_hex)?;
    vault.set_secret(DB_ENCRYPTION_KEY_VAULT_KEY, &key_hex)?;
    Ok(key_hex)
}

pub fn pin_set_with_vault(vault: &dyn SecretVault, pin: &str) -> Result<(), String> {
    let salt = Uuid::new_v4().to_string();
    let hash = PinVerifier::hash_pin(pin, &salt)?;
    vault.set_secret(PIN_SALT_VAULT_KEY, &salt)?;
    vault.set_secret(PIN_HASH_VAULT_KEY, &hash)?;
    Ok(())
}

pub fn pin_verify_with_vault(vault: &dyn SecretVault, pin: &str) -> Result<bool, String> {
    let Some(salt) = vault.get_secret(PIN_SALT_VAULT_KEY)? else {
        return Ok(false);
    };
    let Some(hash) = vault.get_secret(PIN_HASH_VAULT_KEY)? else {
        return Ok(false);
    };
    Ok(PinVerifier::verify_pin(pin, &salt, &hash))
}

pub fn pin_has_configured_with_vault(vault: &dyn SecretVault) -> Result<bool, String> {
    Ok(vault.has_secret(PIN_HASH_VAULT_KEY)? && vault.has_secret(PIN_SALT_VAULT_KEY)?)
}

pub fn pin_remove_with_vault(vault: &dyn SecretVault, current_pin: &str) -> Result<(), String> {
    if !pin_verify_with_vault(vault, current_pin)? {
        return Err("Invalid current PIN".to_string());
    }
    vault.delete_secret(PIN_HASH_VAULT_KEY)?;
    vault.delete_secret(PIN_SALT_VAULT_KEY)?;
    Ok(())
}

#[tauri::command]
pub fn pin_set(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    pin: String,
) -> Result<(), String> {
    pin_set_with_vault(state.inner().as_ref(), &pin)
}

#[tauri::command]
pub fn pin_verify(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    pin: String,
) -> Result<bool, String> {
    pin_verify_with_vault(state.inner().as_ref(), &pin)
}

#[tauri::command]
pub fn pin_has_configured(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
) -> Result<bool, String> {
    pin_has_configured_with_vault(state.inner().as_ref())
}

#[tauri::command]
pub fn pin_remove(
    state: tauri::State<'_, std::sync::Arc<dyn SecretVault>>,
    current_pin: String,
) -> Result<(), String> {
    pin_remove_with_vault(state.inner().as_ref(), &current_pin)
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
        assert!(hash.starts_with("$argon2id$"), "hash must use Argon2id PHC format");

        // Correct PIN verifies
        assert!(PinVerifier::verify_pin(pin, salt, &hash));

        // Wrong PIN fails
        assert!(!PinVerifier::verify_pin("654321", salt, &hash));

        // Wrong salt fails
        assert!(!PinVerifier::verify_pin(pin, "wrong-salt", &hash));
    }

    #[test]
    fn test_pin_vault_lifecycle() {
        let vault = InMemorySecretVault::new();
        assert!(!pin_has_configured_with_vault(&vault).unwrap());
        assert!(!pin_verify_with_vault(&vault, "123456").unwrap());

        pin_set_with_vault(&vault, "123456").unwrap();
        assert!(pin_has_configured_with_vault(&vault).unwrap());
        assert!(pin_verify_with_vault(&vault, "123456").unwrap());
        assert!(!pin_verify_with_vault(&vault, "000000").unwrap());

        assert!(pin_remove_with_vault(&vault, "000000").is_err());
        assert!(pin_has_configured_with_vault(&vault).unwrap());

        pin_remove_with_vault(&vault, "123456").unwrap();
        assert!(!pin_has_configured_with_vault(&vault).unwrap());
    }

    #[test]
    fn test_ensure_database_encryption_key_generates_and_persists_256_bit_hex() {
        let vault = InMemorySecretVault::new();
        let dek1 = ensure_database_encryption_key(&vault).unwrap();
        assert_eq!(dek1.len(), 64);
        assert!(validate_hex_dek(&dek1).is_ok());

        let dek2 = ensure_database_encryption_key(&vault).unwrap();
        assert_eq!(dek1, dek2);

        assert!(validate_hex_dek("short").is_err());
        assert!(validate_hex_dek(&"z".repeat(64)).is_err());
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

    #[test]
    fn test_os_keyring_default_service_name() {
        let vault = OsKeyringSecretVault::default_studyapp();
        assert_eq!(vault.service_name(), "com.studyapp.desktop");
    }

    #[test]
    fn test_os_keyring_maps_no_entry_to_none_on_read_and_ok_on_delete() {
        assert_eq!(
            OsKeyringSecretVault::map_keyring_get_result(Err(keyring::Error::NoEntry)).unwrap(),
            None
        );
        assert!(
            OsKeyringSecretVault::map_keyring_delete_result(Err(keyring::Error::NoEntry)).is_ok()
        );
    }

    #[test]
    fn test_os_keyring_redacts_sensitive_content_in_errors() {
        let err = keyring::Error::BadEncoding(
            b"failed with AIzaSyD-9876543210abcdefghijklmnopqrstu".to_vec(),
        );
        let formatted = OsKeyringSecretVault::format_keyring_error("read", &err);
        assert!(!formatted.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));

        let err_with_key = keyring::Error::Invalid(
            "apiKey".to_string(),
            "AIzaSyD-9876543210abcdefghijklmnopqrstu".to_string(),
        );
        let formatted_invalid = OsKeyringSecretVault::format_keyring_error("write", &err_with_key);
        assert!(!formatted_invalid.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));
        assert!(formatted_invalid.contains("[REDACTED_GEMINI_KEY]"));
    }
}
