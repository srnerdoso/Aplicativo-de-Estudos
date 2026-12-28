use serde::{Deserialize, Serialize};
use std::fmt;

pub mod codes {
    pub const INVALID_IDENTIFIER: &str = "INVALID_IDENTIFIER";
    pub const EMPTY_NODE_NAME: &str = "EMPTY_NODE_NAME";
    pub const INVALID_NODE_NAME: &str = "INVALID_NODE_NAME";
    pub const NODE_NAME_TOO_LONG: &str = "NODE_NAME_TOO_LONG";
    pub const DUPLICATE_DISCIPLINE_NAME: &str = "DUPLICATE_DISCIPLINE_NAME";
    pub const DISCIPLINE_NOT_FOUND: &str = "DISCIPLINE_NOT_FOUND";
    pub const DISCIPLINE_NOT_ACTIVE: &str = "DISCIPLINE_NOT_ACTIVE";
    pub const DISCIPLINE_NOT_TRASHED: &str = "DISCIPLINE_NOT_TRASHED";
    pub const INVALID_LIFECYCLE_TRANSITION: &str = "INVALID_LIFECYCLE_TRANSITION";
    pub const INVALID_TRASH_TIMESTAMP: &str = "INVALID_TRASH_TIMESTAMP";
    pub const STORAGE_ERROR: &str = "STORAGE_ERROR";
}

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
        Self::new(codes::INVALID_IDENTIFIER, message)
    }

    pub fn empty_node_name(message: impl Into<String>) -> Self {
        Self::new(codes::EMPTY_NODE_NAME, message)
    }

    pub fn invalid_node_name(message: impl Into<String>) -> Self {
        Self::new(codes::INVALID_NODE_NAME, message)
    }

    pub fn node_name_too_long(message: impl Into<String>) -> Self {
        Self::new(codes::NODE_NAME_TOO_LONG, message)
    }

    pub fn duplicate_discipline_name(message: impl Into<String>) -> Self {
        Self::new(codes::DUPLICATE_DISCIPLINE_NAME, message)
    }

    pub fn discipline_not_found(message: impl Into<String>) -> Self {
        Self::new(codes::DISCIPLINE_NOT_FOUND, message)
    }

    pub fn discipline_not_active(message: impl Into<String>) -> Self {
        Self::new(codes::DISCIPLINE_NOT_ACTIVE, message)
    }

    pub fn discipline_not_trashed(message: impl Into<String>) -> Self {
        Self::new(codes::DISCIPLINE_NOT_TRASHED, message)
    }

    pub fn invalid_lifecycle_transition(message: impl Into<String>) -> Self {
        Self::new(codes::INVALID_LIFECYCLE_TRANSITION, message)
    }

    pub fn invalid_trash_timestamp(message: impl Into<String>) -> Self {
        Self::new(codes::INVALID_TRASH_TIMESTAMP, message)
    }

    pub fn storage_error(message: impl Into<String>) -> Self {
        Self::new(codes::STORAGE_ERROR, message)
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
