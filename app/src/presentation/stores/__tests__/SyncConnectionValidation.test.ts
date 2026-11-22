import { describe, it, expect, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import {
  InMemorySyncConnectionStorage,
  SYNC_PROVIDERS,
  SyncConnectionState,
  SyncConnectionStoragePort,
} from '../../../infrastructure/sync/SyncProviderRegistry';
import { ISyncTargetValidatorPort } from '../../../infrastructure/sync/TauriSyncTargetValidator';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

describe('SupportingFlowsStore SyncConnectionValidation (#30)', () => {
  it('rejects empty and whitespace-only targetLabel without persisting', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-val-1' });
    const storage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, storage);

    await expect(store.getState().connectSyncProvider('local_folder', '')).rejects.toThrow(
      /destino|pasta/i
    );
    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncStatus).toBe('error');
    expect(store.getState().syncError).toMatch(/destino|pasta/i);
    expect(storage.load().connected).toBe(false);

    await expect(store.getState().connectSyncProvider('local_folder', '   ')).rejects.toThrow(
      /destino|pasta/i
    );
    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncStatus).toBe('error');
    expect(storage.load().connected).toBe(false);
  });

  it('rejects provider display label as targetLabel (no fallback)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-val-2' });
    const storage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, storage);
    const localLabel = SYNC_PROVIDERS.find((p) => p.id === 'local_folder')!.label;

    await expect(store.getState().connectSyncProvider('local_folder', localLabel)).rejects.toThrow(
      /destino|provedor/i
    );
    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncStatus).toBe('error');
    expect(storage.load().connected).toBe(false);
  });

  it('rejects when ISyncTargetValidatorPort reports invalid/non-existent folder', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-val-3' });
    const storage = new InMemorySyncConnectionStorage();
    const mockValidator: ISyncTargetValidatorPort = {
      validate: vi.fn().mockResolvedValue({
        valid: false,
        reason: 'A pasta informada não existe.',
      }),
    };
    const store = createSupportingFlowsStore(
      root,
      undefined,
      storage,
      undefined,
      mockValidator
    );

    await expect(
      store.getState().connectSyncProvider('local_folder', '/pasta/inexistente')
    ).rejects.toThrow('A pasta informada não existe.');

    expect(mockValidator.validate).toHaveBeenCalledWith('local_folder', '/pasta/inexistente');
    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncStatus).toBe('error');
    expect(store.getState().syncError).toBe('A pasta informada não existe.');
    expect(storage.load().connected).toBe(false);
  });

  it('fails pullAndReconcile early when syncConnection.targetLabel is corrupted in runtime', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-val-4' });
    const storage = new InMemorySyncConnectionStorage();
    const store = createSupportingFlowsStore(root, undefined, storage);
    const pullSpy = vi.spyOn(root.syncApp, 'pullAndReconcile');

    store.setState({
      syncConnection: {
        providerId: 'local_folder',
        connected: true,
        targetLabel: '',
        lastSyncedAt: null,
      },
    });

    await expect(store.getState().pullAndReconcile('sync-val-4')).rejects.toThrow(
      /destino|reconecte/i
    );
    expect(store.getState().syncStatus).toBe('error');
    expect(pullSpy).not.toHaveBeenCalled();
  });

  it('invalidates corrupted persisted connection on store initialization and sets warning', () => {
    const root = createTestingCompositionRoot({ deviceId: 'sync-val-5' });
    const clearSpy = vi.fn();
    const corruptedStorage: SyncConnectionStoragePort = {
      load: () =>
        ({
          providerId: 'local_folder',
          connected: true,
          targetLabel: '',
          lastSyncedAt: null,
        }) as SyncConnectionState,
      save: vi.fn(),
      clear: clearSpy,
    };

    const store = createSupportingFlowsStore(root, undefined, corruptedStorage);
    expect(store.getState().syncConnection.connected).toBe(false);
    expect(store.getState().syncConnection.targetLabel).toBeNull();
    expect(clearSpy).toHaveBeenCalled();
    expect(store.getState().syncError).toMatch(/inválid|reconect/i);
  });
});
