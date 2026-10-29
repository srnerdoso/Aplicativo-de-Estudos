use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use uuid::Uuid;

const INITIAL_SCHEMA_SQL: &str = include_str!("../../migrations/V001__initial_schema.sql");
const DEFAULT_TIMEOUT_SECS: u64 = 5;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PragmaReport {
    pub journal_mode: String,
    pub synchronous: i64,
    pub foreign_keys: i64,
    pub busy_timeout: i64,
    pub trusted_schema: i64,
}

#[derive(Debug, Clone)]
pub struct TransactionToken {
    pub id: String,
    pub created_at: Instant,
    pub expires_at: Instant,
}

#[derive(Default)]
struct ActiveTxState {
    active_tx: Option<TransactionToken>,
    expired_tx_ids: Vec<String>,
}

impl ActiveTxState {
    fn record_expired(&mut self, tx_id: &str) {
        if self.expired_tx_ids.len() >= 20 {
            self.expired_tx_ids.remove(0);
        }
        self.expired_tx_ids.push(tx_id.to_string());
    }

    fn is_expired(&self, tx_id: &str) -> bool {
        self.expired_tx_ids.iter().any(|id| id == tx_id)
    }
}

#[derive(Clone)]
pub struct SqliteDbManager {
    conn: Arc<Mutex<Connection>>,
    tx_state: Arc<Mutex<ActiveTxState>>,
    timeout_duration: Duration,
}

impl SqliteDbManager {
    pub fn new_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        Self::initialize_connection(conn, Duration::from_secs(DEFAULT_TIMEOUT_SECS))
    }

    pub fn new_in_memory_with_timeout(timeout: Duration) -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        Self::initialize_connection(conn, timeout)
    }

    pub fn new_file<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        Self::initialize_connection(conn, Duration::from_secs(DEFAULT_TIMEOUT_SECS))
    }

    pub fn new_file_with_timeout<P: AsRef<Path>>(path: P, timeout: Duration) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        Self::initialize_connection(conn, timeout)
    }

    fn initialize_connection(conn: Connection, timeout_duration: Duration) -> Result<Self, String> {
        // Enforce the 5 mandatory connection pragmas
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;
             PRAGMA trusted_schema = OFF;",
        )
        .map_err(|e| format!("Failed to apply mandatory pragmas: {}", e))?;

        // Run initial migration V001 creating 14 primary + 3 derived tables
        conn.execute_batch(INITIAL_SCHEMA_SQL)
            .map_err(|e| format!("Failed to execute V001__initial_schema.sql: {}", e))?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            tx_state: Arc::new(Mutex::new(ActiveTxState::default())),
            timeout_duration,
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

    pub fn count_rows(&self, table_name: &str) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let query = format!("SELECT COUNT(*) FROM {}", table_name);
        conn.query_row(&query, [], |r| r.get(0))
            .map_err(|e| e.to_string())
    }

    pub fn begin_tx(&self) -> Result<String, String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;

        // Check if there is an existing transaction; if expired, clean it up
        if let Some(ref existing) = state.active_tx {
            if Instant::now() > existing.expires_at {
                let conn = self.conn.lock().map_err(|e| e.to_string())?;
                let _ = conn.execute_batch("ROLLBACK;");
                let expired_id = existing.id.clone();
                state.record_expired(&expired_id);
                state.active_tx = None;
            } else {
                return Err("A transaction is already active".to_string());
            }
        }

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| e.to_string())?;

        let tx_id = format!("tx-{}", Uuid::new_v4());
        let now = Instant::now();
        let expires_at = now + self.timeout_duration;

        state.active_tx = Some(TransactionToken {
            id: tx_id.clone(),
            created_at: now,
            expires_at,
        });

        // Spawn background watchdog thread for active auto-rollback safety timeout
        let conn_clone = Arc::clone(&self.conn);
        let tx_state_clone = Arc::clone(&self.tx_state);
        let watchdog_tx_id = tx_id.clone();
        let timeout = self.timeout_duration;

        std::thread::spawn(move || {
            std::thread::sleep(timeout);
            let mut state = match tx_state_clone.lock() {
                Ok(s) => s,
                Err(p) => p.into_inner(),
            };
            if let Some(ref token) = state.active_tx {
                if token.id == watchdog_tx_id && Instant::now() >= token.expires_at {
                    eprintln!(
                        "[TX_TIMEOUT_SAFETY_ROLLBACK] Transaction {} timed out after {:?}. Auto-rolling back.",
                        watchdog_tx_id, timeout
                    );
                    if let Ok(conn) = conn_clone.lock() {
                        let _ = conn.execute_batch("ROLLBACK;");
                    }
                    state.record_expired(&watchdog_tx_id);
                    state.active_tx = None;
                }
            }
        });

        Ok(tx_id)
    }

    pub fn commit_tx(&self, tx_id: &str) -> Result<(), String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.is_expired(tx_id) {
            return Err(format!(
                "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                tx_id
            ));
        }
        match &state.active_tx {
            Some(token) if token.id == tx_id => {
                if Instant::now() > token.expires_at {
                    let conn = self.conn.lock().map_err(|e| e.to_string())?;
                    let _ = conn.execute_batch("ROLLBACK;");
                    state.record_expired(tx_id);
                    state.active_tx = None;
                    return Err(format!(
                        "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                        tx_id
                    ));
                }
                let conn = self.conn.lock().map_err(|e| e.to_string())?;
                conn.execute_batch("COMMIT;").map_err(|e| e.to_string())?;
                state.active_tx = None;
                Ok(())
            }
            _ => Err(format!("Invalid transaction token for commit: {}", tx_id)),
        }
    }

    pub fn rollback_tx(&self, tx_id: &str) -> Result<(), String> {
        let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
        if state.is_expired(tx_id) {
            return Ok(());
        }
        match &state.active_tx {
            Some(token) if token.id == tx_id => {
                let conn = self.conn.lock().map_err(|e| e.to_string())?;
                let _ = conn.execute_batch("ROLLBACK;");
                state.active_tx = None;
                Ok(())
            }
            _ => Err(format!("Invalid transaction token for rollback: {}", tx_id)),
        }
    }

    pub fn execute_sql(
        &self,
        tx_id: Option<&str>,
        sql: &str,
        params: &[serde_json::Value],
    ) -> Result<usize, String> {
        if let Some(token_id) = tx_id {
            let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
            if state.is_expired(token_id) {
                return Err(format!(
                    "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                    token_id
                ));
            }
            match &state.active_tx {
                Some(token) if token.id == token_id => {
                    if Instant::now() > token.expires_at {
                        let conn = self.conn.lock().map_err(|e| e.to_string())?;
                        let _ = conn.execute_batch("ROLLBACK;");
                        state.record_expired(token_id);
                        state.active_tx = None;
                        return Err(format!(
                            "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                            token_id
                        ));
                    }
                }
                _ => return Err(format!("Invalid or inactive transaction token: {}", token_id)),
            }
        }

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let rusqlite_params: Vec<rusqlite::types::Value> =
            params.iter().map(json_to_rusqlite_value).collect();

        conn.execute(sql, params_from_iter(rusqlite_params.iter()))
            .map_err(|e| e.to_string())
    }

    pub fn execute_in_tx(
        &self,
        tx_id: &str,
        sql: &str,
        params: &[String],
    ) -> Result<usize, String> {
        let json_params: Vec<serde_json::Value> = params
            .iter()
            .map(|s| serde_json::Value::String(s.clone()))
            .collect();
        self.execute_sql(Some(tx_id), sql, &json_params)
    }

    pub fn query_sql(
        &self,
        tx_id: Option<&str>,
        sql: &str,
        params: &[serde_json::Value],
    ) -> Result<Vec<serde_json::Value>, String> {
        if let Some(token_id) = tx_id {
            let mut state = self.tx_state.lock().map_err(|e| e.to_string())?;
            if state.is_expired(token_id) {
                return Err(format!(
                    "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                    token_id
                ));
            }
            match &state.active_tx {
                Some(token) if token.id == token_id => {
                    if Instant::now() > token.expires_at {
                        let conn = self.conn.lock().map_err(|e| e.to_string())?;
                        let _ = conn.execute_batch("ROLLBACK;");
                        state.record_expired(token_id);
                        state.active_tx = None;
                        return Err(format!(
                            "Transaction expired: exceeded 5-second safety timeout and was rolled back: {}",
                            token_id
                        ));
                    }
                }
                _ => return Err(format!("Invalid or inactive transaction token: {}", token_id)),
            }
        }

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let rusqlite_params: Vec<rusqlite::types::Value> =
            params.iter().map(json_to_rusqlite_value).collect();

        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let col_names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();

        let rows = stmt
            .query_map(params_from_iter(rusqlite_params.iter()), |row| {
                let mut map = serde_json::Map::new();
                for (idx, name) in col_names.iter().enumerate() {
                    let val = match row.get_ref(idx).unwrap() {
                        rusqlite::types::ValueRef::Null => serde_json::Value::Null,
                        rusqlite::types::ValueRef::Integer(i) => {
                            serde_json::Value::Number(serde_json::Number::from(i))
                        }
                        rusqlite::types::ValueRef::Real(f) => {
                            serde_json::Number::from_f64(f)
                                .map(serde_json::Value::Number)
                                .unwrap_or(serde_json::Value::Null)
                        }
                        rusqlite::types::ValueRef::Text(t) => {
                            serde_json::Value::String(String::from_utf8_lossy(t).into_owned())
                        }
                        rusqlite::types::ValueRef::Blob(b) => {
                            serde_json::Value::Array(
                                b.iter().map(|&x| serde_json::Value::Number(x.into())).collect(),
                            )
                        }
                    };
                    map.insert(name.clone(), val);
                }
                Ok(serde_json::Value::Object(map))
            })
            .map_err(|e| e.to_string())?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r.map_err(|e| e.to_string())?);
        }
        Ok(results)
    }
}

fn json_to_rusqlite_value(v: &serde_json::Value) -> rusqlite::types::Value {
    match v {
        serde_json::Value::Null => rusqlite::types::Value::Null,
        serde_json::Value::Bool(b) => rusqlite::types::Value::Integer(if *b { 1 } else { 0 }),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                rusqlite::types::Value::Integer(i)
            } else if let Some(u) = n.as_u64() {
                rusqlite::types::Value::Integer(u as i64)
            } else if let Some(f) = n.as_f64() {
                rusqlite::types::Value::Real(f)
            } else {
                rusqlite::types::Value::Null
            }
        }
        serde_json::Value::String(s) => rusqlite::types::Value::Text(s.clone()),
        serde_json::Value::Array(_) | serde_json::Value::Object(_) => {
            rusqlite::types::Value::Text(v.to_string())
        }
    }
}

// ============================================================================
// TAURI IPC COMMANDS
// ============================================================================

#[tauri::command]
pub fn plugin_sqlite_begin(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
) -> Result<String, String> {
    state.begin_tx()
}

#[tauri::command]
pub fn plugin_sqlite_commit(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: String,
) -> Result<(), String> {
    state.commit_tx(&tx_id)
}

#[tauri::command]
pub fn plugin_sqlite_rollback(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: String,
) -> Result<(), String> {
    state.rollback_tx(&tx_id)
}

#[tauri::command]
pub fn plugin_sqlite_execute(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: Option<String>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<usize, String> {
    state.execute_sql(tx_id.as_deref(), &sql, &params.unwrap_or_default())
}

#[tauri::command]
pub fn plugin_sqlite_query(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: Option<String>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<Vec<serde_json::Value>, String> {
    state.query_sql(tx_id.as_deref(), &sql, &params.unwrap_or_default())
}

// Aliases matching alternative plan naming
#[tauri::command]
pub fn db_begin_tx(state: tauri::State<'_, Arc<SqliteDbManager>>) -> Result<String, String> {
    state.begin_tx()
}

#[tauri::command]
pub fn db_commit_tx(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: String,
) -> Result<(), String> {
    state.commit_tx(&tx_id)
}

#[tauri::command]
pub fn db_rollback_tx(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: String,
) -> Result<(), String> {
    state.rollback_tx(&tx_id)
}

#[tauri::command]
pub fn db_execute(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: Option<String>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<usize, String> {
    state.execute_sql(tx_id.as_deref(), &sql, &params.unwrap_or_default())
}

#[tauri::command]
pub fn db_query(
    state: tauri::State<'_, Arc<SqliteDbManager>>,
    tx_id: Option<String>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<Vec<serde_json::Value>, String> {
    state.query_sql(tx_id.as_deref(), &sql, &params.unwrap_or_default())
}

// ============================================================================
// UNIT & INTEGRATION TESTS
// ============================================================================

#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    fn test_mandatory_pragmas_enforced_in_memory() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let pragmas = manager.verify_pragmas().expect("failed to read pragmas");

        // In-memory SQLite returns "memory" for journal_mode even after PRAGMA journal_mode = WAL
        assert!(
            pragmas.journal_mode == "memory" || pragmas.journal_mode == "wal",
            "journal_mode was {}",
            pragmas.journal_mode
        );
        assert_eq!(pragmas.synchronous, 1, "synchronous must be 1 (NORMAL)");
        assert_eq!(pragmas.foreign_keys, 1, "foreign_keys must be 1 (ON)");
        assert_eq!(pragmas.busy_timeout, 5000, "busy_timeout must be 5000 ms");
        assert_eq!(pragmas.trusted_schema, 0, "trusted_schema must be 0 (OFF)");
    }

    #[test]
    fn test_mandatory_pragmas_enforced_file_database() {
        let temp_dir = std::env::temp_dir();
        let db_file = temp_dir.join(format!("studyapp_test_{}.db", Uuid::new_v4()));

        let manager = SqliteDbManager::new_file(&db_file).expect("failed to init file db");
        let pragmas = manager.verify_pragmas().expect("failed to read pragmas");

        // File-based database must strictly evaluate journal_mode to "wal"
        assert_eq!(pragmas.journal_mode, "wal", "journal_mode must be wal");
        assert_eq!(pragmas.synchronous, 1, "synchronous must be 1 (NORMAL)");
        assert_eq!(pragmas.foreign_keys, 1, "foreign_keys must be 1 (ON)");
        assert_eq!(pragmas.busy_timeout, 5000, "busy_timeout must be 5000 ms");
        assert_eq!(pragmas.trusted_schema, 0, "trusted_schema must be 0 (OFF)");

        // Clean up temp database file
        drop(manager);
        let _ = std::fs::remove_file(&db_file);
        let _ = std::fs::remove_file(format!("{}-wal", db_file.display()));
        let _ = std::fs::remove_file(format!("{}-shm", db_file.display()));
    }

    #[test]
    fn test_all_17_tables_and_guardrail_3_segregation() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");
        let tables = manager.list_tables().expect("failed to list tables");

        let expected_tables = vec![
            // 14 Primary syncable tables
            "ai_conversations",
            "answer_revisions",
            "attempt_responses",
            "attempts",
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
            // 3 Local derived tables
            "derived_rag_chunks",
            "derived_rag_chunks_fts",
            "derived_weak_points",
        ];

        for tbl in &expected_tables {
            assert!(
                tables.contains(&tbl.to_string()),
                "Missing expected table in schema: {}",
                tbl
            );
        }
        assert!(tables.len() >= 17, "Expected at least 17 tables, got {}", tables.len());

        // Verify Guardrail 3: derived tables have NO sync_revision column
        let conn = manager.conn.lock().unwrap();
        for derived in &["derived_weak_points", "derived_rag_chunks"] {
            let mut stmt = conn
                .prepare(&format!("PRAGMA table_info({})", derived))
                .unwrap();
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap();
            assert!(
                !cols.contains(&"sync_revision".to_string()),
                "Derived table {} must NOT have sync_revision (Guardrail 3)",
                derived
            );
            assert!(
                !cols.contains(&"sync_content_hash".to_string()),
                "Derived table {} must NOT have sync_content_hash (Guardrail 3)",
                derived
            );
        }
    }

    #[test]
    fn test_fts5_virtual_table_indexing_and_search() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");

        // Insert into FTS5 virtual table
        let insert_sql = "INSERT INTO derived_rag_chunks_fts (chunk_id, material_id, heading_path, content_text) VALUES (?1, ?2, ?3, ?4);";
        let params = vec![
            serde_json::Value::String("chunk-1".to_string()),
            serde_json::Value::String("mat-1".to_string()),
            serde_json::Value::String("Cardiologia > Anatomia".to_string()),
            serde_json::Value::String("O miocárdio é o tecido muscular cardíaco responsável pelas contrações involuntárias.".to_string()),
        ];
        let inserted = manager.execute_sql(None, insert_sql, &params).expect("FTS insert failed");
        assert_eq!(inserted, 1);

        // Perform FTS5 MATCH query
        let query_sql = "SELECT chunk_id, heading_path FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'miocárdio';";
        let results = manager.query_sql(None, query_sql, &[]).expect("FTS query failed");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0]["chunk_id"], "chunk-1");
        assert_eq!(results[0]["heading_path"], "Cardiologia > Anatomia");
    }

    #[test]
    fn test_atomic_transaction_commit_and_rollback() {
        let manager = SqliteDbManager::new_in_memory().expect("failed to init db");

        // 1. Rollback test
        let tx_id = manager.begin_tx().expect("begin_tx failed");
        let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z');";
        let params = vec![
            serde_json::Value::String("disc-rollback".to_string()),
            serde_json::Value::String("Neurologia".to_string()),
            serde_json::Value::String("Estudo do sistema nervoso".to_string()),
        ];

        manager.execute_sql(Some(&tx_id), insert_sql, &params).expect("insert in tx failed");
        manager.rollback_tx(&tx_id).expect("rollback failed");

        let rows_after_rollback = manager.count_rows("disciplines").expect("count failed");
        assert_eq!(rows_after_rollback, 0, "Discipline should not exist after rollback");

        // 2. Commit test
        let tx_id_2 = manager.begin_tx().expect("begin_tx 2 failed");
        let params_2 = vec![
            serde_json::Value::String("disc-commit".to_string()),
            serde_json::Value::String("Farmacologia".to_string()),
            serde_json::Value::String("Estudo de medicamentos".to_string()),
        ];

        manager.execute_sql(Some(&tx_id_2), insert_sql, &params_2).expect("insert 2 failed");
        manager.commit_tx(&tx_id_2).expect("commit failed");

        let rows_after_commit = manager.count_rows("disciplines").expect("count failed");
        assert_eq!(rows_after_commit, 1, "Discipline should exist after commit");
    }

    #[test]
    fn test_transaction_token_timeout_lazy() {
        // Create manager with a short 50ms timeout for test speed
        let manager = SqliteDbManager::new_in_memory_with_timeout(Duration::from_millis(50))
            .expect("init db");

        let tx_id = manager.begin_tx().expect("begin_tx failed");

        // Wait past the timeout duration
        std::thread::sleep(Duration::from_millis(70));

        // Attempting to commit or execute after timeout must fail and auto-rollback
        let commit_res = manager.commit_tx(&tx_id);
        assert!(commit_res.is_err(), "Commit must fail after timeout");
        let err_msg = commit_res.unwrap_err();
        assert!(err_msg.contains("safety timeout"), "Error message must state safety timeout: {}", err_msg);

        // Database should be available for new transactions without lock starvation
        let tx_id_new = manager.begin_tx().expect("New transaction must succeed after previous timed out");
        manager.rollback_tx(&tx_id_new).expect("rollback new tx");
    }

    #[test]
    fn test_transaction_token_timeout_watchdog_auto_rollback() {
        // Create manager with 100ms timeout
        let manager = SqliteDbManager::new_in_memory_with_timeout(Duration::from_millis(100))
            .expect("init db");

        let tx_id = manager.begin_tx().expect("begin_tx failed");

        let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z');";
        let params = vec![
            serde_json::Value::String("disc-timeout-dog".to_string()),
            serde_json::Value::String("Cardiologia".to_string()),
            serde_json::Value::String("Desc".to_string()),
        ];
        manager.execute_sql(Some(&tx_id), insert_sql, &params).expect("insert in tx");

        // Sleep 150ms allowing watchdog thread to trigger ROLLBACK automatically
        std::thread::sleep(Duration::from_millis(150));

        // Check that active_tx was cleared by watchdog
        {
            let state = manager.tx_state.lock().unwrap();
            assert!(state.active_tx.is_none(), "Watchdog should clear active_tx");
        }

        // Check that rows were rolled back
        let count = manager.count_rows("disciplines").expect("count rows");
        assert_eq!(count, 0, "Watchdog rollback should revert uncommitted insert");

        // Immediately start another transaction to prove no write lock starvation
        let tx_id_2 = manager.begin_tx().expect("new tx must succeed");
        manager.rollback_tx(&tx_id_2).expect("clean rollback");
    }

    #[test]
    fn test_parameterized_query_returns_json_objects() {
        let manager = SqliteDbManager::new_in_memory().expect("init db");

        let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z');";
        manager
            .execute_sql(
                None,
                insert_sql,
                &[
                    serde_json::Value::String("disc-json-1".to_string()),
                    serde_json::Value::String("Pediatria".to_string()),
                    serde_json::Value::String("Saúde infantil".to_string()),
                ],
            )
            .expect("insert");

        let query_sql = "SELECT id, name, description, sync_revision FROM disciplines WHERE id = ?1;";
        let rows = manager
            .query_sql(None, query_sql, &[serde_json::Value::String("disc-json-1".to_string())])
            .expect("query");

        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["id"], "disc-json-1");
        assert_eq!(rows[0]["name"], "Pediatria");
        assert_eq!(rows[0]["description"], "Saúde infantil");
        assert_eq!(rows[0]["sync_revision"], "rev-1");
    }
}
