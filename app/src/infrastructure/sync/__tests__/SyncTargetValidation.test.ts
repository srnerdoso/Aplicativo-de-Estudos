import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  BrowserSyncConnectionStorage,
  DISCONNECTED_SYNC_STATE,
  SYNC_PROVIDERS,
  isValidSyncTargetLabel,
  sanitizeSyncConnectionState,
} from '../SyncProviderRegistry';
import { TauriSyncTargetValidator } from '../TauriSyncTargetValidator';

describe('SyncTargetValidation (#30)', () => {
  const originalLocalStorage = globalThis.localStorage;
  let memoryStorage: Map<string, string>;

  beforeEach(() => {
    memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => memoryStorage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          memoryStorage.set(key, value);
        },
        removeItem: (key: string) => {
          memoryStorage.delete(key);
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage,
    });
  });

  describe('isValidSyncTargetLabel & sanitizeSyncConnectionState', () => {
    it('rejects empty, whitespace-only, and provider display labels', () => {
      const localLabel = SYNC_PROVIDERS.find((p) => p.id === 'local_folder')!.label;
      const driveLabel = SYNC_PROVIDERS.find((p) => p.id === 'google_drive')!.label;

      expect(isValidSyncTargetLabel('local_folder', '')).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', '   ')).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', null)).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', undefined)).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', localLabel)).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', driveLabel)).toBe(false);
      expect(isValidSyncTargetLabel('local_folder', 'C:\\Users\\Estudo\\Sync')).toBe(true);
    });

    it('invalidates corrupted or legacy persisted connections in BrowserSyncConnectionStorage.load()', () => {
      const localLabel = SYNC_PROVIDERS.find((p) => p.id === 'local_folder')!.label;
      const invalidPayloads = [
        { providerId: 'local_folder', connected: true, targetLabel: '', lastSyncedAt: null },
        { providerId: 'local_folder', connected: true, targetLabel: '   ', lastSyncedAt: null },
        { providerId: 'local_folder', connected: true, targetLabel: null, lastSyncedAt: null },
        { providerId: 'local_folder', connected: true, targetLabel: localLabel, lastSyncedAt: null },
      ];

      const storage = new BrowserSyncConnectionStorage();

      for (const payload of invalidPayloads) {
        memoryStorage.set('studyapp.syncConnection', JSON.stringify(payload));
        const sanitized = sanitizeSyncConnectionState(payload);
        expect(sanitized.state).toEqual(DISCONNECTED_SYNC_STATE);
        expect(sanitized.hadInvalidPersistedConnection).toBe(true);

        const loaded = storage.load();
        expect(loaded).toEqual(DISCONNECTED_SYNC_STATE);
        // Should clear corrupted entry from localStorage
        expect(memoryStorage.has('studyapp.syncConnection')).toBe(false);
      }
    });
  });

  describe('TauriSyncTargetValidator', () => {
    it('validates syntax in non-Tauri mode without touching filesystem', async () => {
      const localLabel = SYNC_PROVIDERS.find((p) => p.id === 'local_folder')!.label;
      const invokeFn = vi.fn();
      const validator = new TauriSyncTargetValidator({
        isTauri: () => false,
        invokeFn,
      });

      const emptyRes = await validator.validate('local_folder', '');
      expect(emptyRes.valid).toBe(false);
      expect(emptyRes.reason).toBeTruthy();

      const spacesRes = await validator.validate('local_folder', '   ');
      expect(spacesRes.valid).toBe(false);

      const labelRes = await validator.validate('local_folder', localLabel);
      expect(labelRes.valid).toBe(false);

      const okRes = await validator.validate('local_folder', '  C:\\Users\\Estudo\\Sync  ');
      expect(okRes).toEqual({
        valid: true,
        normalizedTarget: 'C:\\Users\\Estudo\\Sync',
      });
      expect(invokeFn).not.toHaveBeenCalled();
    });

    it('delegates local_folder validation to sync_validate_local_folder in Tauri mode', async () => {
      const invokeFn = vi.fn()
        .mockResolvedValueOnce({
          valid: false,
          normalizedPath: null,
          reason: 'A pasta informada não existe.',
        })
        .mockResolvedValueOnce({
          valid: true,
          normalizedPath: 'C:\\Users\\Estudo\\Sync',
          reason: null,
        });

      const validator = new TauriSyncTargetValidator({
        isTauri: () => true,
        invokeFn,
      });

      const missingRes = await validator.validate('local_folder', 'C:\\nao-existe');
      expect(invokeFn).toHaveBeenNthCalledWith(1, 'sync_validate_local_folder', {
        path: 'C:\\nao-existe',
      });
      expect(missingRes).toEqual({
        valid: false,
        reason: 'A pasta informada não existe.',
      });

      const validRes = await validator.validate('local_folder', '  C:\\Users\\Estudo\\Sync  ');
      expect(invokeFn).toHaveBeenNthCalledWith(2, 'sync_validate_local_folder', {
        path: 'C:\\Users\\Estudo\\Sync',
      });
      expect(validRes).toEqual({
        valid: true,
        normalizedTarget: 'C:\\Users\\Estudo\\Sync',
      });
    });
  });
});
