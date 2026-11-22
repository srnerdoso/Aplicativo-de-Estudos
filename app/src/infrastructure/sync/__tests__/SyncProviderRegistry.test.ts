import { describe, it, expect } from 'vitest';
import {
  SYNC_PROVIDERS,
  getSyncProviderDescriptor,
  InMemorySyncConnectionStorage,
  SyncConnectionState,
} from '../SyncProviderRegistry';
import { createTestingCompositionRoot } from '../../composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';

describe('SyncProviderRegistry & SupportingFlowsStore multi-provider sync (#9)', () => {
  it('lists local_folder (available) and google_drive (coming soon) without webdav', () => {
    expect(SYNC_PROVIDERS).toHaveLength(2);
    const ids = SYNC_PROVIDERS.map((p) => p.id);
    expect(ids).toEqual(['local_folder', 'google_drive']);

    const localFolder = getSyncProviderDescriptor('local_folder');
    expect(localFolder?.available).toBe(true);
    expect(localFolder?.label).toMatch(/Pasta Sincronizada Local/i);

    const googleDrive = getSyncProviderDescriptor('google_drive');
    expect(googleDrive?.available).toBe(false);
  });

  it('persists connection state without secrets and clears it on disconnect', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-test-1' });
    const connectionStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, connectionStorage);

    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncConnection.providerId).toBeNull();

    await store.getState().connectSyncProvider('local_folder', 'C:/Users/Estudo/StudyAppSync');

    const connected = store.getState().syncConnection;
    expect(connected.connected).toBe(true);
    expect(connected.providerId).toBe('local_folder');
    expect(connected.targetLabel).toBe('C:/Users/Estudo/StudyAppSync');

    // Verify persistence across store re-creation (no secrets stored)
    const persisted = connectionStorage.load();
    expect(persisted).toEqual(connected);
    expect(JSON.stringify(persisted)).not.toMatch(/token|secret|password|apiKey/i);

    const rehydratedStore = createSupportingFlowsStore(root, undefined, connectionStorage);
    expect(rehydratedStore.getState().syncConnection.connected).toBe(true);
    expect(rehydratedStore.getState().syncConnection.providerId).toBe('local_folder');
    expect(rehydratedStore.getState().syncConnection.targetLabel).toBe('C:/Users/Estudo/StudyAppSync');

    // Disconnect clears state and persists
    rehydratedStore.getState().disconnectSyncProvider();
    expect(rehydratedStore.getState().syncConnection).toEqual<SyncConnectionState>({
      providerId: null,
      connected: false,
      targetLabel: null,
      lastSyncedAt: null,
    });
    expect(connectionStorage.load().connected).toBe(false);
  });

  it('rejects pullAndReconcile with a friendly error when no provider is connected', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-test-2' });
    const connectionStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, connectionStorage);

    await expect(store.getState().pullAndReconcile('sync-test-2')).rejects.toThrow(
      /conecte um provedor de sincronização/i
    );

    expect(store.getState().syncStatus).toBe('error');
    expect(store.getState().syncError).toMatch(/conecte um provedor de sincronização/i);
  });

  it('rejects connecting an unavailable provider (coming soon)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-test-3' });
    const connectionStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, connectionStorage);

    await expect(
      store.getState().connectSyncProvider('google_drive', 'Conta Google')
    ).rejects.toThrow(/em breve|não disponível/i);
    expect(store.getState().syncConnection.connected).toBe(false);
  });

  it('updates lastSyncedAt, syncStatus, and lastSyncMessage on successful pullAndReconcile', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-test-4' });
    const connectionStorage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, connectionStorage);

    await store.getState().connectSyncProvider('local_folder', 'Pasta Local E2EE');
    const result = await store.getState().pullAndReconcile('sync-test-4');

    expect(result).toBeDefined();
    expect(store.getState().syncStatus).toBe('idle');
    expect(store.getState().syncError).toBeNull();
    expect(store.getState().syncConnection.lastSyncedAt).not.toBeNull();
    expect(store.getState().lastSyncMessage).toMatch(/sincronização concluída/i);
    expect(connectionStorage.load().lastSyncedAt).toBe(store.getState().syncConnection.lastSyncedAt);
  });
});
