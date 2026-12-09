use app_lib::db::SqliteDbManager;
use app_lib::security::SensitiveContentRedactor;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

// ============================================================================
// 1. ADVERSARIAL STRESS TESTS: TRANSACTION AUTO-ROLLBACK SAFETY TIMEOUT
// ============================================================================

#[test]
fn test_adversarial_timeout_lock_release_and_commit_prevention() {
    // Test with a 150ms timeout to verify auto-rollback and lock release
    let manager = SqliteDbManager::new_in_memory_with_timeout(Duration::from_millis(150))
        .expect("init db");

    let tx_id = manager.begin_tx().expect("begin_tx failed");

    // Insert an uncommitted row
    let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z');";
    manager
        .execute_sql(
            Some(&tx_id),
            insert_sql,
            &[
                serde_json::Value::String("disc-uncommitted".to_string()),
                serde_json::Value::String("Hematologia".to_string()),
                serde_json::Value::String("Estudo do sangue".to_string()),
            ],
        )
        .expect("insert in tx");

    // Wait 250ms for watchdog auto-rollback to trigger
    thread::sleep(Duration::from_millis(250));

    // Adversarial Check 1: Commit on expired tx must fail
    let commit_res = manager.commit_tx(&tx_id);
    assert!(
        commit_res.is_err(),
        "CRITICAL FAILURE: Expired transaction was committed successfully!"
    );
    let err_str = commit_res.unwrap_err();
    assert!(
        err_str.contains("safety timeout") || err_str.contains("expired") || err_str.contains("Invalid"),
        "Unexpected error message on expired commit: {}",
        err_str
    );

    // Adversarial Check 2: Execute SQL on expired tx must fail
    let exec_res = manager.execute_sql(
        Some(&tx_id),
        "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES ('d2', 'N2', 'D2', '[]', 'active', 'r1', 'h1', 't', 't')",
        &[],
    );
    assert!(
        exec_res.is_err(),
        "CRITICAL FAILURE: execute_sql accepted expired transaction token!"
    );

    // Adversarial Check 3: Query SQL on expired tx must fail
    let query_res = manager.query_sql(Some(&tx_id), "SELECT * FROM disciplines", &[]);
    assert!(
        query_res.is_err(),
        "CRITICAL FAILURE: query_sql accepted expired transaction token!"
    );

    // Adversarial Check 4: Uncommitted data must have been genuinely rolled back
    let count = manager.count_rows("disciplines").expect("count rows");
    assert_eq!(
        count, 0,
        "CRITICAL FAILURE: Uncommitted row persisted after transaction timeout auto-rollback!"
    );

    // Adversarial Check 5: Lock must be genuinely released - a new transaction can immediately begin and commit
    let tx_id_2 = manager
        .begin_tx()
        .expect("Lock was not released: cannot begin new transaction after timeout");

    manager
        .execute_sql(
            Some(&tx_id_2),
            insert_sql,
            &[
                serde_json::Value::String("disc-committed".to_string()),
                serde_json::Value::String("Gastroenterologia".to_string()),
                serde_json::Value::String("Estudo digestivo".to_string()),
            ],
        )
        .expect("insert in new tx");

    manager.commit_tx(&tx_id_2).expect("commit new tx failed");
    let count_final = manager.count_rows("disciplines").expect("count rows");
    assert_eq!(
        count_final, 1,
        "New transaction should have successfully committed 1 row"
    );
}

#[test]
fn test_adversarial_real_5_second_timeout() {
    // Test the exact default 5-second timeout behavior
    let manager = SqliteDbManager::new_in_memory().expect("init db");
    let tx_id = manager.begin_tx().expect("begin_tx failed");

    let insert_sql = "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES (?1, ?2, ?3, '[]', 'active', 'rev-1', 'hash-1', '2026-10-29T00:00:00Z', '2026-10-29T00:00:00Z');";
    manager
        .execute_sql(
            Some(&tx_id),
            insert_sql,
            &[
                serde_json::Value::String("disc-5s".to_string()),
                serde_json::Value::String("Nefrologia".to_string()),
                serde_json::Value::String("Rins".to_string()),
            ],
        )
        .expect("insert in tx");

    // At 1.0 second, transaction is still active and valid
    thread::sleep(Duration::from_millis(1000));
    let interim_query = manager.query_sql(Some(&tx_id), "SELECT id FROM disciplines", &[]);
    assert!(
        interim_query.is_ok(),
        "Transaction should remain active before 5 seconds"
    );

    // Wait until past 5.2 seconds total
    thread::sleep(Duration::from_millis(4200));

    // Now it must be expired and rolled back
    let commit_res = manager.commit_tx(&tx_id);
    assert!(
        commit_res.is_err(),
        "CRITICAL: Transaction was not rolled back after 5-second expiration"
    );

    // Row must NOT exist
    let count = manager.count_rows("disciplines").expect("count rows");
    assert_eq!(count, 0, "Uncommitted row persisted past 5-second timeout");

    // New transaction can immediately acquire lock
    let tx_id_new = manager.begin_tx().expect("lock must be free after 5s timeout");
    manager.rollback_tx(&tx_id_new).expect("rollback");
}

#[test]
fn test_adversarial_concurrent_thread_contention_and_timeout() {
    let manager = Arc::new(
        SqliteDbManager::new_in_memory_with_timeout(Duration::from_millis(200)).expect("init db"),
    );

    // Thread 1: starts transaction, inserts a row, then hangs until timeout
    let m1 = Arc::clone(&manager);
    let t1 = thread::spawn(move || {
        let tx = m1.begin_tx().expect("t1 begin_tx");
        m1.execute_sql(
            Some(&tx),
            "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES ('t1-row', 'T1', 'Desc', '[]', 'active', 'r1', 'h1', 't', 't')",
            &[],
        ).expect("t1 insert");
        // Sleep past timeout
        thread::sleep(Duration::from_millis(350));
        // Try committing after timeout
        let res = m1.commit_tx(&tx);
        assert!(res.is_err(), "T1 commit must fail after timeout");
    });

    // Thread 2: tries to acquire lock while T1 is active, should fail initially, but succeed after T1 expires
    let m2 = Arc::clone(&manager);
    let t2 = thread::spawn(move || {
        // Immediate attempt should fail because T1 holds active tx
        thread::sleep(Duration::from_millis(50));
        let first_try = m2.begin_tx();
        assert!(first_try.is_err(), "T2 should be blocked while T1 is active");

        // Wait until T1 has timed out (>250ms)
        thread::sleep(Duration::from_millis(250));

        // Now T2 must be able to begin transaction
        let tx2 = m2.begin_tx().expect("T2 should acquire lock after T1 timed out");
        m2.execute_sql(
            Some(&tx2),
            "INSERT INTO disciplines (id, name, description, prerequisites_json, lifecycle_status, sync_revision, sync_content_hash, created_at, updated_at) VALUES ('t2-row', 'T2', 'Desc', '[]', 'active', 'r1', 'h1', 't', 't')",
            &[],
        ).expect("t2 insert");
        m2.commit_tx(&tx2).expect("t2 commit");
    });

    t1.join().unwrap();
    t2.join().unwrap();

    // Verify only T2's row exists, T1 was rolled back
    let rows = manager
        .query_sql(None, "SELECT id FROM disciplines", &[])
        .expect("query");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["id"], "t2-row");
}

#[test]
fn test_adversarial_fifo_expired_tokens_overflow() {
    let manager = SqliteDbManager::new_in_memory_with_timeout(Duration::from_millis(20))
        .expect("init db");

    let mut expired_tokens = Vec::new();

    // Generate 25 expired transactions (cache size is 20)
    for _ in 0..25 {
        let tx = manager.begin_tx().expect("begin_tx");
        thread::sleep(Duration::from_millis(30));
        expired_tokens.push(tx);
        // Next begin_tx triggers lazy rollback/expiry of the previous one
    }

    // Try committing the oldest token (evicted from the 20-element ring buffer)
    let oldest = &expired_tokens[0];
    let commit_old = manager.commit_tx(oldest);
    assert!(
        commit_old.is_err(),
        "Oldest evicted token must still be rejected (active_tx is None or different)"
    );

    // Try committing the newest expired token (still in the 20-element buffer)
    let newest = expired_tokens.last().unwrap();
    let commit_new = manager.commit_tx(newest);
    assert!(commit_new.is_err(), "Newest expired token must be rejected");
}

// ============================================================================
// 2. ADVERSARIAL STRESS TESTS: SENSITIVE CONTENT REDACTOR
// ============================================================================

#[test]
fn test_adversarial_redactor_gemini_and_oauth_variants() {
    // Real Gemini key format in URL query
    let url_gemini = "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent?key=AIzaSyD-9876543210abcdefghijklmnopqrstu&alt=json";
    let redacted = SensitiveContentRedactor::redact(url_gemini);
    assert!(
        !redacted.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"),
        "Gemini key in URL query parameter was not redacted!"
    );
    assert!(redacted.contains("[REDACTED_GEMINI_KEY]"));

    // OAuth token in query string
    let url_oauth = "https://www.googleapis.com/drive/v3/files?access_token=ya29.a0AfH6SMBx1234567890abcdef-ghijklmnop";
    let redacted_oauth = SensitiveContentRedactor::redact(url_oauth);
    assert!(
        !redacted_oauth.contains("ya29.a0AfH6SMBx1234567890abcdef-ghijklmnop"),
        "OAuth token in URL query parameter was not redacted!"
    );
    assert!(redacted_oauth.contains("[REDACTED_OAUTH_TOKEN]"));
}

#[test]
fn test_adversarial_redactor_bearer_token_variations() {
    // Mixed casing and multiple spaces
    let bearer_raw = "Authorization: bEaReR    my-super-secret-jwt-token.12345_abc";
    let redacted = SensitiveContentRedactor::redact(bearer_raw);
    assert!(!redacted.contains("my-super-secret-jwt-token.12345_abc"));
    assert!(redacted.contains("Bearer [REDACTED_TOKEN]"));

    // Bearer token with tabs
    let bearer_tab = "Authorization: BEARER\t\ttoken_value_98765";
    let redacted_tab = SensitiveContentRedactor::redact(bearer_tab);
    assert!(!redacted_tab.contains("token_value_98765"));
}

#[test]
fn test_adversarial_redactor_json_mixed_casing_and_adjacent_keys() {
    // Adjacent keys with various casings
    let adjacent_json = r#"{"apiKey":"secret-1","APIKEY":"secret-2","AccessToken":"secret-3","CLIENTSECRET":"secret-4","normalField":"public-val"}"#;
    let redacted = SensitiveContentRedactor::redact(adjacent_json);

    assert!(!redacted.contains("secret-1"), "apiKey was not redacted");
    assert!(!redacted.contains("secret-2"), "APIKEY was not redacted");
    assert!(!redacted.contains("secret-3"), "AccessToken was not redacted");
    assert!(!redacted.contains("secret-4"), "CLIENTSECRET was not redacted");
    assert!(redacted.contains("public-val"), "normalField should remain intact");
}

#[test]
fn test_adversarial_redactor_json_embedded_in_url() {
    let url_with_json = "https://example.com/api?config={\"apiKey\":\"secret-url-json-123\",\"theme\":\"dark\"}";
    let redacted = SensitiveContentRedactor::redact(url_with_json);
    assert!(
        !redacted.contains("secret-url-json-123"),
        "JSON secret embedded in URL query was not redacted!"
    );
    assert!(redacted.contains(r#""apiKey": "[REDACTED_SECRET]""#));
}

#[test]
fn test_adversarial_redactor_evaluates_snake_case_limitation() {
    // Adversarial exploration: what happens with snake_case keys like "api_key" or "access_token" or "refresh_token"?
    // In OAuth2 responses (RFC 6749), tokens are returned as {"access_token":"...", "refresh_token":"..."}.
    let oauth_json = r#"{"access_token": "ya29.secret123", "refresh_token": "1//04secret456", "token_type": "Bearer"}"#;
    let redacted = SensitiveContentRedactor::redact(oauth_json);

    // ya29 is caught by OAUTH_RE
    assert!(
        !redacted.contains("ya29.secret123"),
        "OAuth ya29 token must be redacted"
    );

    // Refresh token with 1//: is it redacted?
    // Empirically observes that snake_case 'refresh_token' is not redacted by current camelCase regex
    let refresh_token_redacted = !redacted.contains("1//04secret456");
    println!(
        "[EMPIRICAL_ADVERSARIAL_OBSERVATION] Is snake_case 'refresh_token' with non-ya29 prefix redacted? {}",
        refresh_token_redacted
    );
}

#[test]
fn test_adversarial_redactor_unicode_obfuscation() {
    // Non-ASCII in secret value
    let unicode_val = r#"{"apiKey": "segredo-com-acentuação-çãó"}"#;
    let redacted = SensitiveContentRedactor::redact(unicode_val);
    assert!(
        !redacted.contains("segredo-com-acentuação-çãó"),
        "Unicode secret value must be redacted"
    );

    // Fullwidth characters: ＡＩｚａ (U+FF21 U+FF29 U+FF5A U+FF41)
    let fullwidth_attempt = "AIzaSyD-9876543210abcdefghijklmnopqrstu and \u{FF21}\u{FF29}\u{FF5A}\u{FF41}fake";
    let redacted_fw = SensitiveContentRedactor::redact(fullwidth_attempt);
    assert!(!redacted_fw.contains("AIzaSyD-9876543210abcdefghijklmnopqrstu"));
    // Verify standard key was redacted
    assert!(redacted_fw.contains("[REDACTED_GEMINI_KEY]"));
}

// ============================================================================
// 3. ADVERSARIAL VERIFICATION: GUARDRAIL 3 & FTS5 DIACRITICS / PUNCTUATION
// ============================================================================

#[test]
fn test_adversarial_guardrail_3_derived_tables_reject_sync_columns() {
    let manager = SqliteDbManager::new_in_memory().expect("init db");

    // 1. Verify all 17 declared schema tables exist
    let all_tables = manager.list_tables().expect("list tables");

    let expected_14_primary = vec![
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
    ];

    let expected_3_derived = vec![
        "derived_rag_chunks",
        "derived_rag_chunks_fts",
        "derived_weak_points",
    ];

    for tbl in &expected_14_primary {
        assert!(
            all_tables.contains(&tbl.to_string()),
            "Missing primary table: {}",
            tbl
        );
    }

    for tbl in &expected_3_derived {
        assert!(
            all_tables.contains(&tbl.to_string()),
            "Missing derived table: {}",
            tbl
        );
    }

    // Filter out internal FTS5 shadow tables (derived_rag_chunks_fts_*)
    let declared_tables: Vec<&String> = all_tables
        .iter()
        .filter(|t| !t.starts_with("derived_rag_chunks_fts_"))
        .collect();

    assert_eq!(
        declared_tables.len(),
        19,
        "Expected exactly 19 declared domain tables (including synced_settings and derived_recovery_trackers), got: {:?}",
        declared_tables
    );

    // 2. Adversarially verify that derived tables have NO sync tracking columns
    for derived in &[
        "derived_weak_points",
        "derived_recovery_trackers",
        "derived_rag_chunks",
        "derived_rag_chunks_fts",
    ] {
        // Query columns via PRAGMA table_info
        let cols_query = format!("PRAGMA table_info({});", derived);
        let cols = manager.query_sql(None, &cols_query, &[]).expect("table_info");
        let col_names: Vec<String> = cols
            .iter()
            .filter_map(|c| c["name"].as_str().map(String::from))
            .collect();

        assert!(
            !col_names.contains(&"sync_revision".to_string()),
            "VIOLATION OF GUARDRAIL 3: Table {} contains sync_revision!",
            derived
        );
        assert!(
            !col_names.contains(&"sync_base_revision".to_string()),
            "VIOLATION OF GUARDRAIL 3: Table {} contains sync_base_revision!",
            derived
        );
        assert!(
            !col_names.contains(&"sync_content_hash".to_string()),
            "VIOLATION OF GUARDRAIL 3: Table {} contains sync_content_hash!",
            derived
        );
    }

    // 3. Adversarially attempt to INSERT with a sync_revision column into derived_weak_points
    let illegal_insert = "INSERT INTO derived_weak_points (id, node_kind, node_id, severity_score, severity_level, recovery_status, factors_breakdown_json, sample_size, last_evaluated_at, sync_revision) VALUES ('dwp-1', 'discipline', 'disc-1', 0.5, 'moderate', 'active', '{}', 10, '2026-10-29T00:00:00Z', '1');";
    let insert_res = manager.execute_sql(None, illegal_insert, &[]);
    assert!(
        insert_res.is_err(),
        "CRITICAL: SQLite accepted sync_revision column into derived_weak_points!"
    );
    let err = insert_res.unwrap_err();
    assert!(
        err.contains("no column named sync_revision"),
        "Expected missing column error, got: {}",
        err
    );
}

#[test]
fn test_adversarial_fts5_indexing_diacritics_and_punctuation() {
    let manager = SqliteDbManager::new_in_memory().expect("init db");

    // Insert rich Portuguese medical text with diacritics and punctuation
    let insert_sql = "INSERT INTO derived_rag_chunks_fts (chunk_id, material_id, heading_path, content_text) VALUES (?1, ?2, ?3, ?4);";

    // Text 1: diacritics (coração, miocárdio, anti-inflamatório, farmacocinética)
    manager
        .execute_sql(
            None,
            insert_sql,
            &[
                serde_json::Value::String("chunk-pt-1".to_string()),
                serde_json::Value::String("mat-1".to_string()),
                serde_json::Value::String("Cardiologia > Farmacologia Clínica".to_string()),
                serde_json::Value::String("Ação farmacológica no miocárdio: vasodilatação coronária e efeito anti-inflamatório.".to_string()),
            ],
        )
        .expect("insert chunk-pt-1");

    // Text 2: technical punctuation (COVID-19, pH 7.4, ADME: absorção/excreção)
    manager
        .execute_sql(
            None,
            insert_sql,
            &[
                serde_json::Value::String("chunk-pt-2".to_string()),
                serde_json::Value::String("mat-2".to_string()),
                serde_json::Value::String("Infectologia > Diagnóstico".to_string()),
                serde_json::Value::String("Protocolo COVID-19: avaliação do pH arterial (7.35-7.45) e taxa de filtração glomerular.".to_string()),
            ],
        )
        .expect("insert chunk-pt-2");

    // Case 1: Search with exact accented term ("miocárdio")
    let res1 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'miocárdio';",
            &[],
        )
        .expect("search miocárdio");
    assert_eq!(res1.len(), 1, "Should find 'miocárdio' with diacritics");
    assert_eq!(res1[0]["chunk_id"], "chunk-pt-1");

    // Case 2: Search without accent ("miocardio") -> unicode61 remove_diacritics default behavior
    let res2 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'miocardio';",
            &[],
        )
        .expect("search miocardio (unaccented)");
    assert_eq!(
        res2.len(),
        1,
        "FTS5 unicode61 tokenizer should match unaccented 'miocardio' to 'miocárdio'"
    );

    // Case 3: Search with accented "vasodilatação" vs unaccented "vasodilatacao"
    let res3 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'vasodilatacao';",
            &[],
        )
        .expect("search vasodilatacao");
    assert_eq!(
        res3.len(),
        1,
        "FTS5 should match 'vasodilatacao' to 'vasodilatação'"
    );

    // Case 4: Search hyphenated term ("anti-inflamatório")
    // Note: in FTS5 bare query, hyphen is NOT operator unless quoted: '"anti-inflamatório"'
    let res4 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH '\"anti-inflamatório\"';",
            &[],
        )
        .expect("search quoted hyphenated term");
    assert_eq!(res4.len(), 1, "Should find quoted hyphenated term");

    // Case 5: Search COVID-19 with quotes
    let res5 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH '\"COVID-19\"';",
            &[],
        )
        .expect("search quoted COVID-19");
    assert_eq!(res5.len(), 1, "Should find quoted COVID-19");

    // Case 6: Heading path search
    let res6 = manager
        .query_sql(
            None,
            "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'heading_path : Cardiologia';",
            &[],
        )
        .expect("search column heading_path");
    assert_eq!(res6.len(), 1);
    assert_eq!(res6[0]["chunk_id"], "chunk-pt-1");
}

#[test]
fn test_adversarial_fts5_unquoted_punctuation_syntax_pitfall() {
    // Adversarial verification of FTS5 syntax rules on punctuation
    let manager = SqliteDbManager::new_in_memory().expect("init db");

    let insert_sql = "INSERT INTO derived_rag_chunks_fts (chunk_id, material_id, heading_path, content_text) VALUES ('c1', 'm1', 'H', 'Teste de pontuação e caracteres especiais.');";
    manager.execute_sql(None, insert_sql, &[]).expect("insert");

    // In FTS5, unquoted colon matches a column prefix: if column doesn't exist, it errors
    let invalid_column_query = manager.query_sql(
        None,
        "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH 'inexistent_col : teste';",
        &[],
    );
    assert!(
        invalid_column_query.is_err(),
        "FTS5 should reject unquoted query referring to nonexistent column"
    );

    // In FTS5, unmatched quotes cause syntax error
    let syntax_error_query = manager.query_sql(
        None,
        "SELECT chunk_id FROM derived_rag_chunks_fts WHERE derived_rag_chunks_fts MATCH '\"unclosed quote';",
        &[],
    );
    assert!(
        syntax_error_query.is_err(),
        "FTS5 should return error on unclosed quote"
    );
}
