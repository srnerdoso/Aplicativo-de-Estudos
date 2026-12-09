# Issue #68 — Align BC-07 Synchronization Contract (Specs, SQLite DDL, Domain & Local Folder Adapter) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate every specification, SQLite schema, domain, and runtime drift in `BC-07` synchronization by unifying versioning on HLC strings, aligning `SyncedSettings` and excluding `sync_conflicts` from sync, enforcing `Tombstone.lastRevision` + `EditVsDelete` + multi-entity conflict detection + synced `Skill` local permission re-approval + physical `study_materials` blob lifecycle, and shipping a real atomic Rust/Tauri `local_folder` sync provider (`sync-manifest.json` + `blobs/<contentHash>` + optimistic `ETag` `Y-10`).

**Architecture:** First converge the normative specifications in `docs/StudyApp/` and `.agents/skills/studyapp-spec-navigator/references/matrices.md` (validated by `verify-docs.ps1`). Second, add an idempotent `V004__sync_contract_alignment.sql` migration executed automatically by `SqliteDbManager::initialize_connection` and align `SyncedSettings` across domain and SQLite. Third, fix `SyncEngineService` (`SYNCABLE_ENTITY_TYPES`, `Tombstone.lastRevision`, `EditVsDelete`, multi-entity conflict detection `Y-04`/`RN-16`, `ConflictMergePolicy` `DY-04`, `Skill` permission sanitization `AI-04`) and wire canonical plural entity mapping + material file cleanup in `LifecycleUseCases` and `SyncApplicationService`. Finally, implement atomic `sync-manifest.json`, `blobs/<contentHash>`, material binary sync, and orphan blob GC in Rust (`app/src-tauri/src/sync/mod.rs`), wrap it in `TauriLocalFolderSyncProvider`, and replace `FakeCloudSyncProvider` in `CompositionRoot.ts` for Tauri runtime.

**Tech Stack:** Rust (`serde`, `serde_json`, `sha2`, `uuid`, `rusqlite`, Tauri 2), SQLite (WAL + FTS5), TypeScript Strict, Zustand 5, Vitest 5, PowerShell (`verify-docs.ps1`), `cargo test`.

**Spec:**
- GitHub Issue #68 (`https://github.com/srnerdoso/Aplicativo-de-Estudos/issues/68`)
- `docs/StudyApp/requirements/SRS.md` (`RF-65`, `RF-67`, `RF-81`, `RF-93..RF-108`, `RF-117..RF-119`, `RF-142`, `RN-15`, `RN-16`, `RN-21`, `RN-22`, `RN-26..RN-28`)
- `docs/StudyApp/architecture/arquitetura-sincronizacao.md` (`Y-01..Y-12`)
- `docs/StudyApp/decisions/decisoes-sincronizacao.md` (`DY-01..DY-06`)
- `docs/StudyApp/architecture/persistencia-sqlite.md` & `docs/StudyApp/architecture/arquitetura-sistema.md`
- `.agents/skills/studyapp-spec-navigator/references/matrices.md`
- `.agents/rules/documentation-conventions.md` & `.agents/rules/architecture-and-ddd.md`

## Global Constraints

- Domain purity (`AGENTS.md` Guardrail 1): `app/src/domain/**` MUST remain pure TypeScript with zero Tauri, SQLite, React, Zustand, or disk/network I/O imports.
- Atomic transactions & post-commit events (`AGENTS.md` Guardrail 2): every write in `SyncApplicationService` and `LifecycleApplicationService` MUST execute inside `UnitOfWork.execute(...)`; domain events (`SyncFailedNotice`, `SyncedSettingsUpdated`) publish strictly via `InProcessEventBus` after `commit()`.
- Strict sync table segregation (`AGENTS.md` Guardrail 3, `RF-93`, `RN-21`, `Y-01`, `Y-02`):
  - **14 Primary Syncable Tables:** `disciplines`, `subjects`, `subtopics`, `questions`, `question_classifications`, `simulations`, `attempts`, `attempt_responses`, `answer_revisions`, `study_materials`, `skills`, `ai_conversations`, `sync_tombstones`, **`synced_settings`**.
  - **Local-Only Operational (NEVER synced):** `sync_conflicts`, `GoogleAccountBinding`, `deviceId`, `lastSyncCursor`, `LocalDeviceSettings`, OS Keyring secrets (`SEC-01`).
  - **Local Derived Tables (`RN-21`, NEVER synced, no sync columns):** `derived_weak_points`, `derived_recovery_trackers`, `derived_rag_chunks`, `derived_rag_chunks_fts`.
- Single authoritative revision type: **HLC `TEXT` string** (`HybridLogicalClock` format `<14-digit-wallMs>-<4-hex-counter>-<deviceId>`, lexicographically comparable) across all specs, SQLite DDL, `SyncMetadata`, `SyncItemDescriptor`, and `Tombstone.lastRevision`.
- Documentation auditor gate: `docs/StudyApp/` MUST remain exactly 27 `.md` files, preserve all 41 formal decisions, 62 use cases (`UC-01..UC-62`), 91 invariants (`K..Y`), escape `\|` inside Obsidian wikilinks in tables, retain `CREATE TABLE` declarations for all 17 baseline tables (plus `synced_settings` and `derived_recovery_trackers`) in `persistencia-sqlite.md`, and pass `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1` with exit code `0`.
- Backup independence (`RN-22`): `SyncedSettings` MUST NOT include `autoBackupFrequency` or any local backup scheduling field (`LocalDeviceSettings.backupIntervalMinutes` owns local backups).

## Review Focus

1. **Singular-to-plural tombstone mismatch (`LifecycleUseCases` -> `SqliteSyncRepository`):** Permanently deleting `'question'`, `'study_material'`, or `'ai_conversation'` in `LifecycleUseCases.permanentlyDeleteItem` MUST map to canonical plural `'questions'`, `'study_materials'`, `'ai_conversations'` with `lastRevision >= previousRevision` and NEVER throw `Y-10` (pinned in Task 4).
2. **Concurrent edit vs. remote delete (`EditVsDelete`, `Y-06` / `DY-02`) and tombstone resurrection guard:** If a remote tombstone has `lastRevision < local.syncRevision`, `pullAndReconcile` MUST preserve the local item and record a `SyncConflict` (`conflictKind: 'edit_vs_delete'`); if `local.syncRevision <= tombstone.lastRevision`, it MUST delete the local item (and its unreferenced physical file + RAG chunks if `study_materials`) and `buildOutboundPackage` MUST never re-push superseded items (pinned in Tasks 3 and 4).
3. **Shared `contentSha256` physical material file deduplication (`DM-01`):** Deleting a `study_material` via tombstone or trash purge MUST NOT remove the underlying file on disk if another active `study_material` still references the same `content_sha256` (pinned in Tasks 4 and 5).
4. **Synced non-builtin `Skill` permission escalation (`RF-65`, `RF-67`, `AI-04`):** Pulling a remote non-builtin `Skill` with `enabled: 1` / `status: 'active'` MUST strip activation (`enabled: 0`, `status: 'inactive'`, `approved_permissions_json: null`) on the receiving device until explicitly approved locally, while preserving builtin skills (pinned in Tasks 3 and 4).
5. **Concurrent manifest upload (`Y-10` optimistic ETag) & path traversal in Rust `local_folder` blobs:** `sync_local_folder_push` MUST reject stale `expected_etag` with `MANIFEST_ETAG_CONFLICT` without overwriting `sync-manifest.json`, reject any blob hash containing `..`, `/`, or `\` before touching the filesystem, and never delete referenced blobs during GC (pinned in Tasks 6 and 7).

---

### Task 1: Align Specifications in `docs/StudyApp/` and `matrices.md`

**Files:**
- Modify: `docs/StudyApp/architecture/arquitetura-sincronizacao.md`
- Modify: `docs/StudyApp/decisions/decisoes-sincronizacao.md`
- Modify: `docs/StudyApp/architecture/arquitetura-sistema.md`
- Modify: `docs/StudyApp/architecture/persistencia-sqlite.md`
- Modify: `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`
- Modify: `.agents/skills/studyapp-spec-navigator/references/matrices.md`

**Interfaces:**
- Consumes: `.agents/rules/documentation-conventions.md`, `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
- Produces: Converged normative spec for `BC-07` (HLC `TEXT` revisions, 14 syncable primary tables with `synced_settings`, `sync_conflicts` as Local-Only Operational, `derived_recovery_trackers` as `RN-21` derived, `RF-117` RAG/notifications in `SyncedSettings`, synced `Skill` local re-approval policy, E2EE `AES-256-GCM` packaging schema, material binary sync + tombstone file cleanup + orphan blob GC, aligned `MaterialFormat` and `RF-81` associations).

- [ ] **Step 1: Verify baseline docs auditor passes before edits**

Run: `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
Expected: Exit code `0` (`AUDITORIA CONCLUIDA COM SUCESSO! (0 erros encontrados)`).

- [ ] **Step 2: Update `docs/StudyApp/architecture/arquitetura-sincronizacao.md` and `docs/StudyApp/decisions/decisoes-sincronizacao.md`**

- Unify revision fields in `arquitetura-sincronizacao.md` class diagram and `DY-01`/`DY-02`: replace `Int revision` / `Int baseRevision` / `Int lastRevision` with `HlcTimestamp` (`String` formatted `<14-digit-wallMs>-<4-hex-counter>-<deviceId>`, persisted as `TEXT`).
- Add `LocalFolderSyncProvider` implementing `SyncProvider` alongside `GoogleDriveSyncProvider`.
- Add `ConflictKind` (`concurrent_edit | edit_vs_delete`) to `SyncConflict` and explicitly mark `SyncConflict` as **Local-Only Operational** (excluded from `sync-manifest.json`).
- Add a concise section in `arquitetura-sincronizacao.md` specifying the **E2EE packaging envelope** (`schemaVersion: 1`, `etag`, `encryption: { algorithm: 'AES-256-GCM' | 'none', keyId, nonceBase64 }`, `blobs/<contentHash>` with 96-bit CSPRNG nonce and key held strictly in OS Keyring `SEC-01`).
- In `DY-02`, specify physical material file removal on `Tombstone` (respecting `DM-01` deduplication reference count) and remote orphan `blobs/<contentHash>` garbage collection (GC) keeping only hashes referenced by the active `sync-manifest.json`.
- In `DY-05`, explicitly list:
  - Synced `SyncedSettings` fields (including `RF-117` functional RAG/indexing `ragAutoIndexEnabled` and `notificationsEnabled`, excluding `autoBackupFrequency` per `RN-22`);
  - Synced non-builtin `Skill` local re-approval rule (`status = 'inactive'`, `approved_permissions_json = NULL` on receiving device per `RF-65`, `RF-67`, `AI-04`);
  - Explicit exclusions: `sync_conflicts`, `GoogleAccountBinding`, `deviceId`, `lastSyncCursor`, `LocalDeviceSettings`, credentials (`SEC-01`), and derived tables (`derived_weak_points`, `derived_recovery_trackers`, `derived_rag_chunks`, `derived_rag_chunks_fts`).
- Preserve all 6 `DY-01..DY-06` headers and all 12 `Y-01..Y-12` invariant rows; escape `\|` inside every wikilink inside Markdown tables.

- [ ] **Step 3: Update `arquitetura-sistema.md`, `persistencia-sqlite.md`, `modelo-dominio-materiais-rag.md`, and `matrices.md`**

- In `docs/StudyApp/architecture/arquitetura-sistema.md` §3: update `SyncedSettings` row to include `activeAiProviderId`, `globalAiModelId`, `defaultCorrectionTiming`, `weakPointConfig`, `trashRetentionDays`, `autoSyncEnabled`, `ragAutoIndexEnabled`, `notificationsEnabled`, `dailyTargetMinutes`, `dailyQuestionGoal` (explicitly excluding `autoBackupFrequency` per `RN-22`).
- In `docs/StudyApp/architecture/persistencia-sqlite.md`:
  - `### 4.1 Tabelas de Domínio Sincronizáveis (14 tabelas primárias)`: replace `sync_conflicts` with `CREATE TABLE synced_settings (...)`, align all `sync_revision` / `sync_base_revision` to `TEXT` (HLC), align column names with `V001`+`V002`+`V004` (`deleted_at`, `file_path`, `file_size_bytes`, `sync_tombstones.last_revision TEXT NOT NULL`), align `study_materials.format CHECK (format IN ('pdf', 'md', 'txt', 'epub', 'docx', 'webpage'))`, and document `associations_json` supporting `discipline | subject | subtopic | question` (`RF-81`).
  - `### 4.2 Tabela Operacional Local de Conflitos (Local-Only — Nunca Sincronizada)`: declare `CREATE TABLE sync_conflicts (...)` with `conflict_kind TEXT NOT NULL DEFAULT 'concurrent_edit'`.
  - `### 4.3 Tabelas Derivadas Locais (Reconstruíveis — [[SRS#RN-21 — Dados derivados|RN-21]])`: keep `derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts` AND add `CREATE TABLE derived_recovery_trackers (...)`.
- In `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`: align `M-02` supported formats to `('pdf', 'md', 'txt', 'epub', 'docx', 'webpage')`.
- In `.agents/skills/studyapp-spec-navigator/references/matrices.md` §3: update table catalog to reflect 14 syncable primary tables (adding `synced_settings`, moving `sync_conflicts` to `Local-Only Operacional`, adding `derived_recovery_trackers` as `Derivada`), and replace silent-LWW merge descriptions with `3-Way Conflict Detection (Y-04 / RN-16) + Merge determinístico (DY-04)`.

- [ ] **Step 4: Run docs integrity auditor to verify 0 errors**

Run: `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
Expected: Exit code `0` (`0 links quebrados`, `0 pipes desescapados`, `41 decisoes`, `62 casos de uso`, `91 invariantes`, `17 tabelas` verified).

- [ ] **Step 5: Commit**

```bash
git add docs/StudyApp/architecture/arquitetura-sincronizacao.md docs/StudyApp/decisions/decisoes-sincronizacao.md docs/StudyApp/architecture/arquitetura-sistema.md docs/StudyApp/architecture/persistencia-sqlite.md docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md .agents/skills/studyapp-spec-navigator/references/matrices.md
git commit -m "docs(bc-07): align sync specs, DDL, HLC versioning, SyncedSettings, and local-only boundaries"
```

---

### Task 2: Align `SyncedSettings` Domain Aggregate, SQLite Migration (`V004`), and `SqliteSyncedSettingsRepository`

**Files:**
- Create: `app/src-tauri/migrations/V004__sync_contract_alignment.sql`
- Modify: `app/src-tauri/src/db/mod.rs:8-11`, `133-207`, `745-831`
- Modify: `app/src/domain/settings/SyncedSettings.ts:1-139`
- Modify: `app/src/infrastructure/repositories/settings/SqliteSyncedSettingsRepository.ts:1-85`
- Test: `app/src/domain/settings/__tests__/bc08-settings.test.ts`
- Test: `app/src/infrastructure/repositories/settings/__tests__/SqliteSyncedSettingsRepository.test.ts`
- Test: `app/src-tauri/src/db/mod.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: `SyncMetadata`, `AggregateRoot`, `InvariantViolationException`
- Produces:
  - In `app/src/domain/settings/SyncedSettings.ts`:
    - `export type SyncedCorrectionTiming = 'after_each_question' | 'on_finish';`
    - `export interface WeakPointDetectionConfigDto { readonly errorRateWeight: number; readonly recencyWeight: number; readonly difficultyWeight: number; readonly minSampleSize: number; }`
    - `export interface SyncedSettingsProps`:
      - `activeAiProviderId: string;` (default `'gemini'`)
      - `globalAiModelId: string;` (default `'gemini-2.5-flash'`)
      - `defaultCorrectionTiming: SyncedCorrectionTiming;` (default `'on_finish'`)
      - `weakPointConfig: WeakPointDetectionConfigDto;` (default `{ errorRateWeight: 0.5, recencyWeight: 0.3, difficultyWeight: 0.2, minSampleSize: 3 }`)
      - `trashRetentionDays: number;` (`1..365`, default `30`)
      - `autoSyncEnabled: boolean;` (default `true`)
      - `ragAutoIndexEnabled: boolean;` (default `true`)
      - `notificationsEnabled: boolean;` (default `true`)
      - `dailyTargetMinutes: number;` (`0..1440`, default `60`)
      - `dailyQuestionGoal: number;` (`1..500`, default `20`)
      - `syncMetadata: SyncMetadata;`
      - *(NO `autoBackupFrequency` — strictly excluded per `RN-22`)*
  - In `app/src-tauri/src/db/mod.rs`:
    - `SqliteDbManager::initialize_connection` automatically creates `synced_settings`, `derived_recovery_trackers`, and idempotently adds aligned columns (`synced_settings.*`, `sync_tombstones.last_revision`, `sync_conflicts.conflict_kind`).

- [ ] **Step 1: Write failing unit tests for aligned `SyncedSettings`, `SqliteSyncedSettingsRepository`, and Rust `V004` schema**

Update `describe('SyncedSettings ...')` in `app/src/domain/settings/__tests__/bc08-settings.test.ts`:

```ts
    it('creates default SyncedSettings with RF-118 fields and excludes autoBackupFrequency (RN-22)', () => {
      const settings = SyncedSettings.createDefault('synced_settings', '01700000001000-0000-devA', 'hash-initial');

      expect(settings.activeAiProviderId).toBe('gemini');
      expect(settings.globalAiModelId).toBe('gemini-2.5-flash');
      expect(settings.defaultCorrectionTiming).toBe('on_finish');
      expect(settings.weakPointConfig.minSampleSize).toBe(3);
      expect(settings.trashRetentionDays).toBe(30);
      expect(settings.autoSyncEnabled).toBe(true);
      expect(settings.ragAutoIndexEnabled).toBe(true);
      expect(settings.notificationsEnabled).toBe(true);
      expect('autoBackupFrequency' in settings).toBe(false);
    });

    it('rejects invalid defaultCorrectionTiming or invalid weakPointConfig weights', () => {
      const settings = SyncedSettings.createDefault('synced_settings', '01700000001000-0000-devA', 'hash-1');
      expect(() =>
        settings.updateSettings(
          { defaultCorrectionTiming: 'invalid' as unknown as 'on_finish' },
          '01700000002000-0000-devA',
          'hash-2',
        ),
      ).toThrow(InvariantViolationException);
      expect(() =>
        settings.updateSettings(
          { weakPointConfig: { errorRateWeight: -1, recencyWeight: 0.3, difficultyWeight: 0.2, minSampleSize: 0 } },
          '01700000002000-0000-devA',
          'hash-2',
        ),
      ).toThrow(InvariantViolationException);
    });
```

Update `app/src/infrastructure/repositories/settings/__tests__/SqliteSyncedSettingsRepository.test.ts` to assert persistence & round-trip of `activeAiProviderId`, `globalAiModelId`, `defaultCorrectionTiming`, `weakPointConfig`, `autoSyncEnabled`, `ragAutoIndexEnabled`, `notificationsEnabled`, `trashRetentionDays`, `dailyTargetMinutes`, `dailyQuestionGoal`, and `syncMetadata`.

Add a Rust test `test_v004_sync_contract_alignment_schema` in `app/src-tauri/src/db/mod.rs` asserting:
- `synced_settings` and `derived_recovery_trackers` exist automatically after `SqliteDbManager::new_in_memory()`;
- `synced_settings` contains `active_ai_provider_id`, `global_ai_model_id`, `default_correction_timing`, `weak_point_config_json`, `trash_retention_days`, `auto_sync_enabled`, `rag_auto_index_enabled`, `notifications_enabled`;
- `sync_tombstones` contains `last_revision`;
- `sync_conflicts` contains `conflict_kind`;
- `derived_recovery_trackers` has NO `sync_revision` or `sync_content_hash` columns (`RN-21`).

- [ ] **Step 2: Run TS and Rust tests to verify they fail**

Run:
- `pnpm --dir app test -- src/domain/settings/__tests__/bc08-settings.test.ts src/infrastructure/repositories/settings/__tests__/SqliteSyncedSettingsRepository.test.ts`
- `cargo test --manifest-path app/src-tauri/Cargo.toml --lib db::tests::test_v004_sync_contract_alignment_schema`
Expected: FAIL.

- [ ] **Step 3: Create `V004__sync_contract_alignment.sql` and update `db/mod.rs`, `SyncedSettings.ts`, and `SqliteSyncedSettingsRepository.ts`**

- Create `app/src-tauri/migrations/V004__sync_contract_alignment.sql` documenting the idempotent DDL alignment (`CREATE TABLE IF NOT EXISTS synced_settings`, `CREATE TABLE IF NOT EXISTS derived_recovery_trackers`, and column additions for `synced_settings`, `sync_tombstones.last_revision`, `sync_conflicts.conflict_kind`).
- In `app/src-tauri/src/db/mod.rs`:
  - Call `conn.execute_batch(SYNCED_SETTINGS_SCHEMA_SQL)` and `CREATE TABLE IF NOT EXISTS derived_recovery_trackers (...)` inside `initialize_connection`.
  - Extend `apply_schema_alignment_migrations(&conn)` with idempotent `PRAGMA table_info(...)` checks adding:
    - `synced_settings`: `active_ai_provider_id TEXT NOT NULL DEFAULT 'gemini'`, `global_ai_model_id TEXT NOT NULL DEFAULT 'gemini-2.5-flash'`, `default_correction_timing TEXT NOT NULL DEFAULT 'on_finish'`, `weak_point_config_json TEXT NOT NULL DEFAULT '{"errorRateWeight":0.5,"recencyWeight":0.3,"difficultyWeight":0.2,"minSampleSize":3}'`, `auto_sync_enabled INTEGER NOT NULL DEFAULT 1`, `rag_auto_index_enabled INTEGER NOT NULL DEFAULT 1`, `notifications_enabled INTEGER NOT NULL DEFAULT 1`
    - `sync_tombstones`: `last_revision TEXT NOT NULL DEFAULT ''` (and `UPDATE sync_tombstones SET last_revision = sync_revision WHERE last_revision = ''`)
    - `sync_conflicts`: `conflict_kind TEXT NOT NULL DEFAULT 'concurrent_edit'`
- In `app/src/domain/settings/SyncedSettings.ts`:
  - Replace `autoBackupFrequency` with the aligned `RF-118` / `arquitetura-sistema.md` §3 fields, validate `defaultCorrectionTiming`, `activeAiProviderId` (non-empty), `globalAiModelId` (non-empty), and `weakPointConfig` (`minSampleSize >= 1`, non-negative weights summing > 0), and expose getters + `toRecord()` / `updateSettings(...)`.
- In `app/src/infrastructure/repositories/settings/SqliteSyncedSettingsRepository.ts`:
  - Update `INSERT ... ON CONFLICT(id) DO UPDATE` and `mapRowToEntity` to read/write all aligned columns (defaulting safely if a legacy DB row has NULL/empty JSON).

- [ ] **Step 4: Run TS and Rust tests to verify they pass**

Run:
- `pnpm --dir app test -- src/domain/settings/__tests__/bc08-settings.test.ts src/infrastructure/repositories/settings/__tests__/SqliteSyncedSettingsRepository.test.ts`
- `cargo test --manifest-path app/src-tauri/Cargo.toml --lib db::tests`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/migrations/V004__sync_contract_alignment.sql app/src-tauri/src/db/mod.rs app/src/domain/settings/SyncedSettings.ts app/src/infrastructure/repositories/settings/SqliteSyncedSettingsRepository.ts app/src/domain/settings/__tests__/bc08-settings.test.ts app/src/infrastructure/repositories/settings/__tests__/SqliteSyncedSettingsRepository.test.ts
git commit -m "refactor(bc-07): align SyncedSettings aggregate and add idempotent V004 sync schema migration"
```

---

### Task 3: Fix `SyncEngineService` Domain Rules (`SYNCABLE_ENTITY_TYPES`, `Tombstone.lastRevision`, Multi-Entity Conflicts `Y-04`, `ConflictMergePolicy` `DY-04`, `Skill` Policy `AI-04`)

**Files:**
- Modify: `app/src/domain/sync/SyncDomainModels.ts:1-202`
- Modify: `app/src/domain/sync/__tests__/sync-engine.test.ts`
- Modify: `app/src/tests/challenger-m4-bc06-bc07.test.ts:390-590`
- Modify: `app/src/tests/challenger-m4-iter2-deep-stress.test.ts:325-360`

**Interfaces:**
- Consumes: `InvariantViolationException` (`Y-10`, `Y-06`, `Y-04`, `AI-04`)
- Produces in `app/src/domain/sync/SyncDomainModels.ts`:
  - `SyncEngineService.SYNCABLE_ENTITY_TYPES` (14 entries: replaces `'sync_conflicts'` with `'synced_settings'`)
  - `export type SyncableEntityType = (typeof SyncEngineService.SYNCABLE_ENTITY_TYPES)[number];`
  - `SyncEngineService.LOCAL_ONLY_ENTITY_TYPES = ['sync_conflicts'] as const;`
  - `SyncEngineService.DERIVED_ENTITY_TYPES = ['derived_weak_points', 'derived_rag_chunks', 'derived_rag_chunks_fts', 'derived_recovery_trackers'] as const;`
  - `export type SyncConflictKind = 'concurrent_edit' | 'edit_vs_delete';`
  - `Tombstone`: `{ readonly entityType: SyncableEntityType | string; readonly entityId: string; readonly lastRevision: string; readonly deletedAt: string; readonly deletedByDeviceId: string; }`
  - `SyncConflict`: adds `readonly conflictKind: SyncConflictKind;` and `readonly basePayloadJson?: string | null;`
  - `export type TombstoneReconcileOutcome = 'no_op' | 'delete_local' | 'conflict_detected';`
  - `export interface TombstoneReconcileDecision { readonly outcome: TombstoneReconcileOutcome; readonly conflict?: SyncConflict; }`
  - `export function mapTrashedEntityTypeToSyncType(entityType: string): SyncableEntityType` (maps `'discipline' -> 'disciplines'`, `'subject' -> 'subjects'`, `'subtopic' -> 'subtopics'`, `'question' -> 'questions'`, `'simulation' -> 'simulations'`, `'attempt' -> 'attempts'`, `'study_material' -> 'study_materials'`, `'skill' -> 'skills'`, `'ai_conversation' -> 'ai_conversations'`, and accepts already-plural `SyncableEntityType`; throws `Y-10` otherwise)
  - `SyncEngineService.reconcileItem(...)`: generalizes concurrent-divergence `SyncConflict` (`conflictKind: 'concurrent_edit'`) to ALL syncable entities (no silent LWW overwrite!), and merges compatible append-only `attempts` revision lists (`DY-04`) when snapshots match while raising `conflict_detected` on incompatible attempt mutations.
  - `SyncEngineService.reconcileTombstone(input: { local?: SyncItemDescriptor | null; tombstone: Tombstone }): TombstoneReconcileDecision` (`Y-06` / `DY-02`)
  - `SyncEngineService.sanitizeSyncedSkillPayload(payloadJson: string): string` (`RF-65` / `RF-67` / `AI-04`)
  - `SyncEngineService.mergeConflictPayloads(conflict: SyncConflict, existingSiblingNames?: ReadonlyArray<string>): string` (`DY-04` / `Y-09`)

- [ ] **Step 1: Write failing domain tests in `app/src/domain/sync/__tests__/sync-engine.test.ts`**

Add tests covering every new domain invariant:

```ts
  it('Y-01/Y-10: accepts synced_settings (14 syncable tables) and rejects sync_conflicts & derived_recovery_trackers', () => {
    expect(SyncEngineService.SYNCABLE_ENTITY_TYPES).toHaveLength(14);
    expect(() => SyncEngineService.assertSyncableEntityType('synced_settings')).not.toThrow();
    expect(() => SyncEngineService.assertSyncableEntityType('sync_conflicts')).toThrow(/Y-10/);
    expect(() => SyncEngineService.assertSyncableEntityType('derived_recovery_trackers')).toThrow(/Y-10/);
  });

  it('maps singular TrashedEntityType names to canonical plural SyncableEntityType', () => {
    expect(mapTrashedEntityTypeToSyncType('question')).toBe('questions');
    expect(mapTrashedEntityTypeToSyncType('study_material')).toBe('study_materials');
    expect(mapTrashedEntityTypeToSyncType('ai_conversation')).toBe('ai_conversations');
    expect(mapTrashedEntityTypeToSyncType('disciplines')).toBe('disciplines');
    expect(() => mapTrashedEntityTypeToSyncType('sync_conflicts')).toThrow(/Y-10/);
  });

  it('Y-04 / RN-16: emits SyncConflict (never silent LWW) for diverged disciplines, simulations, synced_settings, and skills', () => {
    for (const entityType of ['disciplines', 'simulations', 'synced_settings', 'skills'] as const) {
      const decision = SyncEngineService.reconcileItem({
        entityType,
        entityId: 'id-1',
        local: {
          syncRevision: '01700000002000-0000-devA',
          syncBaseRevision: '01700000001000-0000-root',
          syncContentHash: 'hash-local',
          payloadJson: '{"name":"Local"}',
        },
        remote: {
          syncRevision: '01700000003000-0000-devB',
          syncBaseRevision: '01700000001000-0000-root',
          syncContentHash: 'hash-remote',
          payloadJson: '{"name":"Remote"}',
        },
      });
      expect(decision.outcome).toBe('conflict_detected');
      expect(decision.conflict?.conflictKind).toBe('concurrent_edit');
    }
  });

  it('Y-06 / DY-02: reconcileTombstone deletes local when local <= lastRevision and raises EditVsDelete conflict when local > lastRevision', () => {
    const tombstone = {
      entityType: 'questions',
      entityId: 'q-1',
      lastRevision: '01700000002000-0000-devB',
      deletedAt: '2026-12-09T10:00:00.000Z',
      deletedByDeviceId: 'devB',
    };

    const deleteDecision = SyncEngineService.reconcileTombstone({
      local: {
        entityType: 'questions',
        entityId: 'q-1',
        syncRevision: '01700000001500-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-old',
        payloadJson: '{"prompt":"Antigo"}',
      },
      tombstone,
    });
    expect(deleteDecision.outcome).toBe('delete_local');

    const conflictDecision = SyncEngineService.reconcileTombstone({
      local: {
        entityType: 'questions',
        entityId: 'q-1',
        syncRevision: '01700000002500-0000-devA',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-newer',
        payloadJson: '{"prompt":"Editado localmente"}',
      },
      tombstone,
    });
    expect(conflictDecision.outcome).toBe('conflict_detected');
    expect(conflictDecision.conflict?.conflictKind).toBe('edit_vs_delete');
  });

  it('DY-04: merges compatible append-only attempt revisions chronologically and applies _copy_n on named merges', () => {
    const mergedAttempt = SyncEngineService.reconcileItem({
      entityType: 'attempts',
      entityId: 'att-1',
      local: {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-att-a',
        payloadJson: JSON.stringify({
          id: 'att-1',
          status: 'finished',
          revisions: [{ id: 'rev-1', amendedAt: '2026-12-09T10:00:00Z', newScore: 8 }],
        }),
      },
      remote: {
        syncRevision: '01700000002500-0000-devB',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-att-b',
        payloadJson: JSON.stringify({
          id: 'att-1',
          status: 'finished',
          revisions: [{ id: 'rev-2', amendedAt: '2026-12-09T11:00:00Z', newScore: 10 }],
        }),
      },
    });
    expect(mergedAttempt.outcome).toBe('apply_remote');
    const parsed = JSON.parse(mergedAttempt.appliedPayloadJson!);
    expect(parsed.revisions.map((r: { id: string }) => r.id)).toEqual(['rev-1', 'rev-2']);
  });

  it('AI-04 / RF-67: sanitizeSyncedSkillPayload deactivates non-builtin synced skills and clears approved permissions while preserving builtins', () => {
    const customSanitized = JSON.parse(
      SyncEngineService.sanitizeSyncedSkillPayload(
        JSON.stringify({ id: 'sk-1', is_builtin: 0, enabled: 1, status: 'active', approved_permissions_json: '{"tools":["read_pdf"]}' }),
      ),
    );
    expect(customSanitized.enabled).toBe(0);
    expect(customSanitized.status).toBe('inactive');
    expect(customSanitized.approved_permissions_json).toBeNull();

    const builtinSanitized = JSON.parse(
      SyncEngineService.sanitizeSyncedSkillPayload(
        JSON.stringify({ id: 'sk-builtin', is_builtin: 1, enabled: 1, status: 'active' }),
      ),
    );
    expect(builtinSanitized.enabled).toBe(1);
    expect(builtinSanitized.status).toBe('active');
  });
```

- [ ] **Step 2: Run domain sync tests to verify they fail**

Run: `pnpm --dir app test -- src/domain/sync/__tests__/sync-engine.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement aligned `SyncDomainModels.ts` and update stale LWW/attempt assertions in challenger stress tests**

- In `app/src/domain/sync/SyncDomainModels.ts`:
  - Update `SYNCABLE_ENTITY_TYPES`, `LOCAL_ONLY_ENTITY_TYPES`, `DERIVED_ENTITY_TYPES`, and `assertSyncableEntityType` (explicit error messages distinguishing `LOCAL_ONLY_ENTITY_TYPES` and `DERIVED_ENTITY_TYPES`, all throwing `Y-10`).
  - Export `mapTrashedEntityTypeToSyncType`, `SyncConflictKind`, updated `Tombstone` (`lastRevision`), updated `SyncConflict` (`conflictKind`, `basePayloadJson`), `reconcileTombstone`, `sanitizeSyncedSkillPayload`, and `mergeConflictPayloads` (uniting tags/classifications for `questions`, applying `generateIncrementedCopyName` for named nodes/simulations/skills, uniting `revisions` by `id` sorted by `amendedAt` for `attempts`).
  - Update `reconcileItem`:
    - Fast-forward checks (`!local`, identical `syncContentHash`, `remote.syncBaseRevision === local.syncRevision`, `local.syncBaseRevision === remote.syncRevision`).
    - For `attempts`: if both payloads are JSON objects with equal immutable status `'finished'`/`'completed'` and carry array `revisions`, deterministically merge revisions chronologically (`outcome: 'apply_remote'`, `appliedPayloadJson`); otherwise emit `conflict_detected` (`conflictKind: 'concurrent_edit'`) without overwriting the local attempt.
    - For ALL remaining diverged entities: emit `conflict_detected` (`conflictKind: 'concurrent_edit'`), preserving `localPayloadJson` and `remotePayloadJson`.
- Update the obsolete LWW / locked-`attempts` test expectations in `app/src/tests/challenger-m4-bc06-bc07.test.ts:479-534` and `app/src/tests/challenger-m4-iter2-deep-stress.test.ts:326-355` so they assert the aligned `Y-04` / `RN-16` / `DY-04` contract (`conflict_detected` on diverged non-question entities and conflicting attempts, fast-forward when ancestor matches).

- [ ] **Step 4: Run domain and challenger tests to verify they pass**

Run: `pnpm --dir app test -- src/domain/sync/__tests__/sync-engine.test.ts src/tests/challenger-m4-bc06-bc07.test.ts src/tests/challenger-m4-iter2-deep-stress.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/sync/SyncDomainModels.ts app/src/domain/sync/__tests__/sync-engine.test.ts app/src/tests/challenger-m4-bc06-bc07.test.ts app/src/tests/challenger-m4-iter2-deep-stress.test.ts
git commit -m "feat(bc-07): enforce multi-entity conflicts, Tombstone.lastRevision, DY-04 merge, and AI-04 skill sync policy"
```

---

### Task 4: Align `StudyMaterial` Associations (`RF-81`), `LifecycleUseCases` Tombstones, and `SyncApplicationService` (`UC-56..UC-62`)

**Files:**
- Modify: `app/src/domain/rag/StudyMaterialModels.ts:41-245`
- Modify: `app/src/domain/sync/ISyncRepositories.ts:1-30`
- Modify: `app/src/application/lifecycle/LifecycleUseCases.ts:754-806` (and `LifecycleServiceExtras`)
- Modify: `app/src/application/sync/SyncUseCases.ts:1-151`
- Modify: `app/src/infrastructure/repositories/sync/InMemorySyncRepository.ts`
- Test: `app/src/application/sync/__tests__/SyncUseCases.test.ts`
- Test: `app/src/application/lifecycle/__tests__/LifecycleTombstoneSync.test.ts`

**Interfaces:**
- Consumes: `SyncEngineService`, `mapTrashedEntityTypeToSyncType`, `Tombstone`, `SyncConflict`, `SyncableEntityType` (Task 3)
- Produces:
  - In `app/src/domain/rag/StudyMaterialModels.ts`:
    - `export interface MaterialQuestionAssociation { readonly targetKind: 'question'; readonly targetId: string; }`
    - `StudyMaterial`: optional `questionIds?: ReadonlyArray<string>` / `addQuestionAssociation(questionId: string)` / `removeQuestionAssociation(questionId: string)` / getter `associatedQuestionIds: ReadonlyArray<string>` (backward-compatible with existing `KnowledgeNodeRef[]` `associations`).
  - In `app/src/domain/sync/ISyncRepositories.ts`:
    - `export interface IMaterialFileCleanupPort { deleteMaterialFileIfUnreferenced(filePath: string): Promise<boolean>; }`
    - `ISyncLocalStatePort`: adds optional `deleteLocalItem?(entityType: string, entityId: string, txId?: string | null): Promise<{ filePath?: string; contentSha256?: string } | void>` and `isMaterialShaReferenced?(contentSha256: string, excludeMaterialId?: string, txId?: string | null): Promise<boolean>`
    - `export interface SyncManifestRemotePackage { readonly etag: string | null; readonly deviceId: string; readonly items: SyncItemDescriptor[]; readonly tombstones: Tombstone[]; }`
    - `ICloudSyncProviderPort`: keeps `pushPackage` / `pullLatestPackage` and adds optional `pullManifestPackage?(deviceId: string): Promise<SyncManifestRemotePackage | null>`, `pushManifestPackage?(input: { deviceId: string; expectedEtag: string | null; items: SyncItemDescriptor[]; tombstones: Tombstone[] }): Promise<{ etag: string }>`, and `gcOrphanBlobs?(): Promise<{ removedCount: number; retainedCount: number }>`
  - In `app/src/application/sync/SyncUseCases.ts`:
    - `PullReconcileResult`: adds `deletedCount: number; syncedMaterialIds: string[];`
    - `SyncApplicationService.buildOutboundPackage(deviceId: string, localItems: Map<string, SyncItemDescriptor>): Promise<{ items: SyncItemDescriptor[]; tombstones: Tombstone[] }>` (filters out items covered by tombstones `Y-06` and pending conflicts `Y-05`)
    - `SyncApplicationService.syncBidirectional(deviceId: string, localItems?: Map<string, SyncItemDescriptor>): Promise<PullReconcileResult & { pushedItemsCount: number; pushedTombstonesCount: number }>` (delegates its pull phase to `this.pullAndReconcile(deviceId, localItems)` so existing spies on `pullAndReconcile` remain valid)
    - `SyncApplicationService.resolveAllConflicts(strategy: 'replace_all_local' | 'replace_all_remote' | 'merge_all', existingSiblingNamesByType?: Readonly<Record<string, ReadonlyArray<string>>>): Promise<number>` (`Y-08` / `UC-60` in one atomic `UnitOfWork`)
    - Emits `SyncFailedNotice` via `uow.addDomainEvents` / optional `onSyncFailed` on any sync error (`Y-12` / `UC-62`).

- [ ] **Step 1: Write failing application tests for tombstone propagation, singular->plural deletion, deduplicated file cleanup, skill sanitization, outbound filtering, and batch resolution**

Create `app/src/application/lifecycle/__tests__/LifecycleTombstoneSync.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { LifecycleApplicationService } from '../LifecycleUseCases';

describe('LifecycleApplicationService — Canonical Tombstone & Material File Cleanup (Issue #68)', () => {
  it('maps singular TrashedEntityType to plural SyncableEntityType with lastRevision >= previousRevision', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-life' });
    const disc = await root.knowledgeApp.createDiscipline({ name: 'Constitucional', description: '' });
    await root.lifecycleApp.moveDisciplineCascadeToTrash(disc.id, 'batch-1');
    await root.lifecycleApp.permanentlyDeleteItem('discipline', disc.id);

    const tombstones = await root.repositories.sync.listTombstones();
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0].entityType).toBe('disciplines');
    expect(tombstones[0].entityId).toBe(disc.id);
    expect(tombstones[0].lastRevision > disc.syncMetadata.syncRevision).toBe(true);
  });

  it('deletes physical material file only when no other active material shares contentSha256 (DM-01)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-mat' });
    const deleteFileMock = vi.fn().mockResolvedValue(true);
    const lifeApp = new LifecycleApplicationService(
      root.uow,
      root.repositories.knowledge,
      root.repositories.question,
      root.clock,
      {
        studyMaterialRepo: root.repositories.studyMaterial,
        derivedRagIndexRepo: root.repositories.derivedRagIndex,
        syncRepo: root.repositories.sync,
        deviceId: 'dev-mat',
        materialFileCleanup: { deleteMaterialFileIfUnreferenced: deleteFileMock },
      },
    );

    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-1',
      title: 'Manual 1',
      format: 'md',
      filePath: '/tmp/sha-abc.md',
      contentSha256: 'sha-abc',
      fileSizeBytes: 120,
      associations: [],
      extractedText: 'Conteudo unico',
    });

    await lifeApp.permanentlyDeleteItem('study_material', 'mat-1');
    expect(deleteFileMock).toHaveBeenCalledWith('/tmp/sha-abc.md');
    const tombstones = await root.repositories.sync.listTombstones();
    expect(tombstones[0].entityType).toBe('study_materials');
  });
});
```

Add tests to `app/src/application/sync/__tests__/SyncUseCases.test.ts` verifying:
- `pullAndReconcile` deletes local item when `local.syncRevision <= tombstone.lastRevision` (`deletedCount === 1`) and records `EditVsDelete` conflict when `local.syncRevision > tombstone.lastRevision`;
- `pullAndReconcile` sanitizes incoming non-builtin `skills` (`enabled: 0`, `status: 'inactive'`, `approved_permissions_json: null`) and sets incoming `study_materials` to `indexing_status: 'pending'`;
- `buildOutboundPackage` omits items superseded by tombstones (`Y-06`) and items with pending conflicts (`Y-05`);
- `resolveAllConflicts('merge_all')` resolves all pending conflicts in a single `UnitOfWork` transaction (`Y-08`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir app test -- src/application/lifecycle/__tests__/LifecycleTombstoneSync.test.ts src/application/sync/__tests__/SyncUseCases.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `StudyMaterialModels.ts`, `ISyncRepositories.ts`, `LifecycleUseCases.ts`, and `SyncUseCases.ts`**

- In `app/src/domain/rag/StudyMaterialModels.ts`: add optional `questionIds` support (`addQuestionAssociation`, `removeQuestionAssociation`, `associatedQuestionIds`) preserving full backward compatibility with `associations: KnowledgeNodeRef[]`.
- In `app/src/application/lifecycle/LifecycleUseCases.ts`:
  - Add optional `materialFileCleanup?: IMaterialFileCleanupPort` to `LifecycleServiceExtras`.
  - In `permanentlyDeleteItem`: fetch existing entity's `syncMetadata.syncRevision` (and `filePath`/`contentSha256` for `study_material`) BEFORE deletion; compute `lastRevision = candidate > prev ? candidate : `${prev}~${candidate}``; map `syncEntityType = mapTrashedEntityTypeToSyncType(entityType)`; record tombstone with `{ entityType: syncEntityType, entityId: id, lastRevision, deletedAt: nowIso, deletedByDeviceId: this.deviceId }`; after commit for `study_material`, check if any remaining material shares `contentSha256` and call `materialFileCleanup.deleteMaterialFileIfUnreferenced(filePath)` only if unreferenced.
- In `app/src/application/sync/SyncUseCases.ts`:
  - Reconcile remote tombstones via `SyncEngineService.reconcileTombstone`: if `'delete_local'`, call `localStatePort?.deleteLocalItem(t.entityType, t.entityId, txId)` and track unreferenced material files for post-commit cleanup + RAG chunk deletion; if `'conflict_detected'`, record `decision.conflict`.
  - Before calling `localStatePort.applyRemoteItem`, sanitize `skills` via `SyncEngineService.sanitizeSyncedSkillPayload` and set `study_materials.indexing_status = 'pending'` (tracking `syncedMaterialIds`).
  - Implement `buildOutboundPackage`, `syncBidirectional`, `resolveAllConflicts`, and `SyncFailedNotice` emission (`Y-12`).
- Update `recordTombstone` signature in `SyncUseCases.ts` to accept optional `lastRevision?: string` (defaulting to `this.clock.now().toString()`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --dir app test -- src/application/lifecycle/__tests__/LifecycleTombstoneSync.test.ts src/application/sync/__tests__/SyncUseCases.test.ts src/application/sync/__tests__/bc07-usecases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/rag/StudyMaterialModels.ts app/src/domain/sync/ISyncRepositories.ts app/src/application/lifecycle/LifecycleUseCases.ts app/src/application/sync/SyncUseCases.ts app/src/infrastructure/repositories/sync/InMemorySyncRepository.ts app/src/application/lifecycle/__tests__/LifecycleTombstoneSync.test.ts app/src/application/sync/__tests__/SyncUseCases.test.ts
git commit -m "feat(bc-07): enforce tombstone lastRevision, EditVsDelete, plural mapping, material cleanup, and batch conflict resolution"
```

---

### Task 5: Align `SqliteSyncRepository` and `SqliteBackupStateAdapter` with the 14 Syncable Tables & Local Deletion

**Files:**
- Modify: `app/src/infrastructure/repositories/sync/SqliteSyncRepository.ts:14-586`
- Modify: `app/src/infrastructure/lifecycle/SqliteBackupStateAdapter.ts:10-26`
- Test: `app/src/infrastructure/repositories/sync/__tests__/SqliteSyncRepository.test.ts`

**Interfaces:**
- Consumes: `SyncEngineService`, `Tombstone` (`lastRevision`), `SyncConflict` (`conflictKind`), `ISyncLocalStatePort` (`deleteLocalItem`, `isMaterialShaReferenced`)
- Produces:
  - `SqliteSyncRepository`:
    - `PRIMARY_SYNCABLE_TABLES` & `DATA_ENTITY_TABLES` include `synced_settings` and strictly EXCLUDE `sync_conflicts`;
    - `recordTombstone` / `listTombstones` persist and read `last_revision` (falling back to `sync_revision` for legacy rows);
    - `recordConflict` / `listPendingConflicts` / `findConflictById` persist and read `conflict_kind` and `base_payload_json`;
    - `deleteLocalItem(entityType, entityId, txId)` deletes row by primary key (returning `{ filePath, contentSha256 }` when `entityType === 'study_materials'`);
    - `isMaterialShaReferenced(contentSha256, excludeMaterialId, txId)` queries `study_materials` count for `DM-01` safe file cleanup.

- [ ] **Step 1: Write failing tests in `app/src/infrastructure/repositories/sync/__tests__/SqliteSyncRepository.test.ts`**

Add tests asserting:
- `recordTombstone` + `listTombstones` round-trip `lastRevision`;
- `recordConflict` + `listPendingConflicts` round-trip `conflictKind: 'edit_vs_delete'`;
- `applyRemoteItem` & `loadLocalItems` accept and load `synced_settings`, and reject `sync_conflicts` and `derived_recovery_trackers` with `Y-10`;
- `deleteLocalItem('study_materials', 'mat-1', 'tx-1')` executes `DELETE FROM study_materials WHERE id = ?` and returns `{ filePath, contentSha256 }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --dir app test -- src/infrastructure/repositories/sync/__tests__/SqliteSyncRepository.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `SqliteSyncRepository.ts` and `SqliteBackupStateAdapter.ts` updates**

- In `app/src/infrastructure/repositories/sync/SqliteSyncRepository.ts`:
  - Replace `sync_conflicts` entry in `PRIMARY_SYNCABLE_TABLES` with `synced_settings` (matching `V004` columns), add `'synced_settings'` to `DATA_ENTITY_TABLES`, and add `'last_revision'` to `sync_tombstones` schema.
  - Update `recordTombstone` to store `last_revision` (and `sync_revision = lastRevision`), and `listTombstones` to read `COALESCE(NULLIF(last_revision, ''), sync_revision) AS last_revision`.
  - Update `recordConflict` / `mapConflictRow` to persist and hydrate `conflict_kind` and `base_payload_json`.
  - Implement `deleteLocalItem` (validating `assertSyncableEntityType`, handling single and composite primary keys split by `':'`, reading `file_path` and `content_sha256` before deleting `study_materials`) and `isMaterialShaReferenced`.
- In `app/src/infrastructure/lifecycle/SqliteBackupStateAdapter.ts`: add `'synced_settings'` to `PRIMARY_TABLES_INSERT_ORDER`.

- [ ] **Step 4: Run repository tests to verify they pass**

Run: `pnpm --dir app test -- src/infrastructure/repositories/sync/__tests__/SqliteSyncRepository.test.ts src/infrastructure/lifecycle/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/repositories/sync/SqliteSyncRepository.ts app/src/infrastructure/lifecycle/SqliteBackupStateAdapter.ts app/src/infrastructure/repositories/sync/__tests__/SqliteSyncRepository.test.ts
git commit -m "refactor(bc-07): align SqliteSyncRepository and backup adapter with synced_settings, last_revision, and local deletion"
```

---

### Task 6: Implement Real Rust `local_folder` Sync Storage (`sync-manifest.json`, `blobs/<contentHash>`, Optimistic ETag `Y-10`, Material Binaries & Orphan Blob GC)

**Files:**
- Modify: `app/src-tauri/src/sync/mod.rs:1-152`
- Modify: `app/src-tauri/src/lib.rs:120-126`
- Test: `app/src-tauri/src/sync/mod.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `crate::rag::storage::delete_material_file`, `sha2::Sha256`, `uuid::Uuid`, `serde`/`serde_json`
- Produces in `app/src-tauri/src/sync/mod.rs` & registered in `app/src-tauri/src/lib.rs`:
  - `pub struct SyncManifestEncryptionMetadata { pub algorithm: String, pub key_id: Option<String>, pub nonce_base64: Option<String> }`
  - `pub struct SyncManifestItemEntry { pub entity_type: String, pub entity_id: String, pub sync_revision: String, pub sync_base_revision: Option<String>, pub sync_content_hash: String, pub updated_at: String, pub material_content_sha256: Option<String>, pub material_format: Option<String> }`
  - `pub struct SyncManifestTombstoneEntry { pub entity_type: String, pub entity_id: String, pub last_revision: String, pub deleted_at: String, pub deleted_by_device_id: String }`
  - `pub struct SyncManifestEnvelope { pub schema_version: u32, pub etag: String, pub updated_at: String, pub updated_by_device_id: String, pub encryption: SyncManifestEncryptionMetadata, pub items: Vec<SyncManifestItemEntry>, pub tombstones: Vec<SyncManifestTombstoneEntry> }`
  - `pub struct LocalFolderSyncItemPayload { pub entity_type: String, pub entity_id: String, pub sync_revision: String, pub sync_base_revision: Option<String>, pub sync_content_hash: String, pub payload_json: String, pub material_file_path: Option<String>, pub material_content_sha256: Option<String>, pub material_format: Option<String> }`
  - `pub struct LocalFolderPullResponse { pub exists: bool, pub etag: Option<String>, pub device_id: Option<String>, pub items: Vec<LocalFolderSyncItemPayload>, pub tombstones: Vec<SyncManifestTombstoneEntry> }`
  - `pub struct LocalFolderPushRequest { pub folder_path: String, pub device_id: String, pub expected_etag: Option<String>, pub items: Vec<LocalFolderSyncItemPayload>, pub tombstones: Vec<SyncManifestTombstoneEntry> }`
  - `pub struct LocalFolderPushResponse { pub etag: String, pub blobs_written: usize, pub items_count: usize, pub tombstones_count: usize }`
  - `pub struct BlobGcResult { pub removed_count: usize, pub retained_count: usize }`
  - Pure testable functions: `pull_local_folder_impl`, `push_local_folder_impl`, `gc_orphan_blobs_impl`, `validate_blob_hash`
  - Tauri commands: `sync_local_folder_pull`, `sync_local_folder_push`, `sync_local_folder_gc_blobs`, `sync_delete_material_file`

- [ ] **Step 1: Write failing Rust tests in `app/src-tauri/src/sync/mod.rs`**

Add unit tests inside `mod tests` of `app/src-tauri/src/sync/mod.rs`:

```rust
    #[test]
    fn push_and_pull_round_trip_writes_manifest_and_content_addressed_blobs_atomically() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_rw_{}", Uuid::new_v4()));
        let materials_dir = dir.join("_local_materials");
        fs::create_dir_all(&materials_dir).unwrap();
        let mat_file = crate::rag::storage::save_material_file(&materials_dir, "md", b"# Guia Sync").unwrap();

        let push_res = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-A".to_string(),
                expected_etag: None,
                items: vec![LocalFolderSyncItemPayload {
                    entity_type: "study_materials".to_string(),
                    entity_id: "mat-1".to_string(),
                    sync_revision: "01700000001000-0000-dev-A".to_string(),
                    sync_base_revision: None,
                    sync_content_hash: "a".repeat(64),
                    payload_json: format!(r#"{{"id":"mat-1","file_path":"{}","content_sha256":"{}","format":"md"}}"#, mat_file.file_path.replace('\\', "\\\\"), mat_file.content_sha256),
                    material_file_path: Some(mat_file.file_path.clone()),
                    material_content_sha256: Some(mat_file.content_sha256.clone()),
                    material_format: Some("md".to_string()),
                }],
                tombstones: vec![],
            },
            None,
        )
        .expect("push should succeed");

        assert!(dir.join("sync-manifest.json").exists());
        assert!(dir.join("blobs").join("a".repeat(64)).exists());
        assert!(dir.join("blobs").join(format!("{}.bin", mat_file.content_sha256)).exists());

        let hydrate_dir = std::env::temp_dir().join(format!("studyapp_sync_hydrate_{}", Uuid::new_v4()));
        let pulled = pull_local_folder_impl(dir.to_str().unwrap(), Some(&hydrate_dir))
            .expect("pull should succeed");
        assert!(pulled.exists);
        assert_eq!(pulled.etag.as_deref(), Some(push_res.etag.as_str()));
        assert_eq!(pulled.items.len(), 1);
        assert!(pulled.items[0].material_file_path.as_ref().map(|p| Path::new(p).exists()).unwrap_or(false));

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&hydrate_dir);
    }

    #[test]
    fn push_rejects_stale_expected_etag_with_manifest_etag_conflict_y10() {
        let dir = std::env::temp_dir().join(format!("studyapp_sync_etag_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let first = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-A".to_string(),
                expected_etag: None,
                items: vec![],
                tombstones: vec![],
            },
            None,
        )
        .expect("initial push");

        let conflict_err = push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-B".to_string(),
                expected_etag: Some("stale-etag".to_string()),
                items: vec![],
                tombstones: vec![],
            },
            None,
        )
        .expect_err("stale etag must fail");
        assert!(conflict_err.starts_with("MANIFEST_ETAG_CONFLICT:"), "got: {}", conflict_err);
        assert!(conflict_err.contains(&first.etag));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_path_traversal_blob_hashes_and_gc_removes_only_orphan_blobs() {
        assert!(validate_blob_hash("../evil").is_err());
        assert!(validate_blob_hash("foo/bar").is_err());
        assert!(validate_blob_hash("foo\\bar").is_err());

        let dir = std::env::temp_dir().join(format!("studyapp_sync_gc_{}", Uuid::new_v4()));
        fs::create_dir_all(dir.join("blobs")).unwrap();
        let kept_hash = "b".repeat(64);
        let orphan_hash = "c".repeat(64);
        fs::write(dir.join("blobs").join(&orphan_hash), b"orphan").unwrap();

        push_local_folder_impl(
            &LocalFolderPushRequest {
                folder_path: dir.to_string_lossy().into_owned(),
                device_id: "dev-A".to_string(),
                expected_etag: None,
                items: vec![LocalFolderSyncItemPayload {
                    entity_type: "disciplines".to_string(),
                    entity_id: "d-1".to_string(),
                    sync_revision: "01700000001000-0000-dev-A".to_string(),
                    sync_base_revision: None,
                    sync_content_hash: kept_hash.clone(),
                    payload_json: r#"{"id":"d-1","name":"Civil"}"#.to_string(),
                    material_file_path: None,
                    material_content_sha256: None,
                    material_format: None,
                }],
                tombstones: vec![],
            },
            None,
        )
        .expect("push");

        let gc = gc_orphan_blobs_impl(dir.to_str().unwrap()).expect("gc");
        assert_eq!(gc.removed_count, 1);
        assert_eq!(gc.retained_count, 1);
        assert!(dir.join("blobs").join(&kept_hash).exists());
        assert!(!dir.join("blobs").join(&orphan_hash).exists());

        let _ = fs::remove_dir_all(&dir);
    }
```

- [ ] **Step 2: Run Rust tests to verify they fail**

Run: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib sync::tests`
Expected: FAIL.

- [ ] **Step 3: Implement atomic `local_folder` storage in `app/src-tauri/src/sync/mod.rs` and register commands in `app/src-tauri/src/lib.rs`**

- Implement `validate_blob_hash(hash: &str) -> Result<&str, String>`: rejects empty strings, `..`, `/`, `\`, or characters outside `[a-zA-Z0-9._-]`.
- Implement `write_file_atomic(target: &Path, bytes: &[u8]) -> Result<(), String>`: writes sibling temp file `.studyapp-<uuid>.tmp` and renames into `target` (cleaning up `.tmp` on failure).
- Implement `push_local_folder_impl`:
  - Validates folder via `validate_local_folder_impl`.
  - Reads existing `sync-manifest.json` (if present); enforces `Y-10`: if `existing.etag != expected_etag` (including when a manifest exists and `expected_etag` is `None` or differs), returns `Err(format!("MANIFEST_ETAG_CONFLICT: expected {:?}, current {}", req.expected_etag, existing.etag))`.
  - Creates `blobs/` directory; for each item, validates `sync_content_hash` and writes `payload_json` atomically to `blobs/<sync_content_hash>`; if `material_file_path` and `material_content_sha256` are provided and the source file exists, copies bytes atomically to `blobs/<material_content_sha256>.bin`.
  - Computes new SHA-256 `etag` over canonical manifest items + tombstones + timestamp, writes `sync-manifest.json` atomically via `write_file_atomic`.
- Implement `pull_local_folder_impl`:
  - Returns `exists: false` when `sync-manifest.json` does not yet exist.
  - Reads `sync-manifest.json`, loads each `blobs/<sync_content_hash>`, and when `material_content_sha256` + `hydrate_materials_dir` are present and `blobs/<sha>.bin` exists, hydrates via `crate::rag::storage::save_material_file` and populates `material_file_path`.
- Implement `gc_orphan_blobs_impl`: reads `sync-manifest.json`, collects the referenced set (`item.sync_content_hash` + `item.material_content_sha256.map(|s| format!("{s}.bin"))`), iterates `blobs/` and deletes unreferenced files (ignoring `.tmp` probes).
- Expose `#[tauri::command]` wrappers (`sync_local_folder_pull`, `sync_local_folder_push`, `sync_local_folder_gc_blobs`, `sync_delete_material_file`) and register all 4 in `app/src-tauri/src/lib.rs`.

- [ ] **Step 4: Run Rust tests to verify they pass**

Run: `cargo test --manifest-path app/src-tauri/Cargo.toml --lib sync::tests`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/sync/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(bc-07): implement atomic local_folder sync-manifest, content-addressed blobs, ETag Y-10, and orphan GC in Rust"
```

---

### Task 7: Implement `TauriLocalFolderSyncProvider`, Wire `CompositionRoot`, and Integrate Store Bidirectional Sync + `SyncedSettings`

**Files:**
- Create: `app/src/infrastructure/sync/TauriLocalFolderSyncProvider.ts`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:35-70`, `631-798`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:319-378`, `1374-1425`, `1586-1595`
- Test: `app/src/infrastructure/sync/__tests__/TauriLocalFolderSyncProvider.test.ts`
- Test: `app/src/application/sync/__tests__/SyncUseCases.test.ts`

**Interfaces:**
- Consumes: `ICloudSyncProviderPort`, `SyncManifestRemotePackage` (Task 4); `SyncConnectionStoragePort` (`SyncProviderRegistry.ts`); Tauri commands `sync_local_folder_pull`, `sync_local_folder_push`, `sync_local_folder_gc_blobs`, `sync_delete_material_file` (Task 6)
- Produces:
  - `export class TauriLocalFolderSyncProvider implements ICloudSyncProviderPort`:
    - Constructor: `(resolveFolderPath: () => string | null, invokeFn?: TauriInvokeFn)`
    - Implements `pullLatestPackage`, `pushPackage`, `pullManifestPackage`, `pushManifestPackage`, and `gcOrphanBlobs()`
    - Throws typed error when `resolveFolderPath()` is null/empty; surfaces `MANIFEST_ETAG_CONFLICT` so `SyncApplicationService.syncBidirectional` retries pull-merge-push up to 3 times per `Y-10`!
  - `export class TauriMaterialFileCleanupAdapter implements IMaterialFileCleanupPort`
  - `createProductionCompositionRoot` wires `TauriLocalFolderSyncProvider` + `TauriMaterialFileCleanupAdapter` whenever `isTauriRuntime()` is true (unless overridden in `options`), replacing `FakeCloudSyncProvider`.

- [ ] **Step 1: Write failing unit & integration tests for `TauriLocalFolderSyncProvider` and `Y-10` ETag retry**

Create `app/src/infrastructure/sync/__tests__/TauriLocalFolderSyncProvider.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { TauriLocalFolderSyncProvider } from '../TauriLocalFolderSyncProvider';

describe('TauriLocalFolderSyncProvider (Issue #68)', () => {
  it('invokes sync_local_folder_pull and sync_local_folder_push with configured folder path and expectedEtag', async () => {
    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce({
        exists: true,
        etag: 'etag-1',
        deviceId: 'dev-remote',
        items: [
          {
            entityType: 'synced_settings',
            entityId: 'synced_settings',
            syncRevision: '01700000002000-0000-dev-remote',
            syncBaseRevision: null,
            syncContentHash: 'a'.repeat(64),
            payloadJson: '{"id":"synced_settings","global_ai_model_id":"gemini-2.5-pro"}',
          },
        ],
        tombstones: [],
      })
      .mockResolvedValueOnce({
        etag: 'etag-2',
        blobsWritten: 1,
        itemsCount: 1,
        tombstonesCount: 0,
      });

    const provider = new TauriLocalFolderSyncProvider(() => 'C:\\SyncStudyApp', invokeMock);
    const pulled = await provider.pullManifestPackage('dev-local');
    expect(pulled?.etag).toBe('etag-1');
    expect(pulled?.items[0].entityType).toBe('synced_settings');

    const pushed = await provider.pushManifestPackage({
      deviceId: 'dev-local',
      expectedEtag: 'etag-1',
      items: pulled!.items,
      tombstones: [],
    });
    expect(pushed.etag).toBe('etag-2');
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'sync_local_folder_push', {
      request: expect.objectContaining({
        folderPath: 'C:\\SyncStudyApp',
        expectedEtag: 'etag-1',
      }),
    });
  });

  it('rejects cleanly when no local_folder path is connected', async () => {
    const provider = new TauriLocalFolderSyncProvider(() => null, vi.fn());
    await expect(provider.pullManifestPackage('dev-local')).rejects.toThrow(/pasta/i);
  });
});
```

Add an end-to-end `Y-10` retry test in `app/src/application/sync/__tests__/SyncUseCases.test.ts` verifying that when `pushManifestPackage` throws `MANIFEST_ETAG_CONFLICT` once, `syncBidirectional` re-pulls, re-reconciles, and succeeds on the retry with the updated `etag` (failing cleanly and emitting `SyncFailedNotice` if conflict persists beyond 3 retries).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir app test -- src/infrastructure/sync/__tests__/TauriLocalFolderSyncProvider.test.ts src/application/sync/__tests__/SyncUseCases.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `TauriLocalFolderSyncProvider.ts` and wire `CompositionRoot.ts` + `createSupportingFlowsStore.ts`**

- Create `app/src/infrastructure/sync/TauriLocalFolderSyncProvider.ts` implementing `TauriLocalFolderSyncProvider` and `TauriMaterialFileCleanupAdapter`.
- In `app/src/application/sync/SyncUseCases.ts`: ensure `syncBidirectional` retries pull-reconcile-push up to `MAX_ETAG_RETRIES = 3` when `pushManifestPackage` rejects with `MANIFEST_ETAG_CONFLICT`, and runs `gcOrphanBlobs?.()` after a clean push.
- In `app/src/infrastructure/composition/CompositionRoot.ts`:
  - In `createProductionCompositionRoot`, construct `BrowserSyncConnectionStorage` to resolve the active `local_folder` `targetLabel` and pass `new TauriLocalFolderSyncProvider(...)` as the default `cloudSyncProvider` when `isTauriRuntime` is true (keeping `FakeCloudSyncProvider` only when `!isTauriRuntime` or explicitly injected); pass `TauriMaterialFileCleanupAdapter` into `LifecycleApplicationService` and `SyncApplicationService`.
- In `app/src/presentation/stores/createSupportingFlowsStore.ts`:
  - Include `synced_settings` (loaded from `root.syncedSettingsRepo?.findById('synced_settings')`) in `loadRealLocalSyncItems`.
  - When `setGlobalAiModel` updates `globalAiModel`, also persist it to `root.syncedSettingsRepo` (if present, advancing HLC `SyncMetadata` inside `root.uow.execute`) so `globalAiModelId` participates in `BC-07` sync rather than living exclusively in `localStorage`.
  - In `pullAndReconcile` store action, invoke `syncBidirectional` when available (falling back to `pullAndReconcile` on partial mocks/spies so existing tests like `SyncUseCases.test.ts` continue passing with zero regressions).

- [ ] **Step 4: Run full verification suite (Vitest + TypeScript build + Rust Cargo tests + Docs Auditor)**

Run:
- `pnpm --dir app test`
- `pnpm --dir app build`
- `cargo test --manifest-path app/src-tauri/Cargo.toml`
- `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
Expected: ALL PASS with zero errors and zero regressions.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/sync/TauriLocalFolderSyncProvider.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/infrastructure/sync/__tests__/TauriLocalFolderSyncProvider.test.ts app/src/application/sync/__tests__/SyncUseCases.test.ts
git commit -m "feat(bc-07): wire TauriLocalFolderSyncProvider into CompositionRoot and store with ETag Y-10 retry"
```
