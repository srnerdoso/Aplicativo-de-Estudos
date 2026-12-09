# Arquitetura de Persistência SQLite e Estratégia de Transações

## 1. Objetivo e escopo

Este documento resolve o item "estratégia de transações SQLite" da seção 27 do [[SRS]] e define o modelo relacional SQLite que sustenta os agregados de `BC-01` a `BC-08` sem vazar detalhes de banco para a camada de domínio ([[SRS]] §25, itens 1 e 2; [[SRS#RNF-05 — Integridade|RNF-05]]; [[SRS#RNF-07 — Performance|RNF-07]]; [[SRS#RNF-08 — Escalabilidade local|RNF-08]]).

## 2. Configuração do Motor SQLite e Estratégia de Transações (`UnitOfWork`)

### 2.1 Pragmas Obrigatórios de Inicialização

```sql
PRAGMA journal_mode = WAL;          -- Concorrência de leituras durante escritas e indexação RAG em 2º plano
PRAGMA synchronous = NORMAL;        -- Durabilidade segura com alta performance em WAL
PRAGMA foreign_keys = ON;           -- Integridade referencial estrita
PRAGMA busy_timeout = 5000;         -- Evita SQLITE_BUSY em operações concorrentes de background
```

### 2.2 Fronteira Transacional (`UnitOfWork`)

- **Um comando de caso de uso = uma transação atômica (`BEGIN IMMEDIATE ... COMMIT`):**
  - Quando uma operação modifica múltiplos agregados por decisão de domínio (ex.: `K-05` mover uma `Discipline` e seus `Subject`s/`Subtopic`s para a lixeira com o mesmo `TrashBatchId`, ou `UC-18` alterar uma resposta pós-finalização, gravar `AnswerRevision`, recalcular `AttemptResult` e atualizar o descritor de sincronização `SyncItemDescriptor`), o `ApplicationService` executa todas as escritas dentro do mesmo `UnitOfWork`.
  - Se qualquer invariante ou constraint falhar, executa-se `ROLLBACK` integral ([[SRS#RNF-05 — Integridade|RNF-05]]).
- **Jobs de segundo plano (Indexação RAG `BC-04` e Sincronização `BC-07`):**
  - Gravam em lotes curtos (*micro-batches* de 50–100 chunks por transação) usando `BEGIN IMMEDIATE`, evitando reter o lock de escrita por mais de `50ms` para nunca travar a UI durante um simulado.

## 3. Diagrama Entidade-Relacionamento (Tabelas Principais)

```mermaid
erDiagram
    disciplines ||--o{ subjects : "discipline_id"
    subjects ||--o{ subtopics : "subject_id"
    questions ||--o{ question_classifications : "question_id"
    simulations ||--o{ simulation_questions : "simulation_id"
    simulations ||--o{ attempts : "simulation_id"
    attempts ||--o{ attempt_responses : "attempt_id"
    attempt_responses ||--o{ answer_revisions : "attempt_id + question_id"
    study_materials ||--o{ material_associations : "material_id"
    study_materials ||--o{ rag_chunks : "material_id + version_number"
```

## 4. Schema DDL Relacional (Tabelas Sincronizáveis vs Derivadas)

### 4.1 Tabelas de Domínio Sincronizáveis (14 tabelas primárias)

```sql
-- BC-01: Hierarquia de Conhecimento
CREATE TABLE disciplines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE subjects (
    id TEXT PRIMARY KEY,
    discipline_id TEXT NOT NULL REFERENCES disciplines(id),
    name TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE subtopics (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL REFERENCES subjects(id),
    name TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- BC-01: Questões
CREATE TABLE questions (
    id TEXT PRIMARY KEY,
    question_type TEXT NOT NULL CHECK (question_type IN ('single_choice', 'multiple_choice', 'true_false', 'open_ended')),
    prompt TEXT NOT NULL,
    content_json TEXT NOT NULL,          -- Opções e gabarito validados pelo VO QuestionContent
    approval_status TEXT NOT NULL CHECK (approval_status IN ('draft', 'approved')),
    origin_source TEXT NOT NULL CHECK (origin_source IN ('manual', 'ai', 'import')),
    created_at TEXT NOT NULL,
    difficulty_level TEXT CHECK (difficulty_level IN ('easy', 'medium', 'hard')),
    difficulty_source TEXT CHECK (difficulty_source IN ('user', 'ai')),
    bibliography_reference TEXT,
    bibliography_page TEXT,
    explanation TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    exact_fingerprint TEXT NOT NULL,     -- Para detecção rápida de duplicidade (RF-134 / DL-02)
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE question_classifications (
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    node_kind TEXT NOT NULL CHECK (node_kind IN ('discipline', 'subject', 'subtopic')),
    node_id TEXT NOT NULL,
    PRIMARY KEY (question_id, node_kind, node_id)
);

-- BC-02: Simulados e Tentativas
CREATE TABLE simulations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('manual', 'criteria')),
    question_ids_json TEXT NOT NULL,
    criteria_json TEXT,
    correction_timing TEXT NOT NULL CHECK (correction_timing IN ('after_each_question', 'on_finish')),
    created_at TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE attempts (
    id TEXT PRIMARY KEY,
    simulation_id TEXT NOT NULL REFERENCES simulations(id),
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'paused', 'completed')),
    current_question_index INTEGER NOT NULL DEFAULT 0,
    result_json TEXT,
    started_at TEXT NOT NULL,
    paused_at TEXT,
    completed_at TEXT,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE attempt_responses (
    attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    position_index INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,         -- QuestionSnapshot completo (RF-29 / D-05 / DS-02)
    current_answer_json TEXT,
    evaluation_json TEXT,                -- Inclui aiModel quando avaliada por IA (RN-05)
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    answered_at TEXT,
    PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE answer_revisions (
    id TEXT PRIMARY KEY,
    attempt_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    previous_answer_json TEXT,
    new_answer_json TEXT NOT NULL,
    previous_is_correct INTEGER NOT NULL,
    new_is_correct INTEGER NOT NULL,
    amended_at TEXT NOT NULL,            -- Histórico obrigatório pós-finalização (RF-27 / RN-04)
    FOREIGN KEY (attempt_id, question_id) REFERENCES attempt_responses(attempt_id, question_id) ON DELETE CASCADE
);

-- BC-04 e BC-05: Materiais, Skills e Conversas
CREATE TABLE study_materials (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    version_number INTEGER NOT NULL DEFAULT 1,
    content_sha256 TEXT NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'md', 'txt', 'epub', 'docx', 'webpage')),
    byte_size INTEGER NOT NULL,
    storage_uri TEXT NOT NULL,
    -- associations_json suporta { kind: 'discipline' | 'subject' | 'subtopic' | 'question', id: string } (RF-81)
    associations_json TEXT NOT NULL DEFAULT '[]',
    indexing_status TEXT NOT NULL CHECK (indexing_status IN ('pending', 'indexing', 'indexed', 'failed', 'removed')),
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE skills (
    id TEXT PRIMARY KEY,
    version_number INTEGER NOT NULL DEFAULT 1,
    manifest_json TEXT NOT NULL,
    instructions TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('inactive', 'active', 'blocked')),
    approved_permissions_json TEXT,
    previous_version_snapshot_json TEXT,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE ai_conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    scope_json TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- BC-07: Tombstones de Sincronização
CREATE TABLE sync_tombstones (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    last_revision TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    deleted_by_device_id TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_id)
);

-- BC-08: Configurações Funcionais Sincronizáveis (exclui autoBackupFrequency per RN-22)
CREATE TABLE synced_settings (
    id TEXT PRIMARY KEY,
    active_ai_provider_id TEXT NOT NULL DEFAULT 'gemini',
    global_ai_model_id TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
    default_correction_timing TEXT NOT NULL DEFAULT 'on_finish',
    weak_point_config_json TEXT NOT NULL,
    trash_retention_days INTEGER NOT NULL DEFAULT 30,
    auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
    rag_auto_index_enabled INTEGER NOT NULL DEFAULT 1,
    notifications_enabled INTEGER NOT NULL DEFAULT 1,
    daily_target_minutes INTEGER NOT NULL DEFAULT 60,
    daily_question_goal INTEGER NOT NULL DEFAULT 20,
    sync_revision TEXT NOT NULL,
    sync_base_revision TEXT,
    sync_content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
```

### 4.2 Tabela Operacional Local de Conflitos (Local-Only — Nunca Sincronizada)

```sql
CREATE TABLE sync_conflicts (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    conflict_kind TEXT NOT NULL DEFAULT 'concurrent_edit',
    local_hash TEXT NOT NULL,
    remote_hash TEXT NOT NULL,
    local_payload_json TEXT NOT NULL,
    remote_payload_json TEXT NOT NULL,
    base_payload_json TEXT,
    detected_at TEXT NOT NULL
);
```

### 4.3 Tabelas Derivadas Locais (Reconstruíveis — [[SRS#RN-21 — Dados derivados|RN-21]])

```sql
-- BC-03: Rastreadores de Recuperação Derivados (Reconstruíveis a partir de attempts)
CREATE TABLE derived_recovery_trackers (
    id TEXT PRIMARY KEY,
    node_kind TEXT NOT NULL,
    node_id TEXT NOT NULL,
    consecutive_correct_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
-- BC-03: Projeções de Pontos Fracos (Reconstruíveis a partir de attempts)
CREATE TABLE derived_weak_points (
    id TEXT PRIMARY KEY,
    node_kind TEXT NOT NULL,
    node_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'recovered')),
    intensity TEXT CHECK (intensity IN ('low', 'moderate', 'high', 'critical')),
    current_score REAL NOT NULL,
    factors_json TEXT NOT NULL,
    consecutive_correct_count INTEGER NOT NULL DEFAULT 0,
    weighted_recovery_score REAL NOT NULL DEFAULT 0.0,
    detected_at TEXT NOT NULL,
    recovered_at TEXT
);

-- BC-04: Índice RAG Local vinculado à versão (RN-09, RN-10, RN-21)
CREATE TABLE derived_rag_chunks (
    id TEXT PRIMARY KEY,
    material_id TEXT NOT NULL REFERENCES study_materials(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    chunk_index INTEGER NOT NULL,
    text_content TEXT NOT NULL,
    token_estimate INTEGER NOT NULL,
    page_start INTEGER,
    page_end INTEGER,
    section_heading TEXT,
    embedding_blob BLOB NOT NULL
);

CREATE VIRTUAL TABLE derived_rag_chunks_fts USING fts5(
    chunk_id UNINDEXED,
    material_id UNINDEXED,
    text_content
);
```
