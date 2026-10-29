# StudyApp E2E Test Infrastructure Specification (TEST_INFRA.md)

**Version:** 1.0.0  
**Milestone:** M-TEST (Dual Track E2E Testing)  
**Author:** E2E Test Writer (`test_writer_e2e_1`)  
**Scope:** Whole-system opaque-box verification across Bounded Contexts BC-01 to BC-08, 5 Innegotiable Guardrails, and 4-Tier Test Matrix.

---

## 1. Executive Summary & Philosophy

The StudyApp E2E Testing Infrastructure provides comprehensive, deterministic, requirement-driven, opaque-box testing for the StudyApp Local-First/Offline-First desktop architecture.

### Core Principles
1. **Opaque-Box Requirement Verification:** Tests interact strictly through public interface contracts, Application Services, domain events, and boundary ports — never via private state or undocumented internals.
2. **100% Offline & Deterministic Execution:** Zero dependencies on external networks. External cloud dependencies (Google Gemini API and Google Drive OAuth/appDataFolder) are replaced by high-fidelity deterministic mocks (`FakeAiProvider` and `FakeCloudSyncProvider`).
3. **Rigid Adherence to the 5 Guardrails:**
   - *Guardrail 1 (Domain Purity):* Zero infrastructure, UI, or Tauri imports in domain models.
   - *Guardrail 2 (Explicit UnitOfWork):* Atomic transactions with post-commit domain event dispatch.
   - *Guardrail 3 (Primary vs. Derived Data Segregation):* Sync engine rejects derived tables (`Y-10`); derived data can be 100% reconstructed locally (`RN-21`).
   - *Guardrail 4 (Immutability of History):* Questions in active/completed attempts are frozen into immutable `QuestionSnapshot`s; manual amendments append to `answer_revisions`.
   - *Guardrail 5 (Anti-Spoiler & Secure Credentials):* `AntiSpoilerPolicy` redacts answer keys and explanations during active attempts; AI mutations require explicit human `StagedOperation` confirmation; credentials reside only in OS Keystore.
4. **Progressive and Independent Testability:** Test suites are organized in 4 distinct tiers, self-contained, and isolated.

---

## 2. Directory Layout & Organization

The E2E test suite resides exclusively in `tests/`, keeping production code in `app/` clean:

```
tests/
├── harness/                           # Test execution framework, runner & offline mocks
│   ├── types.ts                       # Type definitions for harness, tests, and suites
│   ├── assertions.ts                  # Domain-specific and invariant assertions
│   ├── FakeAiProvider.ts              # Deterministic offline mock for Google Gemini API
│   ├── FakeCloudSyncProvider.ts       # In-memory offline mock for Google Drive Sync
│   ├── ContractEngine.ts              # Behavioral reference engine for Bounded Contexts
│   ├── TestHarness.ts                 # Lifecycle manager, transaction isolation, state reset
│   ├── runner.ts                      # Multi-tier test runner with ANSI reporting
│   └── run-all.ts                     # CLI entrypoint executable via node/vitest
├── fixtures/                          # Standardized test data for all contexts
│   ├── knowledge-fixtures.ts          # Disciplines, Subjects, Subtopics, DAG structures
│   ├── question-fixtures.ts           # Polymorphic questions (Single, Multi, T/F, Open)
│   ├── simulation-fixtures.ts         # Manual, criteria, and recovery simulation templates
│   ├── rag-fixtures.ts                # Study materials, markdown documents, chunks
│   └── sync-fixtures.ts               # HLC timestamps, descriptors, tombstones, conflicts
└── e2e/                               # The 4 Tiers of E2E Test Suites
    ├── tier1-features/                # >=5 tests per feature in isolation
    │   ├── bc01-knowledge-questions.test.ts
    │   ├── bc02-simulations-attempts.test.ts
    │   ├── bc03-analytics-weakpoints.test.ts
    │   ├── bc04-materials-rag.test.ts
    │   ├── bc05-ai-orchestration.test.ts
    │   ├── bc06-lifecycle-backup.test.ts
    │   ├── bc07-sync-engine.test.ts
    │   ├── bc08-security-settings.test.ts
    │   └── guardrails-architecture.test.ts
    ├── tier2-boundaries/              # >=5 boundary/corner cases per feature
    │   ├── knowledge-dag-boundaries.test.ts
    │   ├── analytics-scoring-boundaries.test.ts
    │   ├── import-dedup-boundaries.test.ts
    │   ├── hlc-sync-boundaries.test.ts
    │   ├── backup-restore-boundaries.test.ts
    │   └── security-redaction-boundaries.test.ts
    ├── tier3-combinations/            # Pairwise cross-bounded context interactions
    │   ├── cross-bc-snapshot-immutability.test.ts
    │   ├── cross-bc-simulation-to-weakpoints.test.ts
    │   ├── cross-bc-anti-spoiler-lifecycle.test.ts
    │   ├── cross-bc-cascade-trashing-restore.test.ts
    │   ├── cross-bc-ai-staging-to-question.test.ts
    │   └── cross-bc-sync-derived-table-isolation.test.ts
    └── tier4-scenarios/               # Comprehensive end-to-end user journeys
        ├── scenario-01-full-study-exam-lifecycle.test.ts
        ├── scenario-02-ai-tutor-anti-spoiler-workflow.test.ts
        ├── scenario-03-study-material-rag-pipeline.test.ts
        ├── scenario-04-multi-device-sync-conflict-resolution.test.ts
        └── scenario-05-disaster-recovery-and-derived-rebuild.test.ts
```

---

## 3. The 4-Tier Test Architecture

| Tier | Category | Minimum Requirement | Description |
|---|---|---|---|
| **Tier 1** | Feature Coverage | $\ge 5$ test cases per feature | Tests every functional capability of BC-01 to BC-08 and the 5 Guardrails in strict isolation. |
| **Tier 2** | Boundary & Corner Cases | $\ge 5$ test cases per feature | Explores edge values, DAG depth limits, cyclical references, sample sizes ($N < 3$), 3-gram thresholds ($\ge 0.85$), HLC rollover, and malformed inputs. |
| **Tier 3** | Cross-Feature Combinations | Pairwise BC interactions | Verifies contract boundaries across contexts (e.g. BC-01 $\leftrightarrow$ BC-02, BC-02 $\leftrightarrow$ BC-03, BC-02 $\leftrightarrow$ BC-05, BC-06 $\leftrightarrow$ BC-01, BC-07 $\leftrightarrow$ BC-03). |
| **Tier 4** | Real-World Application Scenarios | $\ge 5$ comprehensive journeys | Validates end-to-end user workflows spanning creation, exam simulation, RAG search, AI tutoring, multi-device synchronization, and backup recovery. |

---

## 4. External Mock Contracts & Offline Determinism

### 4.1 Google Gemini API Mock (`FakeAiProvider`)
- Implements `IAiProviderPort` without outbound network access.
- Inspects `AntiSpoilerPolicy` input: if an attempt is `in_progress`, verifies that the system instruction enforces `MODO SIMULADO ATIVO (AI-03)` and explanations are strictly omitted.
- Generates reproducible pedagogical responses and structured `StagedOperation` payloads for AI question drafts.
- Allows programmatic simulation of provider rate limits (HTTP 429) and network failures.

### 4.2 Google Drive Cloud Sync Mock (`FakeCloudSyncProvider`)
- Implements `ICloudSyncProviderPort` using an in-memory package registry.
- Tracks revisions sequentially with simulated hybrid logical clock verification.
- Supports deterministic simulation of:
  - Fast-forward remote package application.
  - Three-way merge conflicts (`conflict_detected`).
  - Network disconnection / offline queue accumulation.
  - Concurrent upload rejection when `baseRevision` does not match latest revision.

---

## 5. Execution & Verification Commands

The E2E test suite is self-contained and executable via Node.js native TypeScript stripping (Node 22+) without needing external packages:

```bash
# Execute entire E2E test suite (all Tiers 1-4)
node --experimental-strip-types tests/harness/run-all.ts

# Execute specific Tier
node --experimental-strip-types tests/harness/run-all.ts --tier=1
node --experimental-strip-types tests/harness/run-all.ts --tier=2
node --experimental-strip-types tests/harness/run-all.ts --tier=3
node --experimental-strip-types tests/harness/run-all.ts --tier=4

# Execute via Vitest (when node_modules available)
pnpm vitest run tests/e2e/
```

### Exit Codes & Criteria
- **Exit Code 0:** All tests passed with 100% assertions satisfied.
- **Non-Zero Exit Code:** Any assertion failure, unhandled promise rejection, or invariant violation.

---

## 6. Guardrail Compliance Matrix

| Guardrail | Tested In | Verification Mechanism |
|---|---|---|
| **Guardrail 1: Domain Purity** | `guardrails-architecture.test.ts` | Static AST / module scan asserting zero forbidden imports (`@tauri-apps/*`, `react`, `zustand`, `zod`, `sqlite`) in `app/src/domain/`. |
| **Guardrail 2: Explicit UnitOfWork** | `guardrails-architecture.test.ts` | Asserts transaction atomicity, rollback state restoration, and post-commit event dispatch. |
| **Guardrail 3: Primary vs. Derived Segregation** | `cross-bc-sync-derived-table-isolation.test.ts` | Verifies `SyncEngineService` throws `InvariantViolationException('Y-10')` when attempting to sync derived tables; asserts full rebuild via `RN-21`. |
| **Guardrail 4: Immutability of History** | `cross-bc-snapshot-immutability.test.ts` | Verifies `QuestionSnapshot` remains unchanged even after updating the source question; verifies `answer_revisions` audit trail. |
| **Guardrail 5: Anti-Spoiler & Security** | `cross-bc-anti-spoiler-lifecycle.test.ts` | Asserts `AntiSpoilerPolicy` strips answer keys during active attempts; AI mutations are held in `StagedOperation` draft queue; credentials masked in logs. |
