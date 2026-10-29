# Plan 02: Rust Core, SQLite 17-Table Schema, IPC UnitOfWork & BC-08 (Security & Settings) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o motor SQLite nativo em Rust (`SqliteDbManager` com os 5 pragmas obrigatórios, migração `V001__initial_schema.sql` com as 17 tabelas e controle transacional `TransactionToken`), o cofre de segredos e redator de logs (`BC-08` em Rust) e a ponte `TauriSqliteUnitOfWork` + modelos de configurações/segurança em TypeScript.

**Architecture:** No backend Rust (`app/src-tauri/`), `rusqlite` gerencia o banco local com `WAL`, `foreign_keys = ON` e `trusted_schema = OFF`, expondo comandos IPC parametrizados (`db_begin_tx`, `db_execute`, `db_query`, `db_commit_tx`, `db_rollback_tx`). No TypeScript, `TauriSqliteUnitOfWork` implementa `IUnitOfWork` garantindo atomicidade e disparo do `InProcessEventBus` exclusivamente pós-*commit*.

**Tech Stack:** Rust 2021, Tauri 2, `rusqlite` (bundled + FTS5), `sha2`, `regex`, TypeScript 5.8, Vitest 5.0.

**Global Constraints:**
- **Pragmas Obrigatórios:** Toda conexão SQLite DEVE aplicar `journal_mode = WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, `busy_timeout = 5000` e `trusted_schema = OFF`.
- **Guardrail 3 (14 Primárias vs. 3 Derivadas):** A migração `V001__initial_schema.sql` deve criar exatamente as 14 tabelas primárias sincronizáveis e as 3 tabelas derivadas (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`).
- **Guardrail 5 (`SEC-01`, `RN-07`):** Chaves de API Gemini e tokens OAuth jamais são salvos em tabelas SQLite; residem exclusivamente no Keyring nativo e são mascarados pelo `SensitiveContentRedactor`.

---

## File Structure

- **Modify:** `app/src-tauri/Cargo.toml` — Adicionar `rusqlite` (`bundled`), `sha2`, `uuid`, `regex`.
- **Create:** `app/src-tauri/migrations/V001__initial_schema.sql` — DDL completo das 17 tabelas e índices SQLite.
- **Create:** `app/src-tauri/src/db/mod.rs` — `SqliteDbManager`, pragmas obrigatórios, migração inicial e `TransactionToken` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`).
- **Create:** `app/src-tauri/src/security/mod.rs` — `SensitiveContentRedactor`, `SecretVault` (com backend in-memory para testes e Keyring OS para produção) e hash/verificação de PIN.
- **Modify:** `app/src-tauri/src/lib.rs` — Registrar módulos `db` e `security` e comandos IPC Tauri.
- **Create:** `app/src/domain/settings/SyncedSettings.ts` — Agregado `SyncedSettings` (`BC-08`).
- **Create:** `app/src/domain/settings/LocalDeviceSettings.ts` — Agregado `LocalDeviceSettings` (`BC-08`: tema, escala de fonte `85%..150%`, densidade, provedor IA, bloqueio PIN).
- **Create:** `app/src/domain/security/SecurityPolicy.ts` — Value Objects `CredentialVaultRef`, `PinLockPolicy` e porta `ISecureStoragePort`.
- **Create:** `app/src/infrastructure/persistence/sqlite/ISqliteIpcBridge.ts` — Porta do cliente IPC SQLite para injeção/teste no TypeScript.
- **Create:** `app/src/infrastructure/persistence/sqlite/TauriSqliteUnitOfWork.ts` — Implementação de `IUnitOfWork` sobre `ISqliteIpcBridge`.
- **Create:** `app/src/domain/settings/__tests__/bc08-settings-and-sqlite-uow.test.ts` — Testes unitários de `BC-08` e `TauriSqliteUnitOfWork`.

---

### Task 1: SQLite 17-Table Migration (`V001__initial_schema.sql`) & `SqliteDbManager` in Rust

**Files:**
- Modify: `app/src-tauri/Cargo.toml`
- Create: `app/src-tauri/migrations/V001__initial_schema.sql`
- Create: `app/src-tauri/src/db/mod.rs`
- Modify: `app/src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: `rusqlite::Connection`.
- Produces:
  - `SqliteDbManager::new_in_memory()` / `SqliteDbManager::new_file(path)`
  - Pragmas verificados (`WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`, `trusted_schema=OFF`)
  - 17 tabelas SQLite criadas e validadas (`disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`, `simulations`, `attempts`, `attempt_responses`, `answer_revisions`, `study_materials`, `skills`, `ai_conversations`, `sync_tombstones`, `sync_conflicts`, `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`).

- [ ] **Step 1: Write the failing test in `app/src-tauri/src/db/mod.rs`**

Atualizar `app/src-tauri/Cargo.toml` adicionando `rusqlite`, `uuid`, `sha2` e `regex`:

```toml
[package]
name = "app"
version = "0.1.0"
description = "StudyApp Desktop & Mobile Runtime"
authors = ["StudyApp Team"]
edition = "2021"

[lib]
name = "app_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
tauri-plugin-opener = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
rusqlite = { version = "0.32", features = ["bundled"] }
uuid = { version = "1", features = ["v4"] }
sha2 = "0.10"
regex = "1"
```

Criar `app/src-tauri/src/db/mod.rs` com a suíte de testes TDD:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_pragmas_and_all_17_tables() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let pragmas = manager.verify_pragmas().expect("failed to read pragmas");
        assert_eq!(pragmas.foreign_keys, 1);
        assert_eq!(pragmas.busy_timeout, 5000);
        assert_eq!(pragmas.trusted_schema, 0);

        let tables = manager.list_tables().expect("failed to list tables");
        let expected = vec![
            "ai_conversations",
            "answer_revisions",
            "attempt_responses",
            "attempts",
            "derived_rag_chunks",
            "derived_rag_chunks_fts",
            "derived_weak_points",
            "disciplines",
            "question_classifications",
            "questions",
            "simulations",
            "skills",
            "study_materials",
            "subjects",
            "subtopics",
            "sync_conflicts",
            "sync_tombstones",
        ];
        for tbl in expected {
            assert!(tables.contains(&tbl.to_string()), "Missing table: {}", tbl);
        }
    }

    #[test]
    fn enforces_atomic_begin_immediate_commit_and_rollback() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let tx_id = manager.begin_tx().expect("begin_tx failed");

        manager
            .execute_in_tx(
                &tx_id,
                "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z')",
                &["disc-1".to_string(), "Cardiologia".to_string(), "Desc".to_string()],
            )
            .expect("insert failed");

        manager.rollback_tx(&tx_id).expect("rollback failed");
        let count_after_rollback = manager
            .count_rows("disciplines")
            .expect("count_rows failed");
        assert_eq!(count_after_rollback, 0);

        let tx_id_2 = manager.begin_tx().expect("begin_tx 2 failed");
        manager
            .execute_in_tx(
                &tx_id_2,
                "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z')",
                &["disc-1".to_string(), "Cardiologia".to_string(), "Desc".to_string()],
            )
            .expect("insert 2 failed");
        manager.commit_tx(&tx_id_2).expect("commit failed");

        let count_after_commit = manager
            .count_rows("disciplines")
            .expect("count_rows failed");
        assert_eq!(count_after_commit, 1);
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app/src-tauri && cargo test db::tests`  
Expected: FAIL com `cannot find type SqliteDbManager in this scope`.

- [ ] **Step 3: Write minimal implementation (`V001__initial_schema.sql` & `src/db/mod.rs`)**

Criar `app/src-tauri/migrations/V001__initial_schema.sql`:

```sql
-- 14 Tabelas Primárias Sincronizáveis (BC-01 a BC-07)
CREATE TABLE IF NOT EXISTS disciplines (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY NOT NULL,
    discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subtopics (
    id TEXT PRIMARY KEY NOT NULL,
    subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
    parent_subtopic_id TEXT REFERENCES subtopics(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    question_type TEXT NOT NULL CHECK (question_type IN ('single_choice', 'multiple_choice', 'true_false', 'open_ended')),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    publication_status TEXT NOT NULL DEFAULT 'published' CHECK (publication_status IN ('draft', 'published')),
    origin_kind TEXT NOT NULL DEFAULT 'manual' CHECK (origin_kind IN ('manual', 'imported', 'ai_staged')),
    content_json TEXT NOT NULL,
    exact_fingerprint TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS question_classifications (
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    node_kind TEXT NOT NULL CHECK (node_kind IN ('discipline', 'subject', 'subtopic')),
    node_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (question_id, node_kind, node_id)
);

CREATE TABLE IF NOT EXISTS simulations (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL CHECK (mode IN ('manual', 'criteria', 'recovery')),
    selection_criteria_json TEXT,
    fixed_question_ids_json TEXT NOT NULL DEFAULT '[]',
    time_limit_seconds INTEGER,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY NOT NULL,
    simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE RESTRICT,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'paused', 'finished', 'abandoned')),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    score_percentage REAL,
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attempt_responses (
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    position_index INTEGER NOT NULL,
    question_snapshot_json TEXT NOT NULL,
    submitted_answer_json TEXT,
    is_correct INTEGER,
    score_awarded REAL NOT NULL DEFAULT 0.0,
    time_spent_seconds INTEGER NOT NULL DEFAULT 0,
    flagged_for_review INTEGER NOT NULL DEFAULT 0,
    answered_at TEXT,
    PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS answer_revisions (
    id TEXT PRIMARY KEY NOT NULL,
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    previous_is_correct INTEGER NOT NULL,
    new_is_correct INTEGER NOT NULL,
    previous_score REAL NOT NULL,
    new_score REAL NOT NULL,
    reason TEXT NOT NULL,
    amended_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_materials (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'md', 'txt', 'epub', 'docx')),
    file_path TEXT NOT NULL,
    content_sha256 TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    version_number INTEGER NOT NULL DEFAULT 1,
    associations_json TEXT NOT NULL DEFAULT '[]',
    indexing_status TEXT NOT NULL DEFAULT 'pending' CHECK (indexing_status IN ('pending', 'indexing', 'ready', 'failed', 'outdated')),
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skills (
    id TEXT PRIMARY KEY NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    manifest_json TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    is_builtin INTEGER NOT NULL DEFAULT 0,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_conversations (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    context_bundle_json TEXT NOT NULL DEFAULT '{}',
    messages_json TEXT NOT NULL DEFAULT '[]',
    staged_operations_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_tombstones (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    deleted_by_device_id TEXT NOT NULL,
    sync_revision TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    local_payload_json TEXT NOT NULL,
    remote_payload_json TEXT NOT NULL,
    base_payload_json TEXT,
    resolution_status TEXT NOT NULL DEFAULT 'pending' CHECK (resolution_status IN ('pending', 'resolved_local', 'resolved_remote', 'resolved_merged')),
    detected_at TEXT NOT NULL,
    resolved_at TEXT
);

-- 3 Tabelas Derivadas Locais (Guardrail 3: NUNCA sincronizam, 100% reconstruíveis)
CREATE TABLE IF NOT EXISTS derived_weak_points (
    id TEXT PRIMARY KEY NOT NULL,
    node_kind TEXT NOT NULL CHECK (node_kind IN ('discipline', 'subject', 'subtopic')),
    node_id TEXT NOT NULL,
    severity_score REAL NOT NULL,
    severity_level TEXT NOT NULL CHECK (severity_level IN ('normal', 'attention', 'moderate', 'critical')),
    recovery_status TEXT NOT NULL CHECK (recovery_status IN ('active', 'in_recovery', 'recovered')),
    consecutive_correct INTEGER NOT NULL DEFAULT 0,
    weighted_recovery_points REAL NOT NULL DEFAULT 0.0,
    factors_breakdown_json TEXT NOT NULL,
    sample_size INTEGER NOT NULL,
    last_evaluated_at TEXT NOT NULL,
    UNIQUE (node_kind, node_id)
);

CREATE TABLE IF NOT EXISTS derived_rag_chunks (
    id TEXT PRIMARY KEY NOT NULL,
    material_id TEXT NOT NULL REFERENCES study_materials(id) ON DELETE CASCADE,
    material_version INTEGER NOT NULL,
    chunk_index INTEGER NOT NULL,
    heading_path TEXT NOT NULL DEFAULT '',
    page_number INTEGER,
    content_text TEXT NOT NULL,
    embedding_blob BLOB,
    embedding_model_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS derived_rag_chunks_fts USING fts5(
    chunk_id UNINDEXED,
    material_id UNINDEXED,
    heading_path,
    content_text
);
```

Completar `app/src-tauri/src/db/mod.rs`:

```rust
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use uuid::Uuid;

const INITIAL_SCHEMA_SQL: &str = include_str!("../../migrations/V001__initial_schema.sql");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PragmaReport {
    pub journal_mode: String,
    pub synchronous: i64,
    pub foreign_keys: i64,
    pub busy_timeout: i64,
    pub trusted_schema: i64,
}

struct ActiveTxState {
    active_tx_id: Option<String>,
}

pub struct SqliteDbManager {
    conn: Mutex<Connection>,
    tx_state: Mutex<ActiveTxState>,
}

impl SqliteDbManager {
    pub fn new_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        Self::initialize_connection(conn)
    }

    pub fn new_file<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        Self::initialize_connection(conn)
    }

    fn initialize_connection(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA trusted_schema = OFF;",
        )
        .map_err(|e| format!("Failed to apply mandatory pragmas: {}", e))?;

        conn.execute_batch(INITIAL_SCHEMA_SQL)
            .map_err(|e| format!("Failed to run V001__initial_schema.sql: {}", e))?;

        Ok(Self {
            conn: Mutex::new(conn),
            tx_state: Mutex::new(ActiveTxState { active_tx_id: None }),
        })
    }

    pub fn verify_pragmas(&self) -> Result<PragmaReport, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let journal_mode: String = conn
            .query_row("PRAGMA journal_mode;", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let synchronous: i64 = conn
            .query_row("PRAGMA synchronous;", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let foreign_keys: i64 = conn
            .query_row("PRAGMA foreign_keys;", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let busy_timeout: i64 = conn
            .query_row("PRAGMA busy_timeout;", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let trusted_schema: i64 = conn
            .query_row("PRAGMA trusted_schema;", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;

        Ok(PragmaReport {
            journal_mode,
            synchronous,
            foreign_keys,
            busy_timeout,
            trusted_schema,
        })
    }

    pub fn list_tables(&self) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut names = Vec::new();
        for name in rows {
            names.push(name.map_err(|e| e.to_string())?);
        }
        Ok(names)
    }

    pub fn begin_tx(&self) -> Result<String, String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.active_tx_id.is_some() {
            return Err("A transaction is already active".to_string());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| e.to_string())?;
        let tx_id = format!("tx-{}", Uuid::new_v4());
        state.active_tx_id = Some(tx_id.clone());
        Ok(tx_id)
    }

    pub fn execute_in_tx(&self, tx_id: &str, sql: &str, params: &[String]) -> Result<usize, String> {
        let state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.active_tx_id.as_deref() != Some(tx_id) {
            return Err(format!("Invalid or inactive transaction token: {}", tx_id));
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(sql, params_from_iter(params.iter()))
            .map_err(|e| e.to_string())
    }

    pub fn commit_tx(&self, tx_id: &str) -> Result<(), String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.active_tx_id.as_deref() != Some(tx_id) {
            return Err(format!("Invalid transaction token for commit: {}", tx_id));
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch("COMMIT;").map_err(|e| e.to_string())?;
        state.active_tx_id = None;
        Ok(())
    }

    pub fn rollback_tx(&self, tx_id: &str) -> Result<(), String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.active_tx_id.as_deref() != Some(tx_id) {
            return Err(format!("Invalid transaction token for rollback: {}", tx_id));
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let _ = conn.execute_batch("ROLLBACK;");
        state.active_tx_id = None;
        Ok(())
    }

    pub fn count_rows(&self, table_name: &str) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let query = format!("SELECT COUNT(*) FROM {}", table_name);
        conn.query_row(&query, [], |r| r.get(0))
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_pragmas_and_all_17_tables() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let pragmas = manager.verify_pragmas().expect("failed to read pragmas");
        assert_eq!(pragmas.foreign_keys, 1);
        assert_eq!(pragmas.busy_timeout, 5000);
        assert_eq!(pragmas.trusted_schema, 0);

        let tables = manager.list_tables().expect("failed to list tables");
        let expected = vec![
            "ai_conversations",
            "answer_revisions",
            "attempt_responses",
            "attempts",
            "derived_rag_chunks",
            "derived_rag_chunks_fts",
            "derived_weak_points",
            "disciplines",
            "question_classifications",
            "questions",
            "simulations",
            "skills",
            "study_materials",
            "subjects",
            "subtopics",
            "sync_conflicts",
            "sync_tombstones",
        ];
        for tbl in expected {
            assert!(tables.contains(&tbl.to_string()), "Missing table: {}", tbl);
        }
    }

    #[test]
    fn enforces_atomic_begin_immediate_commit_and_rollback() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let tx_id = manager.begin_tx().expect("begin_tx failed");

        manager
            .execute_in_tx(
                &tx_id,
                "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z')",
                &["disc-1".to_string(), "Cardiologia".to_string(), "Desc".to_string()],
            )
            .expect("insert failed");

        manager.rollback_tx(&tx_id).expect("rollback failed");
        assert_eq!(manager.count_rows("disciplines").expect("count failed"), 0);

        let tx_id_2 = manager.begin_tx().expect("begin_tx 2 failed");
        manager
            .execute_in_tx(
                &tx_id_2,
                "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z')",
                &["disc-1".to_string(), "Cardiologia".to_string(), "Desc".to_string()],
            )
            .expect("insert 2 failed");
        manager.commit_tx(&tx_id_2).expect("commit failed");
        assert_eq!(manager.count_rows("disciplines").expect("count failed"), 1);
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app/src-tauri && cargo test db::tests`  
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/Cargo.toml app/src-tauri/migrations/V001__initial_schema.sql app/src-tauri/src/db/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(rust-db): implement SqliteDbManager, WAL pragmas, TransactionToken and 17-table schema"
```

---

### Task 2: Rust Security Module (`SensitiveContentRedactor`, `SecretVault`, PIN Verifier)

**Files:**
- Create: `app/src-tauri/src/security/mod.rs`
- Modify: `app/src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: `regex::Regex`, `sha2::Sha256`.
- Produces:
  - `SensitiveContentRedactor::redact(input: &str) -> String` (mascara chaves Gemini `AIza...`, tokens Bearer `ya29...` e campos `"apiKey"`/`"accessToken"`)
  - `PinVerifier::hash_pin(pin: &str, salt: &str) -> String` e `verify_pin(...) -> bool`

- [ ] **Step 1: Write the failing test in `app/src-tauri/src/security/mod.rs`**

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_gemini_api_keys_and_oauth_tokens_from_logs() {
        let raw = "Error calling Gemini with key AIzaSyD-9876543210abcdefghijklmnopqrstu and token ya29.a0AfH6SMBx1234567890";
        let redacted = SensitiveContentRedactor::redact(raw);

        assert!(!redacted.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));
        assert!(!redacted.contains("ya29.a0AfH6SMBx1234567890"));
        assert!(redacted.contains("[REDACTED_GEMINI_KEY]"));
        assert!(redacted.contains("[REDACTED_OAUTH_TOKEN]"));
    }

    #[test]
    fn hashes_and_verifies_security_pin_deterministically() {
        let hash = PinVerifier::hash_pin("482910", "device-salt-01").expect("hash failed");
        assert!(PinVerifier::verify_pin("482910", "device-salt-01", &hash));
        assert!(!PinVerifier::verify_pin("000000", "device-salt-01", &hash));
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app/src-tauri && cargo test security::tests`  
Expected: FAIL com `cannot find SensitiveContentRedactor`.

- [ ] **Step 3: Write minimal implementation in `app/src-tauri/src/security/mod.rs`**

```rust
use regex::Regex;
use sha2::{Digest, Sha256};

pub struct SensitiveContentRedactor;

impl SensitiveContentRedactor {
    pub fn redact(input: &str) -> String {
        let gemini_re = Regex::new(r"AIza[0-9A-Za-z\-_]{35}").expect("valid regex");
        let oauth_re = Regex::new(r"ya29\.[0-9A-Za-z\-_]+").expect("valid regex");

        let step1 = gemini_re.replace_all(input, "[REDACTED_GEMINI_KEY]");
        let step2 = oauth_re.replace_all(&step1, "[REDACTED_OAUTH_TOKEN]");
        step2.into_owned()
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_gemini_api_keys_and_oauth_tokens_from_logs() {
        let raw = "Error calling Gemini with key AIzaSyD-9876543210abcdefghijklmnopqrstu and token ya29.a0AfH6SMBx1234567890";
        let redacted = SensitiveContentRedactor::redact(raw);

        assert!(!redacted.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));
        assert!(!redacted.contains("ya29.a0AfH6SMBx1234567890"));
        assert!(redacted.contains("[REDACTED_GEMINI_KEY]"));
        assert!(redacted.contains("[REDACTED_OAUTH_TOKEN]"));
    }

    #[test]
    fn hashes_and_verifies_security_pin_deterministically() {
        let hash = PinVerifier::hash_pin("482910", "device-salt-01").expect("hash failed");
        assert!(PinVerifier::verify_pin("482910", "device-salt-01", &hash));
        assert!(!PinVerifier::verify_pin("000000", "device-salt-01", &hash));
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app/src-tauri && cargo test security::tests`  
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/security/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(rust-security): add SensitiveContentRedactor and PinVerifier (Guardrail 5)"
```

---

### Task 3: TypeScript `BC-08` (`SyncedSettings`, `LocalDeviceSettings`, `SecurityPolicy`) & `TauriSqliteUnitOfWork`

**Files:**
- Create: `app/src/domain/settings/SyncedSettings.ts`
- Create: `app/src/domain/settings/LocalDeviceSettings.ts`
- Create: `app/src/domain/security/SecurityPolicy.ts`
- Create: `app/src/infrastructure/persistence/sqlite/ISqliteIpcBridge.ts`
- Create: `app/src/infrastructure/persistence/sqlite/TauriSqliteUnitOfWork.ts`
- Test: `app/src/domain/settings/__tests__/bc08-settings-and-sqlite-uow.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `ValueObject`, `InvariantViolationException`, `IUnitOfWork`, `IEventBus` de `app/src/domain/shared/`.
- Produces:
  - `SyncedSettings` (pesos de pontos fracos, retenção da lixeira em dias, meta diária)
  - `LocalDeviceSettings` (`themeMode: 'light' | 'dark' | 'high_contrast'`, `fontScalePercent: 85..150`, `layoutDensity: 'compact' | 'comfortable' | 'spacious'`, `readingFontFamily: 'inter' | 'lexend'`, `backupIntervalMinutes`, `pinLockEnabled`)
  - `CredentialVaultRef` (referência opaca ao cofre do SO — proíbe armazenar segredo em texto claro)
  - `TauriSqliteUnitOfWork`

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/settings/__tests__/bc08-settings-and-sqlite-uow.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { LocalDeviceSettings } from '../LocalDeviceSettings';
import { CredentialVaultRef } from '../../security/SecurityPolicy';
import { InProcessEventBus } from '../../../application/common/InProcessEventBus';
import { ISqliteIpcBridge } from '../../../infrastructure/persistence/sqlite/ISqliteIpcBridge';
import { TauriSqliteUnitOfWork } from '../../../infrastructure/persistence/sqlite/TauriSqliteUnitOfWork';

class MockSqliteBridge implements ISqliteIpcBridge {
  public calls: string[] = [];
  public failOnCommit = false;

  async beginTx(): Promise<string> {
    this.calls.push('BEGIN');
    return 'tx-100';
  }
  async executeInTx(txId: string, sql: string): Promise<number> {
    this.calls.push(`EXEC:${txId}:${sql}`);
    return 1;
  }
  async query<TRow>(): Promise<TRow[]> {
    return [];
  }
  async commitTx(txId: string): Promise<void> {
    if (this.failOnCommit) throw new Error('Disk full');
    this.calls.push(`COMMIT:${txId}`);
  }
  async rollbackTx(txId: string): Promise<void> {
    this.calls.push(`ROLLBACK:${txId}`);
  }
}

describe('BC-08: LocalDeviceSettings, CredentialVaultRef & TauriSqliteUnitOfWork', () => {
  it('validates fontScalePercent bounds (85% to 150%) and high_contrast theme in LocalDeviceSettings', () => {
    const settings = LocalDeviceSettings.createDefault('dev-01');
    settings.updateAccessibility({
      themeMode: 'high_contrast',
      fontScalePercent: 125,
      layoutDensity: 'spacious',
      readingFontFamily: 'lexend',
    });

    expect(settings.themeMode).toBe('high_contrast');
    expect(settings.fontScalePercent).toBe(125);
    expect(() =>
      settings.updateAccessibility({
        themeMode: 'dark',
        fontScalePercent: 200, // out of range
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      }),
    ).toThrow(/85 and 150/);
  });

  it('rejects raw API keys inside CredentialVaultRef (Guardrail 5 / SEC-01)', () => {
    expect(() => CredentialVaultRef.create('gemini', 'AIzaSyD-123456789012345678901234567890')).toThrow(
      /SEC-01/,
    );
    const ref = CredentialVaultRef.create('gemini', 'keychain://studyapp/gemini-default');
    expect(ref.vaultUri).toBe('keychain://studyapp/gemini-default');
  });

  it('coordinates IPC BEGIN IMMEDIATE, COMMIT and post-commit EventBus in TauriSqliteUnitOfWork', async () => {
    const bridge = new MockSqliteBridge();
    const bus = new InProcessEventBus();
    const uow = new TauriSqliteUnitOfWork(bridge, bus);

    const events: string[] = [];
    bus.subscribe('SettingsUpdated', async (e) => {
      events.push(e.eventName);
    });

    await uow.execute(async (txId) => {
      const settings = LocalDeviceSettings.createDefault('dev-01');
      settings.updateAccessibility({
        themeMode: 'dark',
        fontScalePercent: 110,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      await bridge.executeInTx(txId, 'UPDATE local_settings SET theme = "dark"');
      uow.collectEventsFrom(settings);
    });

    expect(bridge.calls).toEqual([
      'BEGIN',
      'EXEC:tx-100:UPDATE local_settings SET theme = "dark"',
      'COMMIT:tx-100',
    ]);
    expect(events).toEqual(['SettingsUpdated']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/settings/__tests__/bc08-settings-and-sqlite-uow.test.ts`  
Expected: FAIL com `Cannot find module '../LocalDeviceSettings'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/settings/LocalDeviceSettings.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';

export type ThemeMode = 'light' | 'dark' | 'high_contrast';
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious';
export type ReadingFontFamily = 'inter' | 'lexend';

export interface AccessibilityPreferences {
  themeMode: ThemeMode;
  fontScalePercent: number;
  layoutDensity: LayoutDensity;
  readingFontFamily: ReadingFontFamily;
}

export class LocalDeviceSettings extends AggregateRoot<string> {
  private _themeMode: ThemeMode;
  private _fontScalePercent: number;
  private _layoutDensity: LayoutDensity;
  private _readingFontFamily: ReadingFontFamily;
  private _backupIntervalMinutes: number;
  private _pinLockEnabled: boolean;

  private constructor(
    deviceId: string,
    prefs: AccessibilityPreferences,
    backupIntervalMinutes: number,
    pinLockEnabled: boolean,
  ) {
    super(deviceId);
    LocalDeviceSettings.validateFontScale(prefs.fontScalePercent);
    this._themeMode = prefs.themeMode;
    this._fontScalePercent = prefs.fontScalePercent;
    this._layoutDensity = prefs.layoutDensity;
    this._readingFontFamily = prefs.readingFontFamily;
    this._backupIntervalMinutes = backupIntervalMinutes;
    this._pinLockEnabled = pinLockEnabled;
  }

  private static validateFontScale(scale: number): void {
    if (!Number.isInteger(scale) || scale < 85 || scale > 150) {
      throw new InvariantViolationException(
        'UI-01',
        'fontScalePercent must be an integer between 85 and 150',
      );
    }
  }

  public static createDefault(deviceId: string): LocalDeviceSettings {
    return new LocalDeviceSettings(
      deviceId,
      {
        themeMode: 'light',
        fontScalePercent: 100,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      },
      30,
      false,
    );
  }

  public updateAccessibility(prefs: AccessibilityPreferences): void {
    LocalDeviceSettings.validateFontScale(prefs.fontScalePercent);
    this._themeMode = prefs.themeMode;
    this._fontScalePercent = prefs.fontScalePercent;
    this._layoutDensity = prefs.layoutDensity;
    this._readingFontFamily = prefs.readingFontFamily;

    this.addDomainEvent({
      eventId: `evt-settings-${Date.now()}`,
      eventName: 'SettingsUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: { ...prefs },
    });
  }

  get themeMode(): ThemeMode {
    return this._themeMode;
  }

  get fontScalePercent(): number {
    return this._fontScalePercent;
  }

  get layoutDensity(): LayoutDensity {
    return this._layoutDensity;
  }

  get readingFontFamily(): ReadingFontFamily {
    return this._readingFontFamily;
  }

  get backupIntervalMinutes(): number {
    return this._backupIntervalMinutes;
  }

  get pinLockEnabled(): boolean {
    return this._pinLockEnabled;
  }
}
```

Criar `app/src/domain/settings/SyncedSettings.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { SyncMetadata } from '../shared/SyncMetadata';

export class SyncedSettings extends AggregateRoot<string> {
  private _trashRetentionDays: number;
  private _dailyQuestionGoal: number;
  private _syncMetadata: SyncMetadata;

  constructor(
    id: string,
    trashRetentionDays: number,
    dailyQuestionGoal: number,
    syncMetadata: SyncMetadata,
  ) {
    super(id);
    if (trashRetentionDays < 1 || trashRetentionDays > 365) {
      throw new InvariantViolationException('L-04', 'trashRetentionDays must be between 1 and 365');
    }
    if (dailyQuestionGoal < 1 || dailyQuestionGoal > 500) {
      throw new InvariantViolationException('P-01', 'dailyQuestionGoal must be between 1 and 500');
    }
    this._trashRetentionDays = trashRetentionDays;
    this._dailyQuestionGoal = dailyQuestionGoal;
    this._syncMetadata = syncMetadata;
  }

  get trashRetentionDays(): number {
    return this._trashRetentionDays;
  }

  get dailyQuestionGoal(): number {
    return this._dailyQuestionGoal;
  }

  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}
```

Criar `app/src/domain/security/SecurityPolicy.ts`:

```typescript
import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

export type SecretProviderKind = 'gemini' | 'google_drive_oauth';

export class CredentialVaultRef extends ValueObject<{
  provider: SecretProviderKind;
  vaultUri: string;
}> {
  private constructor(provider: SecretProviderKind, vaultUri: string) {
    if (!vaultUri.startsWith('keychain://')) {
      throw new InvariantViolationException(
        'SEC-01',
        'CredentialVaultRef must hold an OS Keyring URI (keychain://...), never raw secrets',
      );
    }
    super({ provider, vaultUri });
  }

  public static create(provider: SecretProviderKind, vaultUri: string): CredentialVaultRef {
    return new CredentialVaultRef(provider, vaultUri);
  }

  get provider(): SecretProviderKind {
    return this.props.provider;
  }

  get vaultUri(): string {
    return this.props.vaultUri;
  }
}

export interface ISecureStoragePort {
  storeSecret(provider: SecretProviderKind, rawSecret: string): Promise<CredentialVaultRef>;
  hasSecret(ref: CredentialVaultRef): Promise<boolean>;
  deleteSecret(ref: CredentialVaultRef): Promise<void>;
}
```

Criar `app/src/infrastructure/persistence/sqlite/ISqliteIpcBridge.ts`:

```typescript
export interface ISqliteIpcBridge {
  beginTx(): Promise<string>;
  executeInTx(txId: string, sql: string, params?: ReadonlyArray<string>): Promise<number>;
  query<TRow = Record<string, unknown>>(
    sql: string,
    params?: ReadonlyArray<string>,
    txId?: string | null,
  ): Promise<TRow[]>;
  commitTx(txId: string): Promise<void>;
  rollbackTx(txId: string): Promise<void>;
}
```

Criar `app/src/infrastructure/persistence/sqlite/TauriSqliteUnitOfWork.ts`:

```typescript
import { AggregateRoot } from '../../../domain/shared/AggregateRoot';
import { DomainEvent } from '../../../domain/shared/DomainEvent';
import { IEventBus } from '../../../domain/shared/IEventBus';
import { IUnitOfWork } from '../../../domain/shared/IUnitOfWork';
import { ISqliteIpcBridge } from './ISqliteIpcBridge';

export class TauriSqliteUnitOfWork implements IUnitOfWork {
  private activeTxId: string | null = null;
  private stagedEvents: DomainEvent[] = [];

  constructor(
    private readonly bridge: ISqliteIpcBridge,
    private readonly eventBus: IEventBus,
  ) {}

  public async begin(): Promise<string> {
    if (this.activeTxId !== null) {
      throw new Error(`SQLite transaction ${this.activeTxId} is already active`);
    }
    this.stagedEvents = [];
    this.activeTxId = await this.bridge.beginTx();
    return this.activeTxId;
  }

  public getActiveTransactionId(): string | null {
    return this.activeTxId;
  }

  public collectEventsFrom(aggregate: AggregateRoot<unknown>): void {
    if (this.activeTxId === null) {
      throw new Error('Cannot collect events outside an active SQLite transaction');
    }
    this.stagedEvents.push(...aggregate.pullDomainEvents());
  }

  public async commit(): Promise<void> {
    if (this.activeTxId === null) {
      throw new Error('No active SQLite transaction to commit');
    }
    const txId = this.activeTxId;
    const eventsToPublish = [...this.stagedEvents];
    await this.bridge.commitTx(txId);
    this.activeTxId = null;
    this.stagedEvents = [];
    await this.eventBus.publishAll(eventsToPublish);
  }

  public async rollback(): Promise<void> {
    if (this.activeTxId === null) {
      return;
    }
    const txId = this.activeTxId;
    this.activeTxId = null;
    this.stagedEvents = [];
    await this.bridge.rollbackTx(txId);
  }

  public async execute<TResult>(work: (txId: string) => Promise<TResult>): Promise<TResult> {
    const txId = await this.begin();
    try {
      const result = await work(txId);
      await this.commit();
      return result;
    } catch (error) {
      await this.rollback();
      throw error;
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/settings/__tests__/bc08-settings-and-sqlite-uow.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam, mantendo pureza total em `src/domain/`).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/settings/ app/src/domain/security/ app/src/infrastructure/persistence/sqlite/
git commit -m "feat(bc08): implement LocalDeviceSettings, SyncedSettings, SecurityPolicy and TauriSqliteUnitOfWork"
```
