# Issue #9: Fluxo de Conexão e Sincronização Multi-Provedor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desacoplar a interface de sincronização de referências exclusivas ao Google Drive, adicionar fluxo explícito de seleção de provedor e conexão/desconexão de conta, e tornar o botão "Sincronizar Agora" funcional com feedback real de estado e resultado.

**Architecture:** Introduzir a abstração de provedores de sincronização na camada de apresentação/infraestrutura (`SyncProviderDescriptor`, estado de conexão persistido localmente em `LocalDeviceSettingsStorage` ou `SyncConnectionStorage`), mantendo intacta a porta de domínio `ICloudSyncProviderPort` e o motor causal `SyncApplicationService` (`BC-07`). Na UI (`App.tsx`), a seção passa a se chamar **Sincronização em Nuvem (E2EE)**, permite escolher o provedor (ex.: `Pasta Sincronizada Local (Drive/OneDrive/Dropbox/Syncthing)` funcional imediatamente no desktop + `Google Drive (OAuth PKCE)` + `WebDAV / S3 (Em breve)`), conectar/desconectar e disparar `pullAndReconcile` / `pushPackage` com feedback claro.

**Tech Stack:** TypeScript (Strict Mode), React, Zustand, Rust (Tauri 2 — para provedor de pasta local opcional), Vitest.

**Spec:** `docs/StudyApp/architecture/arquitetura-sincronizacao.md`, `docs/StudyApp/decisions/decisoes-sincronizacao.md`, `AGENTS.md` (Guardrail 3), GitHub Issue `#9`.

## Global Constraints

- **Guardrail 3:** Apenas as 14 tabelas primárias participam de pacotes de sincronização; tabelas derivadas (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`) NUNCA trafegam em sync.
- **Guardrail 5:** Tokens OAuth/credenciais de sincronização NUNCA podem ser salvos em SQLite ou `localStorage` em texto claro; devem usar o cofre seguro (`SecretVault`).
- Nenhum texto na UI deve assumir que o Google Drive é o único provedor suportado.
- **Decisão a confirmar na revisão:** Qual provedor concreto entregar funcionando nesta fase: (A) **Pasta Sincronizada Local** (escreve/lê pacote JSON E2EE em um diretório escolhido pelo usuário, funcionando com Google Drive Desktop, OneDrive, Dropbox, Syncthing ou pasta local, sem exigir `CLIENT_ID` de OAuth) + arquitetura pronta para provedores remotos, **ou** (B) **Google Drive OAuth 2.0 PKCE** direto (exige `GOOGLE_CLIENT_ID` configurado pelo usuário).
- **Atomic commits:** Commits pequenos, convencionais e atômicos com testes verdes.

## Review Focus

- Clicar em "Sincronizar Agora" sem provedor conectado: botão deve ficar desabilitado (e se chamado programaticamente, retornar erro amigável orientando a conectar um provedor).
- Estado visual da sincronização: hoje `App.tsx` linha 844 renderiza `<SemanticStatusBadge kind="correct" />` hardcoded mesmo em erro ou conflito! Corrigir o mapeamento de status (`disconnected`, `idle`, `syncing`, `conflict_detected`, `error`).
- Conflitos pendentes (`pendingConflicts.length > 0`): exibir contador e ação clara de revisão/resolução em vez de apenas texto passivo.
- Persistência da seleção do provedor e do estado de conexão (sem segredos) entre reinicializações do app.
- Mensagem de feedback pós-sincronização (timestamp da última sincronização, itens aplicados, conflitos detectados ou mensagem de erro).

---

### Task 1: Modelar registro de provedores e estado de conexão no `SupportingFlowsStore`

**Files:**
- Create: `app/src/infrastructure/sync/SyncProviderRegistry.ts`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:53-62`, `app/src/presentation/stores/createSupportingFlowsStore.ts:290-334`
- Test: `app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`

**Interfaces:**
- Consumes: `ICloudSyncProviderPort`, `SyncApplicationService`.
- Produces:
  ```ts
  export type SyncProviderId = 'local_folder' | 'google_drive' | 'webdav';
  export interface SyncConnectionState {
    providerId: SyncProviderId | null;
    connected: boolean;
    targetLabel: string | null;
    lastSyncedAt: string | null;
  }
  ```
  E ações na store: `connectSyncProvider(providerId, targetLabel)`, `disconnectSyncProvider()`, além de `pullAndReconcile` validando conexão e atualizando `lastSyncedAt` e `lastSyncMessage`.

- [ ] **Step 1: Write failing tests for multi-provider connection & sync guards**

Testar em `app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`:
- Lista de provedores inclui múltiplas opções (não apenas Google Drive).
- Conectar e desconectar provedor persiste estado de conexão (sem segredos) e limpa estado ao desconectar.
- `pullAndReconcile` rejeita com erro claro quando nenhum provedor está conectado (ou quando o provedor configurado não está ativo).
- `pullAndReconcile` bem-sucedido atualiza `lastSyncedAt`, `syncStatus: 'idle'` e mensagem de resumo.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`
Expected: FAIL porque `SyncProviderRegistry.ts` ainda não existe.

- [ ] **Step 3: Implement `SyncProviderRegistry.ts` and update `createSupportingFlowsStore.ts`**

Implementar o registro multi-provedor e conectar estado `syncConnection`, `connectSyncProvider`, `disconnectSyncProvider` e `lastSyncMessage` na store.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app; pnpm test src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/sync/SyncProviderRegistry.ts app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts app/src/presentation/stores/createSupportingFlowsStore.ts
git commit -m "feat(sync): add multi-provider sync connection state and guards (#9)"
```

---

### Task 2: Atualizar UI de Sincronização em `App.tsx` (multi-provedor + botão Conectar + feedback)

**Files:**
- Modify: `app/src/App.tsx:840-865`
- Create (se opção A escolhida na revisão): `app/src/infrastructure/sync/TauriFolderSyncProvider.ts` + comando Rust `sync_push_folder` / `sync_pull_folder`
- Test: `app/src/infrastructure/sync/__tests__/SyncProviderRegistry.test.ts`

**Interfaces:**
- Consumes: `syncConnection`, `syncStatus`, `syncError`, `lastSyncMessage`, `connectSyncProvider`, `disconnectSyncProvider`, `pullAndReconcile`.
- Produces: Card **Sincronização Multi-Dispositivo (E2EE)** agnóstico a provedor, com seletor de provedor, botão **Conectar** / **Desconectar**, badge dinâmico de status e botão **Sincronizar Agora** com feedback real.

- [ ] **Step 1: Implement provider selector, Connect/Disconnect button, and dynamic status badge in `App.tsx`**

- Trocar título `"Sincronização Nuvem (Google Drive E2EE)"` por `"Sincronização Multi-Dispositivo (E2EE)"`.
- Adicionar seletor de provedor + botão **Conectar** / **Desconectar**.
- Habilitar **Sincronizar Agora** apenas quando conectado; exibir loading, `lastSyncedAt`, resumo da última sync e `syncError` em caso de falha.
- Corrigir `<SemanticStatusBadge>` para refletir o status real (`syncStatus` e estado conectado/desconectado).

- [ ] **Step 2: Run full test suite**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```powershell
git add app/src/App.tsx
git commit -m "feat(ui): decouple sync UI from Google Drive and add connect flow (#9)"
```
