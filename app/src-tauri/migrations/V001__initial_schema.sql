-- Migration: V001__initial_schema.sql
-- Description: Initial schema with 14 Primary Syncable Tables and 3 Local Derived Tables (Guardrail 3)

-- ============================================================================
-- 14 PRIMARY SYNCABLE TABLES (BC-01 to BC-07)
-- All primary tables include causal tracking: sync_revision, sync_base_revision,
-- sync_content_hash, updated_at
-- ============================================================================

-- 1. disciplines (BC-01)
CREATE TABLE IF NOT EXISTS disciplines (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    order_index INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 2. subjects (BC-01)
CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY NOT NULL,
    discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    order_index INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 3. subtopics (BC-01)
CREATE TABLE IF NOT EXISTS subtopics (
    id TEXT PRIMARY KEY NOT NULL,
    subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
    parent_subtopic_id TEXT REFERENCES subtopics(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    order_index INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 4. questions (BC-01)
CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    question_type TEXT NOT NULL CHECK (question_type IN ('single_choice', 'multiple_choice', 'true_false', 'open_ended', 'assertion_reasoning')),
    prompt TEXT NOT NULL DEFAULT '',
    statement_format TEXT NOT NULL DEFAULT 'PLAIN_TEXT',
    difficulty TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    difficulty_source TEXT CHECK (difficulty_source IN ('user', 'ai')),
    publication_status TEXT NOT NULL DEFAULT 'published' CHECK (publication_status IN ('draft', 'published')),
    origin_kind TEXT NOT NULL DEFAULT 'manual' CHECK (origin_kind IN ('manual', 'imported', 'ai_staged')),
    content_json TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    bibliography_reference TEXT,
    bibliography_page TEXT,
    exact_fingerprint TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 5. question_classifications (BC-01)
CREATE TABLE IF NOT EXISTS question_classifications (
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    node_kind TEXT NOT NULL CHECK (node_kind IN ('discipline', 'subject', 'subtopic')),
    node_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (question_id, node_kind, node_id)
);

-- 6. simulations (BC-02)
CREATE TABLE IF NOT EXISTS simulations (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL CHECK (mode IN ('manual', 'criteria', 'recovery')),
    selection_criteria_json TEXT,
    fixed_question_ids_json TEXT NOT NULL DEFAULT '[]',
    time_limit_seconds INTEGER,
    correction_timing TEXT NOT NULL DEFAULT 'on_finish' CHECK (correction_timing IN ('after_each_question', 'on_finish')),
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. attempts (BC-02)
CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY NOT NULL,
    simulation_id TEXT NOT NULL REFERENCES simulations(id) ON DELETE RESTRICT,
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'paused', 'finished', 'abandoned')),
    current_question_index INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    paused_at TEXT,
    finished_at TEXT,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    score_percentage REAL,
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL,
    result_json TEXT,
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 8. attempt_responses (BC-02)
CREATE TABLE IF NOT EXISTS attempt_responses (
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    position_index INTEGER NOT NULL,
    question_snapshot_json TEXT NOT NULL,
    submitted_answer_json TEXT,
    evaluation_json TEXT,
    is_correct INTEGER,
    score_awarded REAL NOT NULL DEFAULT 0.0,
    time_spent_seconds INTEGER NOT NULL DEFAULT 0,
    flagged_for_review INTEGER NOT NULL DEFAULT 0,
    answered_at TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (attempt_id, question_id)
);

-- 9. answer_revisions (BC-02)
CREATE TABLE IF NOT EXISTS answer_revisions (
    id TEXT PRIMARY KEY NOT NULL,
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    previous_answer_json TEXT,
    new_answer_json TEXT,
    previous_is_correct INTEGER NOT NULL,
    new_is_correct INTEGER NOT NULL,
    previous_score REAL NOT NULL,
    new_score REAL NOT NULL,
    reason TEXT NOT NULL,
    amended_at TEXT NOT NULL,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 10. study_materials (BC-04)
CREATE TABLE IF NOT EXISTS study_materials (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'md', 'txt', 'epub', 'docx', 'webpage')),
    file_path TEXT NOT NULL,
    content_sha256 TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    version_number INTEGER NOT NULL DEFAULT 1,
    associations_json TEXT NOT NULL DEFAULT '[]',
    indexing_status TEXT NOT NULL DEFAULT 'pending' CHECK (indexing_status IN ('pending', 'indexing', 'ready', 'failed', 'outdated', 'indexed', 'removed')),
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 11. skills (BC-05)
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
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 12. ai_conversations (BC-05)
CREATE TABLE IF NOT EXISTS ai_conversations (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    context_bundle_json TEXT NOT NULL DEFAULT '{}',
    messages_json TEXT NOT NULL DEFAULT '[]',
    staged_operations_json TEXT NOT NULL DEFAULT '[]',
    lifecycle_status TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('active', 'trashed')),
    deleted_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 13. sync_tombstones (BC-07)
CREATE TABLE IF NOT EXISTS sync_tombstones (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    deleted_by_device_id TEXT NOT NULL,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (entity_type, entity_id)
);

-- 14. sync_conflicts (BC-07)
CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    local_payload_json TEXT NOT NULL,
    remote_payload_json TEXT NOT NULL,
    base_payload_json TEXT,
    resolution_status TEXT NOT NULL DEFAULT 'pending' CHECK (resolution_status IN ('pending', 'resolved_local', 'resolved_remote', 'resolved_merged')),
    detected_at TEXT NOT NULL,
    resolved_at TEXT,
    sync_revision TEXT NOT NULL DEFAULT '1',
    sync_base_revision TEXT DEFAULT '0',
    sync_content_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- 3 LOCAL DERIVED TABLES (Guardrail 3 / RN-21)
-- Never synchronized, no sync columns, 100% reconstructible locally
-- ============================================================================

-- 15. derived_weak_points (BC-03)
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

-- 16. derived_rag_chunks (BC-04)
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

-- 17. derived_rag_chunks_fts (BC-04 FTS5 Virtual Table)
CREATE VIRTUAL TABLE IF NOT EXISTS derived_rag_chunks_fts USING fts5(
    chunk_id UNINDEXED,
    material_id UNINDEXED,
    heading_path,
    content_text
);

-- ============================================================================
-- INDEXES FOR QUERY OPTIMIZATION
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_subjects_discipline_id ON subjects(discipline_id);
CREATE INDEX IF NOT EXISTS idx_subtopics_subject_id ON subtopics(subject_id);
CREATE INDEX IF NOT EXISTS idx_question_classifications_node ON question_classifications(node_kind, node_id);
CREATE INDEX IF NOT EXISTS idx_attempts_simulation_id ON attempts(simulation_id);
CREATE INDEX IF NOT EXISTS idx_attempt_responses_attempt_id ON attempt_responses(attempt_id);
CREATE INDEX IF NOT EXISTS idx_answer_revisions_attempt_id ON answer_revisions(attempt_id);
CREATE INDEX IF NOT EXISTS idx_derived_rag_chunks_material_id ON derived_rag_chunks(material_id);
