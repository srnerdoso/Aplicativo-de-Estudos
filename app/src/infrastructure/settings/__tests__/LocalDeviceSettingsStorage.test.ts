import { describe, it, expect, beforeEach } from 'vitest';
import {
  BrowserLocalDeviceSettingsStorage,
  LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
  StorageLike,
} from '../LocalDeviceSettingsStorage';
import { LocalDeviceSettings } from '../../../domain/settings/LocalDeviceSettings';
import { createTestingCompositionRoot } from '../../composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';

class InMemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('BrowserLocalDeviceSettingsStorage (Issue #6)', () => {
  let backingStorage: InMemoryStorage;
  let settingsStorage: BrowserLocalDeviceSettingsStorage;

  beforeEach(() => {
    backingStorage = new InMemoryStorage();
    settingsStorage = new BrowserLocalDeviceSettingsStorage(backingStorage);
  });

  it('returns default LocalDeviceSettings when storage is empty', () => {
    const loaded = settingsStorage.load('device-local');
    expect(loaded.themeMode).toBe('light');
    expect(loaded.layoutDensity).toBe('comfortable');
    expect(loaded.fontScalePercent).toBe(100);
    expect(loaded.readingFontFamily).toBe('inter');
  });

  it('persists and restores themeMode, layoutDensity, fontScalePercent, and readingFontFamily', () => {
    const settings = LocalDeviceSettings.createDefault('device-local');
    settings.updatePreferences({
      themeMode: 'dark',
      layoutDensity: 'compact',
      fontScalePercent: 130,
      readingFontFamily: 'lexend',
    });

    settingsStorage.save(settings);

    const restored = settingsStorage.load('device-local');
    expect(restored.themeMode).toBe('dark');
    expect(restored.layoutDensity).toBe('compact');
    expect(restored.fontScalePercent).toBe(130);
    expect(restored.readingFontFamily).toBe('lexend');
  });

  it('falls back to defaults when stored JSON is corrupted', () => {
    backingStorage.setItem(LOCAL_DEVICE_SETTINGS_STORAGE_KEY, '{invalid-json');
    const restored = settingsStorage.load('device-local');
    expect(restored.themeMode).toBe('light');
    expect(restored.layoutDensity).toBe('comfortable');
    expect(restored.fontScalePercent).toBe(100);
  });

  it('falls back to defaults when stored values violate UI-01 domain invariants', () => {
    backingStorage.setItem(
      LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        themeMode: 'neon-invalid',
        layoutDensity: 'compact',
        fontScalePercent: 999,
        readingFontFamily: 'inter',
      })
    );
    const restored = settingsStorage.load('device-local');
    expect(restored.themeMode).toBe('light');
    expect(restored.layoutDensity).toBe('comfortable');
    expect(restored.fontScalePercent).toBe(100);
  });

  it('restores persisted appearance preferences across store recreations (app reload)', () => {
    const root1 = createTestingCompositionRoot({ deviceId: 'device-test' });
    const store1 = createSupportingFlowsStore(root1, settingsStorage);

    store1.getState().updateAccessibilityPreferences({
      themeMode: 'high_contrast',
      layoutDensity: 'spacious',
      fontScalePercent: 125,
    });

    // Simulate app reload with a fresh store reading from the same storage
    const root2 = createTestingCompositionRoot({ deviceId: 'device-test' });
    const store2 = createSupportingFlowsStore(root2, settingsStorage);

    expect(store2.getState().deviceSettings.themeMode).toBe('high_contrast');
    expect(store2.getState().deviceSettings.layoutDensity).toBe('spacious');
    expect(store2.getState().deviceSettings.fontScalePercent).toBe(125);
  });

  it('persists and restores ollamaOptions including numGpu=0 (CPU-only)', () => {
    const settings = LocalDeviceSettings.createDefault('device-local');
    settings.updatePreferences({
      ollamaOptions: { numCtx: 8192, numPredict: 2048, numThread: 6, numGpu: 0 },
    });

    settingsStorage.save(settings);
    const restored = settingsStorage.load('device-local');
    expect(restored.ollamaOptions).toEqual({
      numCtx: 8192,
      numPredict: 2048,
      numThread: 6,
      numGpu: 0,
    });
  });

  it('hydrates safe ollamaOptions defaults when legacy storage lacks ollamaOptions or has invalid ollamaOptions', () => {
    backingStorage.setItem(
      LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        themeMode: 'dark',
        layoutDensity: 'compact',
        fontScalePercent: 110,
        readingFontFamily: 'lexend',
        ollamaModel: 'qwen2.5:1.5b',
        ollamaOptions: { numCtx: 10, numThread: 0 },
      })
    );

    const restored = settingsStorage.load('device-local');
    expect(restored.themeMode).toBe('dark');
    expect(restored.ollamaModel).toBe('qwen2.5:1.5b');
    expect(restored.ollamaOptions).toEqual({ numCtx: 4096, numPredict: 1024 });
  });

  it('hydrates safe ollamaOptions defaults when legacy storage has no ollamaOptions key at all', () => {
    backingStorage.setItem(
      LOCAL_DEVICE_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        themeMode: 'dark',
        layoutDensity: 'compact',
        fontScalePercent: 110,
        readingFontFamily: 'lexend',
        ollamaModel: 'llama3.2:3b',
      })
    );

    const restored = settingsStorage.load('device-local');
    expect(restored.themeMode).toBe('dark');
    expect(restored.ollamaModel).toBe('llama3.2:3b');
    expect(restored.ollamaOptions).toEqual({ numCtx: 4096, numPredict: 1024 });
  });
});
