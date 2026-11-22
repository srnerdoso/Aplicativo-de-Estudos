import { describe, it, expect } from 'vitest';
import { createStudyAppCompositionRoot } from '../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from './createSupportingFlowsStore';
import {
  DISCONNECTED_SYNC_STATE,
  InMemorySyncConnectionStorage,
} from '../../infrastructure/sync/SyncProviderRegistry';

describe('SupportingFlowsStore — Sync Disconnect & Provider Switching (Issue #21)', () => {
  it('disconnectSyncProvider resets connection, clears syncError, clears storage, and sets clear feedback message', async () => {
    const root = createStudyAppCompositionRoot();
    const syncStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(
      root,
      undefined,
      syncStorage,
    );

    await store.getState().connectSyncProvider('local_folder', 'C:\\Users\\Estudo\\Sync');
    expect(store.getState().syncConnection.connected).toBe(true);
    expect(syncStorage.load().connected).toBe(true);

    // Simulate a previous sync error before disconnecting
    store.setState({ syncError: 'Falha temporária de sincronização', syncStatus: 'error' });

    store.getState().disconnectSyncProvider();

    const state = store.getState();
    expect(state.syncConnection).toEqual(DISCONNECTED_SYNC_STATE);
    expect(state.syncConnection.connected).toBe(false);
    expect(state.syncStatus).toBe('idle');
    expect(state.syncError).toBeNull();
    expect(state.lastSyncMessage).toBe(
      'Provedor desconectado. Você já pode selecionar outro provedor ou pasta.',
    );
    expect(syncStorage.load()).toEqual(DISCONNECTED_SYNC_STATE);
  });

  it('allows switching target/provider immediately after disconnectSyncProvider', async () => {
    const root = createStudyAppCompositionRoot();
    const syncStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(
      root,
      undefined,
      syncStorage,
    );

    await store.getState().connectSyncProvider('local_folder', 'C:\\Sync\\PastaA');
    expect(store.getState().syncConnection.targetLabel).toBe('C:\\Sync\\PastaA');

    store.getState().disconnectSyncProvider();
    expect(store.getState().syncConnection.connected).toBe(false);

    await store.getState().connectSyncProvider('local_folder', 'C:\\Sync\\PastaB');
    const state = store.getState();
    expect(state.syncConnection.connected).toBe(true);
    expect(state.syncConnection.providerId).toBe('local_folder');
    expect(state.syncConnection.targetLabel).toBe('C:\\Sync\\PastaB');
    expect(state.syncError).toBeNull();
    expect(state.lastSyncMessage).toContain('C:\\Sync\\PastaB');
  });

  it('rehydrates a clean disconnected state when persisted storage is not connected', () => {
    const root = createStudyAppCompositionRoot();
    const syncStorage = new InMemorySyncConnectionStorage();
    syncStorage.save({
      providerId: 'google_drive',
      connected: false,
      targetLabel: 'stale-target',
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
    });

    const store = createSupportingFlowsStore(
      root,
      undefined,
      syncStorage,
    );

    expect(store.getState().syncConnection).toEqual(DISCONNECTED_SYNC_STATE);
  });
});
