# Issue #18 — Native Folder Picker for Multi-Provider Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace manual folder-path typing on the **Sincronização Multi-Dispositivo (E2EE)** card with an OS-native folder picker dialog when the `local_folder` provider is selected, while keeping graceful fallback for non-Tauri browser/test runtimes and OAuth/WebDAV providers.

**Architecture:** Install the official Tauri v2 dialog plugin (`tauri-plugin-dialog = "2"` in Rust + `@tauri-apps/plugin-dialog` in frontend + `"dialog:allow-open"` in `capabilities/default.json`). Encapsulate OS folder picking behind a clean infrastructure adapter `IFolderPickerPort` (`TauriFolderPicker` with runtime detection + injectable `openFn` for pure Vitest testing). In `App.tsx`, when `selectedSyncProvider === 'local_folder'`, display a clickable folder selector control (`Selecionar Pasta`) that opens the native directory chooser and populates `syncTargetInput` (while keeping the field readable/editable as a fallback when running outside Tauri).

**Tech Stack:** Tauri 2 (`tauri-plugin-dialog`, `@tauri-apps/plugin-dialog`), React, TypeScript (Strict Mode), Vitest, Cargo Test.

**Spec:** GitHub Issue #18 (`[FEATURE]: Substituir input de texto por seletor nativo de pastas na Sincronização`), `AGENTS.md` (Guardrail 1, 5 — no secrets in `SyncConnectionStoragePort`).

## Global Constraints

- Installing `@tauri-apps/plugin-dialog` with `pnpm add` on Windows MUST run with `BypassSandbox: true`; Cargo dependency fetch (`cargo check` / `cargo test`) may need network once to populate Cargo cache, after which `cargo test --lib --offline` and `cargo test --test dependency_tree_check --offline` MUST pass.
- NEVER store credentials/tokens in `SyncConnectionStoragePort` (only non-sensitive folder path / label — Guardrail 5).
- Domain layer (`app/src/domain/`) MUST NOT import `@tauri-apps/plugin-dialog` (Guardrail 1).
- `dependency_tree_check` MUST continue passing (`dotenvy` excluded from default feature tree).

## Review Focus

1. **User cancels native folder dialog**: `open({ directory: true, multiple: false })` returns `null`; the UI MUST preserve the previously chosen path (do not clear it or throw an error).
2. **Non-`local_folder` providers (`google_drive`, `webdav`)**: The native folder picker button MUST only appear/activate for `local_folder`; other providers retain their normal text input for account/URL.
3. **Already connected state**: When `syncConnection.connected` is `true` or `isSyncing` is `true`, the folder picker button and input MUST be disabled so the user must disconnect before changing sync target.
4. **Non-Tauri browser runtime (e.g., Vite dev in browser / Vitest)**: `TauriFolderPicker.isSupported()` returns `false`, gracefully falling back to editable text input with a subtle hint instead of throwing an unhandled IPC error.
5. **Array return type guard**: Even with `multiple: false`, `@tauri-apps/plugin-dialog` types `open()` as `string | string[] | null`; the adapter MUST safely handle `Array.isArray(result) ? result[0] ?? null : result`.

---

### Task 1: Add Official `tauri-plugin-dialog` to Tauri Backend & Capabilities

**Files:**
- Modify: `app/src-tauri/Cargo.toml` (add `tauri-plugin-dialog = "2"`)
- Modify: `app/src-tauri/src/lib.rs:50-88` (register `.plugin(tauri_plugin_dialog::init())`)
- Modify: `app/src-tauri/capabilities/default.json` (add `"dialog:allow-open"`)
- Modify: `app/package.json` (add `@tauri-apps/plugin-dialog` via `pnpm add`)

**Interfaces:**
- Produces: Tauri desktop capability `"dialog:allow-open"` and registered `tauri_plugin_dialog` plugin available to frontend `@tauri-apps/plugin-dialog`.

- [ ] **Step 1: Add `@tauri-apps/plugin-dialog` frontend package and `tauri-plugin-dialog = "2"` Rust dependency**

1. Run `pnpm add @tauri-apps/plugin-dialog` inside `app/` (`BypassSandbox: true` on Windows).
2. Add `tauri-plugin-dialog = "2"` under `[dependencies]` in `app/src-tauri/Cargo.toml`.
3. Register `.plugin(tauri_plugin_dialog::init())` on the `tauri::Builder::default()` chain in `app/src-tauri/src/lib.rs`.
4. Add `"dialog:allow-open"` to `permissions` in `app/src-tauri/capabilities/default.json`.

- [ ] **Step 2: Verify Rust build and `dependency_tree_check`**

Run: `cd app/src-tauri && cargo test --lib && cargo test --test dependency_tree_check`
Expected: PASS (compiles with `tauri-plugin-dialog` and `dependency_tree_check` stays green; subsequent `--offline` runs also pass).

- [ ] **Step 3: Commit**

```bash
git add app/package.json app/pnpm-lock.yaml app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock app/src-tauri/src/lib.rs app/src-tauri/capabilities/default.json
git commit -m "chore(tauri): register official tauri-plugin-dialog for native folder selection (#18)"
```

---

### Task 2: Create `TauriFolderPicker` Infrastructure Adapter (TDD)

**Files:**
- Create: `app/src/infrastructure/sync/TauriFolderPicker.ts`
- Test: `app/src/infrastructure/sync/__tests__/TauriFolderPicker.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface IFolderPickerPort {
    isSupported(): boolean;
    pickDirectory(options?: { title?: string; defaultPath?: string }): Promise<string | null>;
  }
  export class TauriFolderPicker implements IFolderPickerPort { ... }
  ```

- [ ] **Step 1: Write failing unit tests in `app/src/infrastructure/sync/__tests__/TauriFolderPicker.test.ts`**

Test cases:
1. `returns selected directory path when Tauri dialog resolves a string` (asserts `openFn` called with `{ directory: true, multiple: false, title, defaultPath }`).
2. `returns first entry when dialog resolves an array of paths`.
3. `returns null cleanly when user cancels dialog (resolves null)`.
4. `isSupported() returns false outside Tauri runtime and pickDirectory returns null without calling dialog`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/infrastructure/sync/__tests__/TauriFolderPicker.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `TauriFolderPicker` in `app/src/infrastructure/sync/TauriFolderPicker.ts`**

- Detect Tauri runtime using `typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)` (injectable via constructor `{ isTauri?, openFn? }`).
- Lazy-import `@tauri-apps/plugin-dialog` when `openFn` is not injected.
- Normalize `string | string[] | null` return value cleanly.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm test src/infrastructure/sync/__tests__/TauriFolderPicker.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/sync/TauriFolderPicker.ts app/src/infrastructure/sync/__tests__/TauriFolderPicker.test.ts
git commit -m "feat(sync): add TauriFolderPicker adapter with safe runtime fallback (#18)"
```

---

### Task 3: Integrate Native Folder Picker into Sync Settings UI (`App.tsx`)

**Files:**
- Modify: `app/src/App.tsx:1034-1049` (and add handler `handlePickSyncFolder` + optional `folderPicker` prop or default `new TauriFolderPicker()`)
- Test: `app/src/presentation/__tests__/SyncFolderPickerUi.test.ts` (Create — using `react-dom/server` `renderToStaticMarkup` + pure helper tests matching project Vitest Node environment)

**Interfaces:**
- Consumes: `TauriFolderPicker` (`IFolderPickerPort`) from Task 2.
- Produces: Exported helper `pickSyncFolderPath(picker, currentPath)` and clickable folder selection UI in `sync_settings` when `selectedSyncProvider === 'local_folder'`.

- [ ] **Step 1: Write failing test in `app/src/presentation/__tests__/SyncFolderPickerUi.test.ts`**

Verify using `renderToStaticMarkup` and pure unit calls:
1. `pickSyncFolderPath` returns the selected folder path when `picker.pickDirectory()` resolves a non-empty string.
2. `pickSyncFolderPath` preserves `currentPath` untouched when `picker.pickDirectory()` resolves `null` (user canceled).
3. `App.tsx` renders `Selecionar Pasta` button for `local_folder` (verified via static source / `renderToStaticMarkup` of the extracted sync target field component or `App`).
4. For `google_drive`, the folder picker button is not rendered.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/__tests__/SyncFolderPickerUi.test.ts`
Expected: FAIL.

- [ ] **Step 3: Wire `TauriFolderPicker` into `App.tsx`**

In `app/src/App.tsx`:
- Instantiate a stable `folderPicker` (`useMemo(() => new TauriFolderPicker(), [])` or accept optional `folderPicker?: IFolderPickerPort` prop on `App` for testability).
- Add `handlePickSyncFolder` async handler:
  - Calls `folderPicker.pickDirectory({ title: 'Selecionar pasta de sincronização do StudyApp', defaultPath: syncTargetInput || undefined })`.
  - If a non-empty string is returned, calls `setSyncTargetInput(picked)` and clears `syncError` if any.
  - On unexpected error, surfaces a clean Portuguese message.
- In the **Destino / Conta** block (`lines 1034-1049`):
  - When `selectedSyncProvider === 'local_folder'`:
    - Render input + **"Selecionar Pasta"** button side-by-side (`flex gap-2`).
    - When `folderPicker.isSupported()` and `!syncConnection.connected && !isSyncing`, clicking the input OR the button opens the native folder dialog (`readOnly` optional only if we still allow manual fallback when `!isSupported()`; even better: allow clicking the input to open the picker when empty or clicking the **"Selecionar Pasta"** button anytime so power users can also paste a path if needed, while clicking the input when empty opens the native folder picker directly!).
  - When `selectedSyncProvider !== 'local_folder'`, keep the standard text input untouched.

- [ ] **Step 4: Run full Vitest suite**

Run: `cd app && pnpm test`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/App.tsx app/src/presentation/__tests__/SyncFolderPickerUi.test.tsx
git commit -m "feat(ui): integrate native OS folder picker in Sync Settings (#18)"
```
