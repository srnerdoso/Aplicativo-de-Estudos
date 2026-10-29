# Project: StudyApp

## Architecture
- **Architecture Paradigm:** Hexagonal Architecture (Ports and Adapters) oriented by Tactical Domain-Driven Design (DDD).
- **Core Native & Desktop Runtime:** Tauri 2 (Rust) — native process lifecycle, local SQLite persistence (`rusqlite`), OS Keyring (`keyring`), ONNX local embedding runtime.
- **Frontend & Presentation:** React 19, TypeScript (Strict Mode), Zustand (vanilla presentation store strictly decoupled from domain), Tailwind CSS v4, Zod.
- **Relational Persistence:** SQLite with 5 mandatory connection pragmas:
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA synchronous = NORMAL;`
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA busy_timeout = 5000;`
  - `PRAGMA trusted_schema = OFF;`
- **Table Segregation (Guardrail 3):**
  - 14 Primary Syncable Tables: `disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`, `simulations`, `attempts`, `attempt_responses`, `answer_revisions`, `study_materials`, `skills`, `ai_conversations`, `sync_tombstones`, `sync_conflicts`. Tracked with `sync_revision`, `sync_base_revision`, `sync_content_hash`, `updated_at`.
  - 3 Derived Local Tables: `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts` (FTS5). 100% reconstructible locally per `RN-21`, never synced.
- **The 5 Innegotiable Guardrails:**
  1. *Guardrail 1 (Domain Purity):* `app/src/domain/` contains zero framework, React, Tauri, SQLite or network imports. Validated via `arch-purity.test.ts`.
  2. *Guardrail 2 (Explicit UnitOfWork):* Transactional write operations execute within `IUnitOfWork` boundaries (`BEGIN IMMEDIATE ... COMMIT/ROLLBACK`). Domain events accumulate in aggregates and dispatch to `InProcessEventBus` strictly after successful commit.
  3. *Guardrail 3 (Primary vs Derived Segregation):* Sync engine rejects derived tables (`Y-10`); derived tables generate no tombstones and can be wiped/rebuilt without data loss.
  4. *Guardrail 4 (Immutability of History):* Active attempt questions freeze as immutable `QuestionSnapshot`. Post-completion corrections record in append-only `answer_revisions`.
  5. *Guardrail 5 (Anti-Spoiler & OS Keystore):* Active attempts enforce `AntiSpoilerPolicy` (answer keys redacted, hints restricted); AI mutations require `StagedOperation` confirmation; API keys and tokens reside only in OS Keystore.

---

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | E2E Test Harness & Opaque-Box Runner | Opaque-box test harness exercising StudyApp via CLI/public interfaces, pass/fail reporting | M-TEST | Survey / Plan Master |
| 2 | Tier 1 Feature Coverage Test Suite | >=5 test cases per inventoried feature checking core functionality in isolation | M-TEST | Survey / Plan Master |
| 3 | Tier 2 Boundary & Corner Cases Test Suite | >=5 boundary tests per feature (limits, empty, overflow, invalid inputs) | M-TEST | Survey / Plan Master |
| 4 | Tier 3 Cross-Feature Combinations Test Suite | Pairwise tests across interrelated bounded contexts | M-TEST | Survey / Plan Master |
| 5 | Tier 4 Real-World Application Scenarios | Complete end-to-end user journeys (study session, exam attempt, sync, backup) | M-TEST | Survey / Plan Master |
| 6 | DDD Base Primitives | AggregateRoot, Entity, ValueObject, DomainEvent, DomainException, Result | M1 | Plan 01 / Shared Kernel |
| 7 | Causal Timestamping & Sync Types | HybridLogicalClock (HLC), SyncMetadata, LifecycleState | M1 | Plan 01 / Shared Kernel |
| 8 | Transactional UnitOfWork Contract | IUnitOfWork port with commit, rollback, and InProcessEventBus post-commit dispatch | M1 | Plan 01 / Shared Kernel |
| 9 | In-Memory Test Harness | InMemoryUnitOfWork with simulated rollback and event accumulation | M1 | Plan 01 / Shared Kernel |
| 10 | Domain Purity Static Guard | Vitest AST test scanning `app/src/domain/` prohibiting banned imports | M1 | Plan 01 / Shared Kernel |
| 11 | Rust SqliteDbManager & WAL Pragmas | SQLite manager enforcing WAL, synchronous=NORMAL, foreign_keys=ON, busy_timeout=5000, trusted_schema=OFF | M1 | Plan 02 / Rust Core |
| 12 | SQLite Schema Migration V001 | Initial DDL for 14 primary syncable tables and 3 local derived tables | M1 | Plan 02 / Rust Core |
| 13 | Rust TransactionToken & IPC Bridge | Scoped transaction token with 5-second auto-rollback, begin/commit/rollback IPC | M1 | Plan 02 / Rust Core |
| 14 | SensitiveContentRedactor & OS Keyring | Redaction of API keys in logs and secure OS Keystore reference abstraction | M1 | Plan 02 / Rust Core |
| 15 | BC-08 Settings Domain Models | LocalDeviceSettings, SyncedSettings, CredentialVaultRef, PinVerifier | M1 | Plan 02 / BC-08 |
| 16 | Knowledge Tree Aggregates | Discipline, Subject, Subtopic entities with hierarchical validation | M2 | Plan 03 / BC-01 |
| 17 | Prerequisite DAG Cycle Detection | KnowledgeHierarchyPolicy enforcing DAG invariants K-01..K-07 | M2 | Plan 03 / BC-01 |
| 18 | Question Aggregate & Content Models | Question entity, polymorphic QuestionContent, QuestionSnapshot immutable value object | M2 | Plan 03 / BC-01 |
| 19 | Thematic Classification & Filtering | Multi-criteria question classification and tag filtering (Q-01..Q-11) | M2 | Plan 03 / BC-01 |
| 20 | Knowledge & Question Application Services | Use cases UC-01..UC-10, repository ports, InMemory and SQLite repository adapters | M2 | Plan 03 / BC-01 |
| 21 | Simulation Aggregate & Selection Criteria | Dynamic question selection, criteria evaluation, recovery simulation configuration (S-01..S-06) | M3 | Plan 04 / BC-02 |
| 22 | Attempt Lifecycle & Question Snapshotting | Attempt aggregate, QuestionSnapshot freezing on start, pause/resume, finishing (A-01..A-12) | M3 | Plan 04 / BC-02 |
| 23 | Response Submission & Time Tracking | Answer recording, per-question time tracking, auto-correction calculation | M3 | Plan 04 / BC-02 |
| 24 | Historical Answer Revisions | Immutable AnswerRevision recording for post-completion manual grade amendments | M3 | Plan 04 / BC-02 |
| 25 | Simulations Application Services | Use cases UC-11..UC-20, repository ports, InMemory and SQLite adapters | M3 | Plan 04 / BC-02 |
| 26 | WeakPoint 5-Factor Scoring Policy | Analytical calculation of weak points using accuracy, error, recency, difficulty, time factors (P-01..P-06) | M3 | Plan 05 / BC-03 |
| 27 | Recovery Progression Tracking | RecoveryTracker aggregate evaluating consecutive correct attempts (P-07..P-10) | M3 | Plan 05 / BC-03 |
| 28 | Reactive Analytics Projection | Post-commit projection updating `derived_weak_points` and full rebuild function | M3 | Plan 05 / BC-03 |
| 29 | Analytics Application Services | Use cases UC-21..UC-28, analytics queries and repository adapters | M3 | Plan 05 / BC-03 |
| 30 | Study Material & Chunking Models | StudyMaterial aggregate, Markdown/PDF text chunking preserving headers and pages (M-01..M-10) | M4 | Plan 06 / BC-04 |
| 31 | Hybrid RAG Search & RRF Fusion | Reciprocal Rank Fusion (k=60) combining FTS5 lexical search and vector cosine similarity | M4 | Plan 06 / BC-04 |
| 32 | Local RAG Application Services | Use cases UC-29..UC-36, IEmbeddingProviderPort, IRagRepositories, InMemory adapters | M4 | Plan 06 / BC-04 |
| 33 | AI Orchestration & Anti-Spoiler Guard | OrchestratorAgent, AntiSpoilerPolicy stripping answers during active attempts (AI-01..AI-12) | M4 | Plan 07 / BC-05 |
| 34 | ToolExecutionGuard & Staged Operations | Whitelist of 5 tools, StagedOperation draft confirmation queue for AI-generated entities | M4 | Plan 07 / BC-05 |
| 35 | AI Orchestration Application Services | Use cases UC-37..UC-46, IAiProviderPort, FakeAiProvider offline mock, conversation history | M4 | Plan 07 / BC-05 |
| 36 | Recycle Bin & Cascade Trashing | TrashEntry aggregate, TrashBatchId cascade soft-delete and atomic restore (L-01..L-05) | M4 | Plan 08 / BC-06 |
| 37 | Question Import & Duplicate Detection | Import session with 3-gram Jaccard duplicate detection threshold >= 0.85 (L-06..L-08) | M4 | Plan 08 / BC-06 |
| 38 | Atomic Backup & Restore with Pre-Restore Snapshot | Verified ZIP backup creation, pre-restore safety snapshot creation, atomic restore (L-09..L-11) | M4 | Plan 08 / BC-06 |
| 39 | Lifecycle Application Services | Use cases UC-47..UC-54, repository ports, InMemory and SQLite adapters | M4 | Plan 08 / BC-06 |
| 40 | Sync Engine & Causal Ordering | HLC ordering, 3-Way Merge, Last-Write-Wins (LWW), Tombstone set-union (Y-01..Y-09) | M4 | Plan 09 / BC-07 |
| 41 | Sync Conflict Resolution & Name Collision | _copy_n collision renaming, manual conflict recording in sync_conflicts table (Y-11..Y-12) | M4 | Plan 09 / BC-07 |
| 42 | Derived Table Sync Isolation Barrier | SyncEngineService asserting entity type syncability, strictly rejecting derived tables (Y-10) | M4 | Plan 09 / BC-07 |
| 43 | Sync Application Services | Use cases UC-55..UC-62, ICloudSyncProviderPort, FakeCloudSyncProvider offline mock | M4 | Plan 09 / BC-07 |
| 44 | 3-Layer Design System & Tokens | ThemeEngine, light, dark, high_contrast AAA CSS variables in tokens.css | M5 | Plan 10 / UI Design System |
| 45 | Triple Semantic Coding Badges | SemanticStatusBadge combining icon, text, and color for accessibility | M5 | Plan 10 / UI Design System |
| 46 | App Shell & Active Attempt Banner | Responsive shell (Sidebar Desktop, Bottom Nav Android) with persistent attempt banner (RF-127) | M5 | Plan 10 / UI Design System |
| 47 | Accessible Keyboard Runner | SimulationKeyboardController supporting full keyboard navigation (1..5, A..E, arrows, P, M) | M5 | Plan 11 / UI Core Flows |
| 48 | 5-Factor Accessible Analytics Table | AccessibleAnalyticsPresenter rendering 5-factor breakdown in accessible HTML table with screen reader support | M5 | Plan 11 / UI Core Flows |
| 49 | Decoupled Core Study Zustand Store | createCoreStudyStore wrapping BC-01, BC-02, BC-03 without domain coupling | M5 | Plan 11 / UI Core Flows |
| 50 | Decoupled Supporting Flows Zustand Store | createSupportingFlowsStore wrapping BC-04, BC-05, BC-06, BC-07 | M5 | Plan 12 / UI Supporting Flows |
| 51 | CompositionRoot & End-to-End Wiring | Central instantiation and DI wiring of all 8 bounded contexts, ports, and UnitOfWork | M5 | Plan 12 / Composition Root |
| 52 | E2E Test Suite 100% Pass Verification | Execution of all Tier 1-4 tests against CompositionRoot and SQLite backend | M6 | Final Milestone Phase 1 |
| 53 | Adversarial Coverage Hardening | Tier 5 white-box challenger analysis, edge-case generation, gap elimination | M6 | Final Milestone Phase 2 |

---

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M-TEST | E2E Testing Track | Test harness, runner, Tier 1-4 test suites (Features 1-5) derived from user requirements | none (runs in parallel) | DONE |
| M1 | Wave 0: Shared Kernel & Rust SQLite Core | Plans 01 & 02: TS DDD base, UnitOfWork, HLC, Rust SQLite manager, 17 tables migration, BC-08 (Features 6-15) | none | DONE |
| M2 | Wave 1: Knowledge & Questions | Plan 03: BC-01 Knowledge DAG, Questions, Snapshots, SQLite repos (Features 16-20) | M1 | PLANNED |
| M3 | Wave 2: Core Study Engine | Plans 04 & 05: BC-02 Simulations/Attempts, BC-03 Analytics/WeakPoints, Reactive Projections (Features 21-29) | M1, M2 | PLANNED |
| M4 | Wave 3: Supporting Services & Sync | Plans 06, 07, 08, 09: BC-04 RAG, BC-05 AI Orchestration, BC-06 Lifecycle, BC-07 Multi-device Sync (Features 30-43) | M1, M2, M3 | PLANNED |
| M5 | Wave 4: UI/UX & Composition Root | Plans 10, 11, 12: Design System, App Shell, Keyboard Runner, Analytics Table, Zustand Stores, CompositionRoot (Features 44-51) | M1, M2, M3, M4 | PLANNED |
| M6 | Final Milestone: 100% E2E Pass & Hardening | Phase 1: 100% Tier 1-4 E2E Test Pass; Phase 2: Tier 5 Adversarial Coverage Hardening (Features 52-53) | M-TEST, M5 | PLANNED |

---

## Interface Contracts

### 1. Shared Kernel ↔ Application Services (`IUnitOfWork`)
```typescript
export interface IUnitOfWork {
  execute<T>(operation: (uow: IUnitOfWorkContext) => Promise<T>): Promise<T>;
}

export interface IUnitOfWorkContext {
  registerRepository<T>(token: symbol, repo: T): void;
  getRepository<T>(token: symbol): T;
  addDomainEvents(events: IDomainEvent[]): void;
}
```

### 2. Frontend IPC Bridge ↔ Rust SQLite Manager (`ISqliteIpcBridge`)
```typescript
export interface ISqliteIpcBridge {
  execute(sql: string, params: unknown[]): Promise<number>;
  query<T>(sql: string, params: unknown[]): Promise<T[]>;
  beginTransaction(): Promise<string>; // returns TransactionToken
  commitTransaction(token: string): Promise<void>;
  rollbackTransaction(token: string): Promise<void>;
}
```

### 3. BC-01 ↔ BC-02 (`QuestionSnapshot`)
```typescript
export interface QuestionSnapshot {
  readonly questionId: string;
  readonly statement: string;
  readonly options: ReadonlyArray<{ id: string; text: string }>;
  readonly correctOptionId: string;
  readonly explanation?: string;
  readonly difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  readonly version: number;
}
```

### 4. BC-02 ↔ BC-03 (Domain Events)
- `AttemptFinishedEvent`: Emitted after attempt finalization with score, per-question responses, time spent, and question snapshots.
- `AttemptScoreAmendedEvent`: Emitted when an answer revision modifies an attempt score post-completion.

### 5. BC-05 AI ↔ External AI Provider (`IAiProviderPort`)
```typescript
export interface IAiProviderPort {
  generateExplanation(prompt: string, context: ContextBundle): Promise<string>;
  generateQuestionDraft(topic: string, difficulty: string): Promise<StagedOperation>;
}
```
*Guaranteed Offline Testing:* `FakeAiProvider` provides deterministic canned responses without network requests.

### 6. BC-07 Sync ↔ External Cloud Storage (`ICloudSyncProviderPort`)
```typescript
export interface ICloudSyncProviderPort {
  uploadSyncPackage(payload: Uint8Array, baseRevision: number): Promise<{ revision: number; etag: string }>;
  downloadSyncPackage(sinceRevision: number): Promise<{ packages: Uint8Array[]; latestRevision: number }>;
}
```
*Guaranteed Offline Testing:* `FakeCloudSyncProvider` provides in-memory cloud storage with simulated network partitions and concurrency conflicts.

---

## Code Layout & Ownership Boundaries

### Write Ownership per Milestone

| Milestone | Directory / File Ownership Boundaries |
|-----------|---------------------------------------|
| **M-TEST** | `tests/e2e/`, `tests/harness/`, `tests/fixtures/`, `TEST_INFRA.md`, `TEST_READY.md` |
| **M1 (Wave 0)** | `app/src/domain/shared/`, `app/src/infrastructure/db/`, `app/src/domain/settings/`, `app/src-tauri/migrations/`, `app/src-tauri/src/db/`, `app/src-tauri/src/security/`, `app/src-tauri/Cargo.toml` |
| **M2 (Wave 1)** | `app/src/domain/knowledge/`, `app/src/domain/question/`, `app/src/application/knowledge/`, `app/src/infrastructure/repositories/knowledge/` |
| **M3 (Wave 2)** | `app/src/domain/simulation/`, `app/src/domain/analytics/`, `app/src/application/simulation/`, `app/src/application/analytics/`, `app/src/infrastructure/repositories/simulation/`, `app/src/infrastructure/repositories/analytics/` |
| **M4 (Wave 3)** | `app/src/domain/rag/`, `app/src/domain/ai/`, `app/src/domain/lifecycle/`, `app/src/domain/sync/`, `app/src/application/rag/`, `app/src/application/ai/`, `app/src/application/lifecycle/`, `app/src/application/sync/`, `app/src/infrastructure/repositories/rag/`, `app/src/infrastructure/repositories/ai/`, `app/src/infrastructure/repositories/lifecycle/`, `app/src/infrastructure/repositories/sync/`, `app/src/infrastructure/mocks/` |
| **M5 (Wave 4)** | `app/src/presentation/theme/`, `app/src/presentation/components/`, `app/src/presentation/controllers/`, `app/src/presentation/stores/`, `app/src/composition/CompositionRoot.ts`, `app/src/App.tsx` |
| **M6 (Final)** | Cross-cutting bugfixes and test hardening under `tests/adversarial/` and targeted domain/application fixes |

Strict Rule: Concurrent workers MUST NOT modify files outside their designated milestone directory boundaries.
