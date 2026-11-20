# Issue #10: Persistência da Chave de API no Cofre Nativo do SO (`keyring`) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o `InMemorySecretVault` em produção por um `OsKeyringSecretVault` usando a crate `keyring` (Gerenciador de Credenciais do Windows / Keychain macOS / Secret Service Linux) e hidratar `hasConfiguredAiKey` automaticamente na inicialização do frontend.

**Architecture:** Adicionar a crate `keyring = "3"` (com features nativas por target OS) em `app/src-tauri/Cargo.toml`. Criar `OsKeyringSecretVault` em `app/src-tauri/src/security/mod.rs` implementando o trait existente `SecretVault` (service name `com.studyapp.desktop`), mantendo `InMemorySecretVault` exclusivamente para testes unitários isolados. Em `lib.rs`, injetar `OsKeyringSecretVault` no Tauri state. No frontend (`createSupportingFlowsStore.ts` + `App.tsx`), adicionar ação `hydrateCredentialStatus()` chamada no boot para consultar `credentialVault.hasConfiguredCredential(CredentialVaultRef.forGemini())` e exibir imediatamente que a chave está configurada ao reabrir o app.

**Tech Stack:** Rust (`keyring` v3), Tauri 2, TypeScript, React, Zustand, Cargo Test, Vitest.

**Spec:** `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`, `AGENTS.md` (Guardrail 5 — `RN-07`, `SEC-01`), GitHub Issue `#10`.

## Global Constraints

- **Guardrail 5 (`RN-07` / `SEC-01`):** A chave de API NUNCA pode ser salva em SQLite, em `localStorage`, em arquivos `.json` ou impressa em logs.
- Todos os erros retornados pelo `keyring` devem passar por `SensitiveContentRedactor::redact(...)` antes de retornar via IPC.
- O comando `vault_has_secret` deve retornar `Ok(false)` (e nunca erro) quando `keyring::Error::NoEntry` ocorrer.
- O teste `app/src-tauri/tests/dependency_tree_check.rs` (`production_dependency_tree_excludes_dotenvy`) deve continuar passando após adicionar `keyring`.
- **Atomic commits:** Commits pequenos e atômicos com testes passando.

## Review Focus

- `keyring::Error::NoEntry` em `get_secret` e `delete_secret`: tratar `NoEntry` como `Ok(None)` na leitura e `Ok(())` na deleção (operação idempotente).
- `hasConfiguredAiKey` no `App.tsx`: hoje inicia hardcoded como `false`; sem `hydrateCredentialStatus()` no boot, mesmo com o `keyring` persistindo a chave no Windows, a UI mostraria "Nenhuma chave configurada" ao reabrir o app!
- Comprimento/caracteres do `key` passado ao `keyring::Entry::new(service, key)` (ex.: `keychain://studyapp/gemini-api-key`): validar no Windows Credential Manager que a URI é aceita sem truncamento.
- Testes automatizados no CI/Windows: `OsKeyringSecretVault` pode ter testes de mapeamento de erro unitários e um teste de smoke/integração usando uma chave de teste isolada com limpeza garantida (`delete_secret`).
- Sanitização de erros: se o cofre do SO estiver bloqueado ou indisponível, retornar erro amigável sem vazar nenhum fragmento do segredo.

---

### Task 1: Implementar `OsKeyringSecretVault` no backend Rust (`src-tauri`)

**Files:**
- Modify: `app/src-tauri/Cargo.toml`
- Modify: `app/src-tauri/src/security/mod.rs`
- Modify: `app/src-tauri/src/lib.rs:50-54`
- Test: `app/src-tauri/src/security/mod.rs` (`#[cfg(test)]`)

**Interfaces:**
- Consumes: Trait `SecretVault`, `SensitiveContentRedactor`.
- Produces:
  ```rust
  pub struct OsKeyringSecretVault { service_name: String }
  impl OsKeyringSecretVault {
      pub fn new(service_name: impl Into<String>) -> Self;
      pub fn default_studyapp() -> Self; // service_name = "com.studyapp.desktop"
  }
  impl SecretVault for OsKeyringSecretVault { ... }
  ```

- [ ] **Step 1: Add `keyring` crate to `app/src-tauri/Cargo.toml`**

Adicionar dependência cross-platform em `Cargo.toml`:
```toml
keyring = { version = "3", features = ["windows-native", "apple-native", "sync-secret-service"] }
```
(Rodar `cargo fetch` fora do sandbox se necessário para atualizar `Cargo.lock`).

- [ ] **Step 2: Write failing unit tests for `OsKeyringSecretVault` error mapping and service config**

Adicionar testes em `app/src-tauri/src/security/mod.rs` verificando:
- `OsKeyringSecretVault::default_studyapp()` usa `service_name == "com.studyapp.desktop"`.
- Helper de mapeamento converte `keyring::Error::NoEntry` em `Ok(None)` para leitura e `Ok(())` para deleção.
- Mensagens de erro passam por `SensitiveContentRedactor::redact`.

- [ ] **Step 3: Implement `OsKeyringSecretVault` and wire in `lib.rs`**

- Implementar `OsKeyringSecretVault` em `app/src-tauri/src/security/mod.rs` usando `keyring::Entry::new(&self.service_name, key)`.
- Em `app/src-tauri/src/lib.rs` (linhas 50–51), substituir `InMemorySecretVault::new()` por `OsKeyringSecretVault::default_studyapp()`.

- [ ] **Step 4: Run Rust tests including dependency tree check**

Run: `cd app/src-tauri; cargo test --lib --offline; cargo test --test dependency_tree_check --offline`
Expected: PASS (todos os testes de biblioteca + `production_dependency_tree_excludes_dotenvy`).

- [ ] **Step 5: Commit**

```powershell
git add app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock app/src-tauri/src/security/mod.rs app/src-tauri/src/lib.rs
git commit -m "fix(security): persist BYOK credentials in OS native keyring (#10)"
```

---

### Task 2: Hidratar `hasConfiguredAiKey` na inicialização do frontend

**Files:**
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts`
- Modify: `app/src/App.tsx:75-83`
- Test: `app/src/infrastructure/security/__tests__/tauri-credential-vault.test.ts`

**Interfaces:**
- Consumes: `credentialVault.hasConfiguredCredential(CredentialVaultRef.forGemini())`.
- Produces: Método `hydrateCredentialStatus: (provider?: string) => Promise<boolean>` em `SupportingFlowsState`, invocado no `useEffect` de hidratação inicial em `App.tsx`.

- [ ] **Step 1: Write failing test for `hydrateCredentialStatus`**

Adicionar teste em `app/src/infrastructure/security/__tests__/tauri-credential-vault.test.ts` simulando um `credentialVault` que já possui uma chave salva antes da criação da store: chamar `store.getState().hydrateCredentialStatus()` deve atualizar `hasConfiguredAiKey` para `true`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/security/__tests__/tauri-credential-vault.test.ts`
Expected: FAIL porque `hydrateCredentialStatus` ainda não existe.

- [ ] **Step 3: Implement `hydrateCredentialStatus` in `createSupportingFlowsStore.ts` and call in `App.tsx`**

- Implementar `hydrateCredentialStatus` consultando `credentialVault.hasConfiguredCredential(vaultRef)` e atualizando `hasConfiguredAiKey`.
- Chamar `supportingStore.getState().hydrateCredentialStatus().catch(() => {});` no `useEffect` inicial de `App.tsx`.

- [ ] **Step 4: Run full frontend test suite**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/stores/createSupportingFlowsStore.ts app/src/App.tsx app/src/infrastructure/security/__tests__/tauri-credential-vault.test.ts
git commit -m "fix(ui): hydrate configured API key status from vault on startup (#10)"
```
