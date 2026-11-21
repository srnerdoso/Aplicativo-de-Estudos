# Issue #21 — Corrigir Botão Desconectar na Sincronização e Troca de Provedor

**Objetivo:** Garantir que o botão "Desconectar" na aba Sincronização forneça feedback visual claro, reabilite imediatamente a seleção de provedor e que a UI faça fallback automático para um provedor disponível (`local_folder`) caso o provedor previamente selecionado esteja indisponível (`google_drive`).

## Escopo de Alterações
1. **`app/src/presentation/stores/createSupportingFlowsStore.ts`**:
   - Em `disconnectSyncProvider`: definir `lastSyncMessage: 'Provedor desconectado. Você já pode selecionar outro provedor ou pasta.'` e limpar `syncError: null`.
   - Ao inicializar/reidratar `syncConnection`, garantir que o estado desconectado fique consistente.
2. **`app/src/App.tsx`**:
   - Inicializar `selectedSyncProvider` verificando se o provedor persistido está `available: true` em `SYNC_PROVIDERS`; caso contrário, fazer fallback para `'local_folder'`.
   - Garantir que ao clicar em "Desconectar", o formulário limpe o `syncTargetInput` (ou mantenha editável) e libere imediatamente o `#sync-provider-select`.
3. **Testes**:
   - Atualizar/adicionar testes unitários em `app/src/presentation/stores/SupportingFlowsStore.test.ts` cobrindo `disconnectSyncProvider` (estado `connected: false`, `lastSyncMessage` preenchido, `syncError: null`) e troca de provedor após desconexão.

## Critérios de Aceitação
- Clicar em "Desconectar" altera `syncConnection.connected` para `false`, exibe feedback claro e reabilita `#sync-provider-select`.
- Se o estado persistido apontar para um provedor `available: false`, a UI seleciona automaticamente `'local_folder'`.
- `cd app; pnpm test` passa 100%.
