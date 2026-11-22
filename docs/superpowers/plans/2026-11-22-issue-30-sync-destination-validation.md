# Issue #30 — Validação de Destino na Sincronização Multi-Dispositivo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Impedir que o usuário conecte a sincronização com um destino vazio, apenas espaços, igual ao rótulo do provedor ou apontando para um diretório inexistente/sem permissão de escrita em `local_folder`, validando UI, store, armazenamento persistido e filesystem nativo via Tauri/Rust.

**Architecture:** Hoje `createSupportingFlowsStore.ts:793` substitui um `targetLabel` vazio por `descriptor.label`, `App.tsx:1329` não verifica `syncTargetInput.trim()`, `sanitizeSyncConnectionState` (`SyncProviderRegistry.ts:65-85`) aceita `connected: true` com `targetLabel: null`, e não existe verificação de diretório no backend Rust. Adicionaremos um comando Tauri `sync_validate_local_folder` em `app/src-tauri/src/sync/mod.rs`, uma porta injetável `ISyncTargetValidatorPort` (`TauriSyncTargetValidator.ts`) no frontend que delega ao Rust apenas em runtime Tauri (preservando execução pura em browser/Vitest), tornaremos `connectSyncProvider` assíncrono (`Promise<void>`) com estado `connecting`, e aplicaremos validação acessível WCAG 3.3.1 em `SyncTargetField` e no formulário de `App.tsx`.

**Tech Stack:** Rust/Tauri 2 (`std::fs`, `std::path::Path`), TypeScript (Strict Mode), React 19, Zustand, Vitest (`renderToStaticMarkup`), Cargo tests.

**Spec:** GitHub Issue #30 (`[BUG]: Sincronização permite conectar com destino vazio ou inválido`), `AGENTS.md` (Guardrails 1, 5), `docs/StudyApp/architecture/arquitetura-sincronizacao.md` (`RF-142`, `Y-12`), `docs/StudyApp/modeling/usecases/sincronizacao.md` (`UC-62`).

## Global Constraints

- `app/src/domain/` permanece inalterado e puro (`Guardrail 1`); toda validação de I/O de diretório reside em Rust (`src-tauri/src/sync/`) e infraestrutura (`app/src/infrastructure/sync/`).
- Nenhuma credencial ou token pode ser persistido em `localStorage` ou logs (`Y-02`, `RN-07`).
- Acessibilidade WCAG 3.3.1 e compatibilidade com os 3 temas de `tokens.css`: campo obrigatório com `required`, `aria-required="true"`, `aria-invalid`, e mensagem `role="alert"`.
- Compatibilidade com testes existentes: `SyncProviderRegistry.test.ts:90`, `challenger-m5-composition-and-stores.test.ts:137`, `composition-root-e2e.test.ts:134` e `SupportingFlowsStore.test.ts:19,48,54` hoje chamam `connectSyncProvider` sincronamente (e 3 passam rótulos não-caminho em memória); todos os 4 testes serão atualizados para `await connectSyncProvider(...)`, enquanto o validator padrão fora do Tauri valida sintaxe não vazia/não placeholder sem tocar no disco.

## Review Focus

1. **Destino vazio (`''`) ou composto apenas por espaços (`'   '`):** `connectSyncProvider` DEVE lançar erro, definir `syncStatus: 'error'`, preencher `syncError`, manter `syncConnection.connected === false` e não gravar nada em `syncConnectionStorage`. (Testado nas Tasks 2 e 3.)
2. **Diretório inexistente, arquivo comum no lugar de diretório, ou pasta sem permissão de escrita em `local_folder`:** O comando Rust `sync_validate_local_folder` (e o `ISyncTargetValidatorPort` mockado no Vitest) DEVE retornar `{ valid: false, reason }` sem deixar arquivos temporários de teste para trás; o store DEVE rejeitar a conexão e manter `connected: false`. (Testado nas Tasks 1, 2 e 3.)
3. **Conexão corrompida ou legada salva em `localStorage` (`targetLabel: null`, `''`, `'   '` ou igual a `descriptor.label`):** `sanitizeSyncConnectionState` em `SyncProviderRegistry.ts` DEVE invalidar a conexão retornando `DISCONNECTED_SYNC_STATE`, e `createSupportingFlowsStore` deve expor aviso claro ao usuário na carga. (Testado nas Tasks 2 e 3.)
4. **Botão "Conectar" e submissão via teclado (`Enter`) com campo vazio em `App.tsx`:** Botão fica `disabled` quando `syncTargetInput.trim().length === 0`; caso o formulário seja submetido via script/Enter mesmo assim, `SyncTargetField` marca `aria-invalid="true"` e renderiza mensagem `role="alert"` (`"Informe a pasta ou conta de destino"`). (Testado na Task 4.)
5. **`pullAndReconcile` acionado com estado corrompido em runtime:** Mesmo se chamado diretamente quando `syncConnection.targetLabel` estiver vazio/inválido, `pullAndReconcile` DEVE falhar cedo com `syncStatus: 'error'` antes de chamar `root.syncApp.pullAndReconcile`. (Testado na Task 3.)

---

### Task 1: Comando Rust `sync_validate_local_folder` (TDD)

**Files:**
- Create: `app/src-tauri/src/sync/mod.rs`
- Modify: `app/src-tauri/src/lib.rs:1-4,89-109` (exportar `pub mod sync;` e registrar `sync::sync_validate_local_folder` em `invoke_handler`)

**Interfaces:**
- Consumes: `std::path::Path`, `std::fs`, `uuid::Uuid` (já presente no `Cargo.toml` para testes/IDs).
- Produces em `app/src-tauri/src/sync/mod.rs`:
  ```rust
  #[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
  #[serde(rename_all = "camelCase")]
  pub struct SyncFolderValidationResult {
      pub valid: bool,
      pub normalized_path: Option<String>,
      pub reason: Option<String>,
  }

  #[tauri::command]
  pub fn sync_validate_local_folder(path: String) -> SyncFolderValidationResult
  ```

- [ ] **Step 1: Escrever módulo com testes unitários Cargo em `app/src-tauri/src/sync/mod.rs`**

Incluir módulo `#[cfg(test)] mod tests` cobrindo:
1. `""` e `"   "` -> `valid == false` com mensagem em PT-BR indicando pasta obrigatória.
2. Caminho inexistente em `std::env::temp_dir()` -> `valid == false` com mensagem indicando que o diretório não existe.
3. Caminho apontando para um arquivo (não diretório) -> `valid == false`.
4. Diretório temporário válido e gravável -> `valid == true`, `normalized_path: Some(...)`, `reason: None`, e nenhum arquivo `.studyapp-write-probe-*` remanescente no diretório.

- [ ] **Step 2: Registrar módulo e rodar `cargo test` para confirmar execução**

Adicionar `pub mod sync;` e `sync::sync_validate_local_folder` em `app/src-tauri/src/lib.rs`. Se implementar primeiro os testes antes do corpo de `validate_local_folder_impl`, rodar primeiro para confirmar falha e depois implementar.
Run: `cd app/src-tauri && cargo test sync::tests`
Expected: FAIL inicialmente antes da implementação; PASS após implementar.

- [ ] **Step 3: Implementar `validate_local_folder_impl` e `sync_validate_local_folder`**

Verificar: `trimmed.is_empty()` -> inválido; `Path::new(trimmed)` existe (`exists()`); `is_dir()`; tentativa de criar arquivo temporário `.studyapp-write-probe-<uuid>` via `OpenOptions::new().write(true).create_new(true)` e removê-lo imediatamente com `std::fs::remove_file` para comprovar permissão de escrita real (retornando erro amigável em PT-BR caso `Err`).

- [ ] **Step 4: Rodar suíte completa Cargo**

Run: `cd app/src-tauri && cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src-tauri/src/sync/mod.rs app/src-tauri/src/lib.rs
git commit -m "feat(rust/sync): add sync_validate_local_folder command verifying directory existence and writability (#30)"
```

---

### Task 2: `TauriSyncTargetValidator` e Higienização em `SyncProviderRegistry` (TDD)

**Files:**
- Create: `app/src/infrastructure/sync/TauriSyncTargetValidator.ts`
- Modify: `app/src/infrastructure/sync/SyncProviderRegistry.ts:65-85`
- Test: `app/src/infrastructure/sync/__tests__/SyncTargetValidation.test.ts` (Create)

**Interfaces:**
- Consumes: `SyncProviderId`, `SYNC_PROVIDERS`, `getSyncProviderDescriptor`, `detectTauriRuntime` (`TauriFolderPicker.ts:27-32`).
- Produces:
  - Em `SyncProviderRegistry.ts`:
    - `export function isValidSyncTargetLabel(providerId: SyncProviderId, targetLabel: unknown): boolean` (rejeita vazio, whitespace e qualquer `label` exato de `SYNC_PROVIDERS`)
    - `export interface SanitizedSyncConnectionResult { state: SyncConnectionState; hadInvalidPersistedConnection: boolean }` e `sanitizeSyncConnectionState` garantindo que `connected === true` exija `isValidSyncTargetLabel(providerId, targetLabel) === true`.
  - Em `TauriSyncTargetValidator.ts`:
    ```ts
    export interface SyncTargetValidationResult {
      readonly valid: boolean;
      readonly normalizedTarget?: string;
      readonly reason?: string;
    }

    export interface ISyncTargetValidatorPort {
      validate(providerId: SyncProviderId, targetLabel: string): Promise<SyncTargetValidationResult>;
    }

    export class TauriSyncTargetValidator implements ISyncTargetValidatorPort {
      constructor(deps?: {
        isTauri?: () => boolean;
        invokeFn?: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;
      });
      public async validate(providerId: SyncProviderId, targetLabel: string): Promise<SyncTargetValidationResult>;
    }
    ```

- [ ] **Step 1: Escrever testes falhando em `SyncTargetValidation.test.ts`**

Cobrir:
1. `BrowserSyncConnectionStorage.load()` com JSON `{ providerId: 'local_folder', connected: true, targetLabel: '' }` ou `targetLabel: null` ou `targetLabel: 'Pasta Sincronizada Local (Drive / OneDrive / Dropbox / Syncthing)'` retorna `DISCONNECTED_SYNC_STATE` (`connected: false`, `targetLabel: null`).
2. `TauriSyncTargetValidator` em modo não-Tauri (`isTauri: () => false`): rejeita `''`, `'   '` e `descriptor.label`; aceita caminho não vazio válido retornando `{ valid: true, normalizedTarget }`.
3. `TauriSyncTargetValidator` em modo Tauri (`isTauri: () => true`): invoca `'sync_validate_local_folder'` com `{ path }` e retorna `{ valid: false, reason }` quando o backend rejeita pasta inexistente/somente leitura, ou `{ valid: true, normalizedTarget }` quando válida.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/infrastructure/sync/__tests__/SyncTargetValidation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `TauriSyncTargetValidator.ts` e atualizar `SyncProviderRegistry.ts`**

Atualizar `sanitizeSyncConnectionState` para exigir `isValidSyncTargetLabel(providerId, targetLabel)` ao manter `connected: true` (e limpar o `localStorage` quando detectar registro inválido em `BrowserSyncConnectionStorage.load()`).

- [ ] **Step 4: Rodar testes de sync**

Run: `cd app && pnpm test src/infrastructure/sync/__tests__/SyncTargetValidation.test.ts src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`
Expected: PASS (ou ajustar `SyncProviderRegistry.test.ts` na Task 3 quando `connectSyncProvider` virar `async`).

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/sync/TauriSyncTargetValidator.ts app/src/infrastructure/sync/SyncProviderRegistry.ts app/src/infrastructure/sync/__tests__/SyncTargetValidation.test.ts
git commit -m "feat(sync): add TauriSyncTargetValidator and sanitize invalid persisted sync targets (#30)"
```

---

### Task 3: Validação Assíncrona no Store (`createSupportingFlowsStore`) e Migração dos Callers (TDD)

**Files:**
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:169-182,222-235,772-860`
- Modify (chamadas `await connectSyncProvider`):
  - `app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts:33,79,90`
  - `app/src/presentation/stores/SupportingFlowsStore.test.ts:19,48,54`
  - `app/src/tests/challenger-m5-composition-and-stores.test.ts:137`
  - `app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts:134`
- Test: `app/src/presentation/stores/__tests__/SyncConnectionValidation.test.ts` (Create)

**Interfaces:**
- Consumes: `ISyncTargetValidatorPort`, `TauriSyncTargetValidator`, `SyncConnectionStoragePort`.
- Produces on `SupportingFlowsState`:
  - `isConnectingSync: boolean` (ou inclusão de `'connecting'` em `syncStatus: 'idle' | 'connecting' | 'syncing' | 'conflict_detected' | 'error'`)
  - `connectSyncProvider: (providerId: SyncProviderId, targetLabel?: string) => Promise<void>`

- [ ] **Step 1: Escrever testes falhando em `SyncConnectionValidation.test.ts`**

Cobrir:
1. `connectSyncProvider('local_folder', '')` e `connectSyncProvider('local_folder', '   ')` rejeitam com erro claro em PT-BR, mantêm `syncConnection.connected === false`, `syncStatus === 'error'`, preenchem `syncError`, e `storage.load().connected === false`.
2. `connectSyncProvider('local_folder', descriptor.label)` rejeita (fallback removido).
3. `connectSyncProvider('local_folder', '/pasta/inexistente')` com `ISyncTargetValidatorPort` mockado retornando `{ valid: false, reason: 'A pasta informada não existe.' }` rejeita, define `syncError: 'A pasta informada não existe.'` e não persiste.
4. `pullAndReconcile` falha com erro claro quando `syncConnection.targetLabel` estiver vazio/inválido.
5. Ao inicializar o store com storage contendo conexão inválida (ex.: `connected: true, targetLabel: ''`), `syncConnection.connected` volta para `false` e `syncError` exibe aviso informativo para o usuário reconectar.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/stores/__tests__/SyncConnectionValidation.test.ts`
Expected: FAIL (`connectSyncProvider` ainda conecta com `descriptor.label`).

- [ ] **Step 3: Atualizar `createSupportingFlowsStore.ts` e converter os 4 testes existentes para `await`**

- Adicionar 5º parâmetro opcional `syncTargetValidator: ISyncTargetValidatorPort = new TauriSyncTargetValidator()` em `createSupportingFlowsStore`.
- Remover `|| descriptor.label` (`L793`); validar `targetLabel` não vazio e chamar `await syncTargetValidator.validate(providerId, trimmedTarget)`; enquanto aguarda, `syncStatus: 'connecting'`, `isSyncing: true` (ou `isConnectingSync: true`). Em falha, setar `syncStatus: 'error'`, `syncError`, `connected: false` (não salvar no storage) e lançar `Error`.
- Na reidratação (`L231-234`), se o storage bruto tinha conexão marcada como `connected` mas falhou na higienização, limpar storage e setar aviso em `syncError`.
- Em `pullAndReconcile` (`L820-832`), exigir também `isValidSyncTargetLabel(currentConnection.providerId, currentConnection.targetLabel)`.
- Atualizar os 4 arquivos de teste listados para usar `await store.getState().connectSyncProvider(...)` (e `await expect(store.getState().connectSyncProvider('google_drive', 'Conta Google')).rejects.toThrow(...)` em `SyncProviderRegistry.test.ts:79`).

- [ ] **Step 4: Rodar testes de sync e integração**

Run: `cd app && pnpm test src/presentation/stores/__tests__/SyncConnectionValidation.test.ts src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts src/presentation/stores/SupportingFlowsStore.test.ts src/tests/challenger-m5-composition-and-stores.test.ts src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/stores/__tests__/SyncConnectionValidation.test.ts app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts app/src/presentation/stores/SupportingFlowsStore.test.ts app/src/tests/challenger-m5-composition-and-stores.test.ts app/src/infrastructure/composition/__tests__/composition-root-e2e.test.ts
git commit -m "fix(sync/store): reject empty/invalid sync destinations and validate folders asynchronously (#30)"
```

---

### Task 4: Validação Acessível WCAG 3.3.1 na UI (`SyncTargetField` e `App.tsx`) (TDD)

**Files:**
- Modify: `app/src/App.tsx:57-127,348-355,1268-1380`
- Test: `app/src/presentation/__tests__/SyncTargetValidationUi.test.ts` (Create)

**Interfaces:**
- Consumes: `supportingStore.connectSyncProvider` (async), `syncTargetInput`, `syncError`, `syncStatus`.
- Produces:
  - `SyncTargetFieldProps`: adiciona `required?: boolean`, `invalid?: boolean`, `errorMessage?: string | null` (renderizando `required`, `aria-required="true"`, `aria-invalid={invalid || undefined}`, `aria-describedby` e `<p role="alert">`).
  - `App.tsx`: botão `"Conectar"` com `disabled={!selectedSyncDescriptor?.available || isSyncing || syncTargetInput.trim().length === 0}`, `handleConnectSyncProvider` async validando antes de chamar `await supportingStore.getState().connectSyncProvider(...)` (exibindo `"Informe a pasta ou conta de destino"` se vazio), e `role="alert"` no `<p>` de `syncError` (`L1375-1379`).

- [ ] **Step 1: Escrever testes falhando em `SyncTargetValidationUi.test.ts`**

Usando `renderToStaticMarkup`:
1. Renderizando `App` em `initialSection="sync_settings"` sem conexão salva: `<input id="sync-target-input"` possui `required=""` / `aria-required="true"`, e o botão `"Conectar"` possui `disabled=""`.
2. Renderizando `SyncTargetField` com `value="C:\\Users\\Estudo\\Sync"` sem erro: não possui `aria-invalid="true"`.
3. Renderizando `SyncTargetField` com `invalid={true}` e `errorMessage="Informe a pasta ou conta de destino"`: possui `aria-invalid="true"` e `role="alert"` com o texto `"Informe a pasta ou conta de destino"`.
4. Renderizando `SyncTargetField` não-`local_folder`: também recebe `required`, `aria-required="true"` e `aria-invalid`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/__tests__/SyncTargetValidationUi.test.ts`
Expected: FAIL (`required` e `disabled` ausentes).

- [ ] **Step 3: Atualizar `SyncTargetField` e formulário em `App.tsx`**

Implementar validação acessível e feedback de estado `'connecting'` (`"Validando..."`) no botão `"Conectar"`.

- [ ] **Step 4: Rodar testes de UI de sync e suíte completa**

Run:
- `cd app && pnpm test src/presentation/__tests__/SyncTargetValidationUi.test.ts src/presentation/__tests__/SyncFolderPickerUi.test.ts`
- `cd app && pnpm test`
- `cd app/src-tauri && cargo test`
Expected: PASS em ambos os runners.

- [ ] **Step 5: Commit**

```bash
git add app/src/App.tsx app/src/presentation/__tests__/SyncTargetValidationUi.test.ts
git commit -m "fix(ui/sync): enforce required target validation and WCAG 3.3.1 feedback on connect (#30)"
```
