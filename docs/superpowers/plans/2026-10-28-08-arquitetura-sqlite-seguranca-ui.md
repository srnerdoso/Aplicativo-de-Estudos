# Arquitetura do Sistema, Persistência SQLite, Segurança, Observabilidade e UI (BC-08 e Infraestrutura) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Especificar a arquitetura em camadas da aplicação (`React/TS` + `Tauri 2/Rust`), o schema relacional e estratégia de transações do SQLite, o modelo de Segurança/Configurações (`BC-08`), Observabilidade e as diretrizes multiplataforma de Interface e Acessibilidade (`Desktop` + `Android`), cobrindo `RF-117` a `RF-132`, `RF-141` a `RF-148`, `RN-07`, `RN-26` e `RNF-01` a `RNF-17`.

**Architecture:** Três documentos arquiteturais no vault Obsidian `docs/StudyApp/architecture/`: (1) `arquitetura-sistema.md` detalhando as camadas Clean/Hexagonal, a ponte IPC Tauri 2 (TypeScript ↔ Rust), o modelo de `SyncedSettings` vs `LocalDeviceSettings` e o ciclo de atualizações/dependências; (2) `persistencia-sqlite.md` definindo o schema DDL relacional completo do SQLite, índices FTS5/vetoriais, migrations e fronteiras transacionais (`UnitOfWork`); (3) `seguranca-observabilidade-ui.md` especificando criptografia local, cofre de credenciais/tokens OAuth, bloqueio por PIN/biometria, logs com proteção de conteúdo sensível (`RF-144`), arquitetura de UI/Acessibilidade e estratégia de testes automatizados (`RF-141`).

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `erDiagram`, `sequenceDiagram`), SQL (SQLite DDL), TypeScript/Rust para contratos de fronteira, PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-117 — Configurações\|RF-117]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Restrições mandatórias da seção 25 do SRS: SQLite é a persistência local principal, mas o domínio não conhece detalhes do SQLite; credenciais nunca são sincronizadas (`RN-07`, `RF-123`); preferências de dispositivo/responsividade permanecem locais (`RN-26`, `RF-119`); logs só contêm conteúdo sensível mediante consentimento explícito (`RF-144`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Especificar a Arquitetura Geral do Sistema e Configurações (`BC-08`)

**Files:**
- Create: `docs/StudyApp/architecture/arquitetura-sistema.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-117` a `RF-119`, `RF-145` a `RF-148`, `RN-26`, `RNF-01` a `RNF-17`, §18, §25), `context-map.md`.
- Produces:
  - Arquivo `arquitetura-sistema`;
  - Fronteira entre camadas (`domain`, `application`, `infrastructure`, `presentation`) e processos (`WebView React/TS` ↔ `Tauri 2 Core Rust`);
  - Agregados/VOs de `BC-08`: `SyncedSettings` e `LocalDeviceSettings`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Arquitetura do Sistema e Gestão de Configurações (BC-08)

## 1. Objetivo e escopo

Este documento consolida a arquitetura tecnológica e organizacional do StudyApp, refinando a seção 18 e a seção 25 do [[SRS]] e especificando o modelo de configurações funcionais sincronizáveis vs locais do Bounded Context **Configurações, Segurança e Identidade Local (`BC-08`)** ([[SRS#RF-117 — Configurações|RF-117]] a [[SRS#RF-119 — Configurações locais|RF-119]], [[SRS#RN-26 — Configurações locais|RN-26]]).

## 2. Visão em Camadas e Fronteira TypeScript ↔ Rust (Tauri 2)

O aplicativo utiliza **Arquitetura Hexagonal (Ports & Adapters)** combinada com **DDD Tático**, distribuída entre o frontend (`React + TypeScript + Zustand + Zod`) e o core nativo (`Tauri 2 + Rust`):

```mermaid
flowchart TB
    subgraph UI["Camada de Apresentação (React + Zustand)"]
        V["Views / Páginas (Dashboard, Questões, Simulados, Desempenho, Materiais, IA, Configs)"]
        S["Zustand Stores (Estado de UI e Cache de Leitura)"]
    end

    subgraph APP["Camada de Aplicação (TypeScript)"]
        UC["Use Case Handlers / Application Services"]
        UOW["UnitOfWork Port (Controle Transacional)"]
    end

    subgraph DOM["Camada de Domínio Puro (TypeScript - Zero Dependências de Infra)"]
        AGG["Agregados, Value Objects, Políticas e Eventos (BC-01 a BC-08)"]
    end

    subgraph INFRA["Camada de Infraestrutura (TypeScript Adapters + Tauri IPC -> Rust)"]
        REPO["Repositórios SQLite + Projeções Derivadas"]
        AI_ADAPT["GeminiProvider (AIProvider)"]
        SYNC_ADAPT["GoogleDriveSyncProvider (SyncProvider)"]
        RAG_NATIVE["Motor Nativo Rust: Extração PDF, Chunking, Embeddings ONNX e Backup SQLite"]
        SEC_NATIVE["Cofre Nativo Rust: Keystore/Keychain, Criptografia SQLCipher/AES-GCM e Biometria"]
    end

    V --> S
    S --> UC
    UC --> AGG
    UC --> UOW
    REPO ..|> UOW
    REPO --> RAG_NATIVE
    AI_ADAPT --> SEC_NATIVE
    SYNC_ADAPT --> SEC_NATIVE
```

### Regras de Dependência entre Camadas

1. **`src/domain/`**: contém apenas TypeScript puro e schemas de validação de domínio; **proibido** importar `tauri`, `sqlite`, `react`, `zustand`, `fetch` ou SDKs do Google ([[SRS]] §25, item 2).
2. **`src/application/`**: orquestra casos de uso, abre/fecha transações via `UnitOfWork`, despacha eventos de domínio em memória e invoca portas de saída.
3. **`src/infrastructure/`**: implementa as portas definidas pelo domínio/aplicação comunicando-se com o processo Rust via comandos Tauri tipados e de privilégio mínimo ([[SRS]] §20).
4. **`src/presentation/`**: componentes React multiplataforma (Desktop e Android) desacoplados da persistência.

## 3. Modelo de Configurações: `SyncedSettings` vs `LocalDeviceSettings`

Atendendo [[SRS#RF-117 — Configurações|RF-117]] a [[SRS#RF-119 — Configurações locais|RF-119]] e [[SRS#RN-26 — Configurações locais|RN-26]]:

| Classe | Escopo de Sincronização | Campos incluídos | Origem no SRS |
|---|---|---|---|
| **`SyncedSettings`** | **Sincronizada** entre dispositivos via `BC-07` (`RF-93`, `RF-118`) | `activeAiProviderId`, `globalAiModelId` ([[SRS#RF-55 — Modelo global\|RF-55]]), `defaultCorrectionTiming` ([[SRS#RF-24 — Correção configurável\|RF-24]]), `weakPointConfig: WeakPointDetectionConfig` ([[SRS#RF-39 — Pesos configuráveis\|RF-39]], [[SRS#RF-40 — Dados mínimos\|RF-40]]), `trashRetentionDays` ([[SRS#RF-138 — Lixeira\|RF-138]]), `autoSyncEnabled` ([[SRS#RF-96 — Sincronização automática\|RF-96]]). | [[SRS#RF-117 — Configurações\|RF-117]], [[SRS#RF-118 — Configurações sincronizáveis\|RF-118]] |
| **`LocalDeviceSettings`** | **Exclusivamente local** no dispositivo (`RF-119`, `RN-26`) | `themeMode` (`light \| dark \| system`), `highContrastEnabled` ([[SRS#RF-129 — Alto contraste\|RF-129]]), `fontScalePercent` ([[SRS#RF-128 — Tamanho de texto\|RF-128]]), `uiZoomLevel`, `layoutDensity` (`compact \| comfortable \| spacious` — [[SRS#RF-132 — Densidade\|RF-132]]), `responsiveBreakpointsConfig`, `backupConfig: BackupConfig` (`intervalMinutes = 30`, `retentionDays = 2` — [[SRS#RF-110 — Intervalo\|RF-110]], [[SRS#RF-111 — Retenção\|RF-111]], [[SRS#RN-23 — Backup local\|RN-23]]), `securityLockConfig` (PIN/biometria — [[SRS#RF-120 — Proteção local\|RF-120]]), `allowSensitiveContentInLogs` (`false` por padrão — [[SRS#RF-144 — Conteúdo sensível em logs\|RF-144]]). | [[SRS#RF-119 — Configurações locais\|RF-119]], [[SRS#RN-26 — Configurações locais\|RN-26]], [[SRS]] §25 (item 16) |

## 4. Operação Offline-First, Atualizações e Governança de Dependências

- **Offline-first ([[SRS#RF-145 — Operação offline|RF-145]], [[SRS#RNF-02 — Offline-first|RNF-02]]):** todas as operações de `BC-01`, `BC-02` (exceto correção por IA de resposta aberta), `BC-03`, `BC-04` (incluindo busca FTS e RAG com embeddings locais) e `BC-06` operam com latência local sem rede.
- **Atualizações controladas pelo usuário ([[SRS#RF-146 — Atualizações|RF-146]]):** o verificador de atualizações consulta releases assinadas em segundo plano, exibe changelog e aguarda confirmação explícita do usuário antes de baixar/aplicar, criando um snapshot de backup `pre_restore` antes de migrações de versão.
- **Segurança da cadeia de suprimentos ([[SRS#RF-147 — Auditoria de dependências|RF-147]], [[SRS#RF-148 — Lockfiles|RF-148]], [[SRS#RNF-16 — Segurança de dependências|RNF-16]]):** `package-lock.json` / `pnpm-lock.yaml` e `Cargo.lock` são versionados com integridade de hash obrigatória (`--frozen-lockfile`), auditados em CI via GitHub Actions (`npm audit` + `cargo audit`) e monitorados pelo Dependabot ([[SRS#18.1 Stack|SRS §18.1]]).
~~~~

- [x] **Step 2: Verificar seções de `arquitetura-sistema.md`**

Run:
```powershell
Select-String -Path "docs\StudyApp\architecture\arquitetura-sistema.md" -Pattern "^## " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `4`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/architecture/arquitetura-sistema.md
git commit -m "docs: add system layered architecture and settings specification (BC-08)"
```

---

### Task 2: Especificar a Persistência SQLite, Schema Relacional e Estratégia de Transações

**Files:**
- Create: `docs/StudyApp/architecture/persistencia-sqlite.md`

**Interfaces:**
- Consumes: `SRS.md` (`RNF-05`, `RNF-07`, `RNF-08`, §18.1, §25, §27 "estratégia de transações SQLite"), todos os modelos de domínio (`BC-01` a `BC-07`).
- Produces:
  - Arquivo `persistencia-sqlite` com o schema DDL SQLite completo, separação entre tabelas sincronizáveis e tabelas derivadas, índices e protocolo `UnitOfWork`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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

### 4.1 Tabelas de Domínio Sincronizáveis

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
    format TEXT NOT NULL CHECK (format IN ('pdf', 'txt', 'markdown', 'webpage')),
    byte_size INTEGER NOT NULL,
    storage_uri TEXT NOT NULL,
    associations_json TEXT NOT NULL DEFAULT '[]',
    indexing_status TEXT NOT NULL CHECK (indexing_status IN ('pending', 'indexing', 'indexed', 'failed', 'removed')),
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('active', 'trashed')),
    trashed_at TEXT,
    trash_batch_id TEXT,
    sync_revision INTEGER NOT NULL DEFAULT 1,
    sync_base_revision INTEGER NOT NULL DEFAULT 0,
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

-- BC-07: Tombstones e Conflitos de Sincronização
CREATE TABLE sync_tombstones (
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    last_revision INTEGER NOT NULL,
    deleted_at TEXT NOT NULL,
    deleted_by_device_id TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE sync_conflicts (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    conflict_kind TEXT NOT NULL,
    local_hash TEXT NOT NULL,
    remote_hash TEXT NOT NULL,
    local_payload_json TEXT NOT NULL,
    remote_payload_json TEXT NOT NULL,
    base_payload_json TEXT,
    detected_at TEXT NOT NULL
);
```

### 4.2 Tabelas Derivadas Locais (Reconstruíveis — [[SRS#RN-21 — Dados derivados|RN-21]])

```sql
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
~~~~

- [x] **Step 2: Verificar tabelas criadas no schema DDL**

Run:
```powershell
Select-String -Path "docs\StudyApp\architecture\persistencia-sqlite.md" -Pattern "^CREATE (VIRTUAL )?TABLE " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `15`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/architecture/persistencia-sqlite.md
git commit -m "docs: add SQLite relational schema and transaction strategy specification"
```

---

### Task 3: Especificar Segurança, Observabilidade, Interface Multiplataforma e Estratégia de Testes

**Files:**
- Create: `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-120` a `RF-132`, `RF-141` a `RF-144`, `RN-07`, `RNF-03`, `RNF-04`, `RNF-12` a `RNF-15`, §20, §24, §27 "criptografia de dados sensíveis", "armazenamento seguro de tokens OAuth").
- Produces:
  - Arquivo `seguranca-observabilidade-ui` e validação cruzada de todos os wikilinks do plano.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Arquitetura de Segurança, Observabilidade, Interface e Testes

## 1. Objetivo e escopo

Este documento especifica os mecanismos técnicos para:
- Segurança local, proteção por PIN/biometria, criptografia de dados sensíveis e armazenamento seguro de credenciais e tokens OAuth ([[SRS#RF-120 — Proteção local|RF-120]] a [[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-07 — Credenciais|RN-07]], [[SRS#RNF-03 — Privacidade|RNF-03]], [[SRS#RNF-04 — Segurança de credenciais|RNF-04]] e seção 27 do [[SRS]]);
- Observabilidade e logs locais com privacidade por padrão ([[SRS#RF-143 — Logs locais|RF-143]], [[SRS#RF-144 — Conteúdo sensível em logs|RF-144]], [[SRS#RNF-15 — Observabilidade|RNF-15]]);
- Interface e acessibilidade multiplataforma Android e Desktop ([[SRS#RF-125 — Navegação principal|RF-125]] a [[SRS#RF-132 — Densidade|RF-132]], [[SRS#RNF-13 — Portabilidade|RNF-13]], [[SRS#RNF-14 — Usabilidade|RNF-14]]);
- Estratégia de testes automatizados ([[SRS#RF-141 — Testes de regras de negócio|RF-141]], [[SRS#RNF-12 — Testabilidade|RNF-12]] e seção 24 do [[SRS]]).

## 2. Segurança Local, Criptografia e Cofre de Credenciais

### 2.1 Armazenamento Seguro de Credenciais de IA e Tokens OAuth (`SecureStoragePort`)

Atendendo [[SRS#RF-57 — Credenciais locais|RF-57]], [[SRS#RF-123 — Credenciais não sincronizadas|RF-123]], [[SRS#RN-07 — Credenciais|RN-07]] e a seção 27 do [[SRS]] ("armazenamento seguro de tokens OAuth"):
- As chaves de API de provedores de IA (ex.: Gemini) e os tokens OAuth (`access_token`, `refresh_token`) da conta Google são armazenados exclusivamente nos cofres nativos do sistema operacional via plugin/comando Rust do Tauri 2:
  - **Windows:** Windows Credential Manager (`DPAPI` / `CredWrite`);
  - **Linux:** Secret Service API (`libsecret` / GNOME Keyring / KWallet);
  - **macOS:** Keychain Services;
  - **Android:** Android Keystore System + `EncryptedSharedPreferences`.
- O frontend React/TypeScript **nunca** lê o valor em texto claro do `refresh_token` ou da chave de API após o cadastro: as chamadas HTTP para Gemini e Google Drive podem ser assinadas diretamente pelo adaptador seguro ou recebem apenas estado booleano `hasConfiguredCredential: boolean`.

### 2.2 Criptografia de Dados Sensíveis Locais (`RF-122`)

Atendendo [[SRS#RF-122 — Criptografia|RF-122]] e a seção 27 do [[SRS]] ("criptografia de dados sensíveis"):
- O banco SQLite local utiliza criptografia transparente em repouso via **SQLCipher (AES-256-CBC com HMAC-SHA512)** (ou cifragem de campos sensíveis via `AES-256-GCM` com chave mestra `DEK` gerada por CSPRNG local e envelopada pela chave do Keystore/Keychain do SO).
- Quando o usuário ativa a proteção por PIN/senha ([[SRS#RF-120 — Proteção local|RF-120]]), o segredo do PIN deriva uma chave via **Argon2id** que protege o desbloqueio da sessão local, podendo ser desbloqueado por biometria nativa do sistema operacional quando disponível ([[SRS#RF-121 — Biometria|RF-121]] — Windows Hello / Android BiometricPrompt).

## 3. Observabilidade e Privacidade em Logs (`RF-143` e `RF-144`)

- O serviço `DiagnosticLogger` grava logs estruturados locais em arquivo rotativo (`logs/app-diagnostic.jsonl`).
- **Filtro obrigatório de redação (`SensitiveContentRedactor` — [[SRS#RF-144 — Conteúdo sensível em logs|RF-144]]):**
  - Enquanto `LocalDeviceSettings.allowSensitiveContentInLogs == false` (padrão obrigatório): enunciados de questões, respostas de tentativas, mensagens de conversas de IA e textos extraídos de materiais/PDFs são substituídos por `[REDACTED_CONTENT]` nos logs, registrando apenas IDs, durações, códigos de erro e contagens de tokens.
  - Credenciais, chaves de API e tokens OAuth são **sempre** redigidos (`[REDACTED_SECRET]`), independentemente de qualquer configuração do usuário.

## 4. Arquitetura de Interface e Acessibilidade (Desktop + Android)

Atendendo [[SRS#RF-125 — Navegação principal|RF-125]] a [[SRS#RF-132 — Densidade|RF-132]]:

| Requisito | Especificação de Arquitetura de UI |
|---|---|
| **Navegação principal e durante simulado** ([[SRS#RF-125 — Navegação principal\|RF-125]], [[SRS#RF-127 — Navegação durante simulado\|RF-127]]) | Shell de navegação com seções independentes (Dashboard, Conhecimento/Questões, Simulados, Desempenho, Materiais, IA/Skills, Lixeira, Configurações). Uma tentativa `InProgress` mantém uma barra persistente (*Active Attempt Banner*) que permite navegar para qualquer outra seção do app e retornar instantaneamente à questão atual do simulado sem perder o cronômetro. |
| **Adaptação multiplataforma** ([[SRS#RF-126 — Adaptação multiplataforma\|RF-126]]) | *Sidebar Rail* expansível com atalhos de teclado no Desktop; *Bottom Navigation Bar* ergonômica e *Bottom Sheets* no Android, compartilhando 100% dos casos de uso e componentes de domínio. |
| **Tipografia, Contraste e Densidade** ([[SRS#RF-128 — Tamanho de texto\|RF-128]], [[SRS#RF-129 — Alto contraste\|RF-129]], [[SRS#RF-132 — Densidade\|RF-132]]) | Design tokens baseados em variáveis CSS reativas a `LocalDeviceSettings`: escala tipográfica em `rem` (`85%` a `150%`), tema de alto contraste com razão WCAG AAA ($\ge 7:1$) e espaçamento dinâmico para as 3 densidades (`compact`, `comfortable`, `spacious`). |
| **Teclado e Leitores de Tela** ([[SRS#RF-130 — Navegação por teclado\|RF-130]], [[SRS#RF-131 — Leitores de tela\|RF-131]]) | Semântica ARIA completa (`role`, `aria-live` para progresso de indexação RAG e feedback de correção), gerenciamento de foco previsível e atalhos de teclado na execução de simulados (`1..5` para alternativas, `Setas` para questão anterior/próxima, `P` para pausar). |

## 5. Matriz de Estratégia de Testes Automatizados ([[SRS#RF-141 — Testes de regras de negócio|RF-141]] e Seção 24)

| Camada | Ferramenta | Escopo obrigatório de cobertura | Dependências externas |
|---|---|---|---|
| **Unidade (Domínio e Aplicação)** | `Vitest` + `cargo test` | Todas as invariantes documentadas nos modelos táticos (`K-01..K-07`, `Q-01..Q-11`, `S-01..S-06`, `A-01..A-12`, `P-01..P-10`, `M-01..M-10`, `AI-01..AI-12`, `L-01..L-11`, `Y-01..Y-12`), cálculo de ponto fraco, recuperação ponderada, seleção de questões, mesclagem e `_copy_n`. | **Zero** (100% em memória, sem SQLite, Gemini, Google Drive ou UI — [[SRS]] §24). |
| **Integração** | `Vitest` + SQLite in-memory/temp | Repositórios SQLite, `UnitOfWork` (atomicidade e rollback), busca FTS5 e vetorial RAG, backup `VACUUM INTO` + restauração com `pre_restore`, dublês de contrato para `AIProvider` e `SyncProvider`. | SQLite local real; provedores externos simulados por *Contract Fakes*. |
| **Interface e E2E** | `React Testing Library` + `Playwright` | Fluxos críticos de criação de questão, execução/pausa/alteração pós-finalização de simulado, acessibilidade por teclado/ARIA e resolução visual de conflitos. | Navegador headless com backend local isolado. |
~~~~

- [x] **Step 2: Validar todos os wikilinks nos 3 documentos de arquitetura**

Run:
```powershell
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'arquitetura-sistema' = 'docs\StudyApp\architecture\arquitetura-sistema.md'
  'persistencia-sqlite' = 'docs\StudyApp\architecture\persistencia-sqlite.md'
  'seguranca-observabilidade-ui' = 'docs\StudyApp\architecture\seguranca-observabilidade-ui.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\architecture\arquitetura-sistema.md', 'docs\StudyApp\architecture\persistencia-sqlite.md', 'docs\StudyApp\architecture\seguranca-observabilidade-ui.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: `links quebrados: 0`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/architecture/seguranca-observabilidade-ui.md
git commit -m "docs: add security, observability, multi-platform UI, and testing architecture"
```

