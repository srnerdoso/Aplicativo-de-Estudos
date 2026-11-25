---
trigger: glob
globs: "app/src/**, app/src-tauri/**"
description: "Regras de Arquitetura Hexagonal, DDD Tático, pureza de domínio, UnitOfWork, SQLite pragmas, IPC Tauri 2 e guardrails de IA para código em app/."
---

# Regras de Arquitetura Hexagonal, DDD e Infraestrutura

Diretrizes obrigatórias ao criar ou modificar código em `app/src/` e `app/src-tauri/`. Para catálogo completo de Bounded Contexts, invariantes e DDL SQLite, use a skill `studyapp-spec-navigator`.

---

## 1. Fronteiras das 4 Camadas

1. **`app/src/domain/` (Domínio Puro):** Zero frameworks, zero I/O.
   * **Proibido importar:** `tauri`, `@tauri-apps/api`, `react`, `react-dom`, `zustand`, `sqlite`, `rusqlite`, `fs`, `path`, `axios`, `fetch`, SDK Gemini ou libs de rede/disco/SO.
   * **Permitido:** TypeScript estrito, utilitários puros, Zod para validação de invariantes, Agregados, Entidades, Value Objects imutáveis (`HLC`, `QuestionContent`, `SelectionCriteria`), Domain Events, Domain Exceptions e Portas (`IQuestionRepository`, `IUnitOfWork`, etc.).
   * **Invariantes:** Toda entidade/agregado deve validar seus invariantes antes de transicionar de estado; nenhuma entidade pode existir em estado inválido na memória.
2. **`app/src/application/` (Aplicação):** Casos de Uso, DTOs, `UnitOfWork` e `InProcessEventBus`.
   * Toda escrita executa sob `UnitOfWork` (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`).
   * Agregados acumulam eventos (`aggregate.addDomainEvent(evt)`); o `ApplicationService` publica no `InProcessEventBus` **exclusivamente após** `UnitOfWork.commit()`. Em `rollback()`, nenhum evento pós-persistência é despachado.
   * Use Cases recebem/retornam DTOs, nunca vazando entidades internas para a UI.
3. **`app/src/infrastructure/` e `app/src-tauri/` (Infraestrutura):** Adaptadores SQLite (`rusqlite`/SQLCipher), Google Drive Sync, OS Keyring e Tauri IPC.
4. **`app/src/presentation/` (Apresentação):** React, Tailwind CSS e Zustand Stores desacopladas do domínio.

---

## 2. Persistência SQLite e Segregação de Dados

### Pragmas Obrigatórios em Toda Conexão SQLite
```sql
PRAGMA journal_mode = WAL;          -- Concorrência leitura/escrita sem bloqueio
PRAGMA synchronous = NORMAL;        -- Integridade em WAL com alta performance
PRAGMA foreign_keys = ON;           -- Integridade referencial ativa
PRAGMA busy_timeout = 5000;         -- Tolerância de 5s para SQLITE_BUSY
PRAGMA trusted_schema = OFF;        -- Defesa contra ataques DDL
```

### Segregação Primárias vs. Derivadas
* **14 Tabelas Primárias Sincronizáveis:** possuem rastreamento causal (`sync_revision`, `sync_base_revision`, `sync_content_hash`, `updated_at`, `lifecycle_status`) e participam de sync/backup.
* **3 Tabelas Derivadas Locais (`RN-21`):** `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`. 100% reconstruíveis a partir de `attempts` e `study_materials`. **Proibido** gerar tombstones, exportar em sync ou bloquear backups.

---

## 3. Imutabilidade de Simulados (`BC-02`)

* **QuestionSnapshot (`RF-29`, `D-05`, `DS-02`, `RN-01`):** Ao criar/iniciar `Attempt`, cada questão é congelada em `attempt_responses`. Edições posteriores na questão em `BC-01` nunca alteram histórico ou notas passadas.
* **AnswerRevision (`RF-27`, `RN-03`, `RN-04`):** Qualquer reclassificação, anulação ou correção pós-finalização gera registro append-only em `answer_revisions` com nota anterior, nova nota, justificativa e timestamp.

---

## 4. IPC Tauri 2, Segurança e IA

* **IPC Tipado:** Comunicação frontend ↔ Rust exclusivamente via comandos Tauri tipados (Zod/Serde), retornando `Result<T, AppError>` estruturado (sem `panic!` em Rust ou rejeições genéricas em TS).
* **Segredos (`RN-07`, `SEC-01`):** Chaves Gemini e tokens OAuth residem exclusivamente no OS Keyring via crate `keyring`. Nunca persistir em SQLite, `localStorage`, `SyncedSettings` ou logs.
* **AntiSpoilerPolicy (`AI-03`):** Em simulados `IN_PROGRESS`, proibido injetar ou retornar gabaritos comentados, alternativas corretas ou resolução de itens ativos.
* **StagedOperation (`AI-05`):** Artefatos gerados por IA (questões, resumos, alterações na árvore) nascem como `draft`/`staged` e exigem confirmação explícita do usuário antes de promoção ao domínio.
