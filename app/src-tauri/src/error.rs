use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppError {
    pub code: String,
    pub message: String,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn invalid_identifier(message: impl Into<String>) -> Self {
        Self::new("INVALID_IDENTIFIER", message)
    }

    pub fn empty_node_name(message: impl Into<String>) -> Self {
        Self::new("EMPTY_NODE_NAME", message)
    }

    pub fn duplicate_discipline_name(message: impl Into<String>) -> Self {
        Self::new("DUPLICATE_DISCIPLINE_NAME", message)
    }

    pub fn discipline_not_found(message: impl Into<String>) -> Self {
        Self::new("DISCIPLINE_NOT_FOUND", message)
    }

    pub fn discipline_not_active(message: impl Into<String>) -> Self {
        Self::new("DISCIPLINE_NOT_ACTIVE", message)
    }

    pub fn discipline_not_trashed(message: impl Into<String>) -> Self {
        Self::new("DISCIPLINE_NOT_TRASHED", message)
    }

    pub fn invalid_lifecycle_transition(message: impl Into<String>) -> Self {
        Self::new("INVALID_LIFECYCLE_TRANSITION", message)
    }

    pub fn invalid_trash_timestamp(message: impl Into<String>) -> Self {
        Self::new("INVALID_TRASH_TIMESTAMP", message)
    }

    pub fn storage_error(message: impl Into<String>) -> Self {
        Self::new("STORAGE_ERROR", message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        Self::storage_error(err.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::storage_error(err.to_string())
    }
}
