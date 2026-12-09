import {
  LocalDeviceSettings,
  ThemeMode,
  LayoutDensity,
  ReadingFontFamily,
  LocalAiProvider,
  OllamaRuntimeOptions,
  normalizeOllamaRuntimeOptions,
} from '../../domain/settings/LocalDeviceSettings';

export const LOCAL_DEVICE_SETTINGS_STORAGE_KEY = 'studyapp:local-device-settings:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface LocalDeviceSettingsStoragePort {
  load(deviceId: string): LocalDeviceSettings;
  save(settings: LocalDeviceSettings): void;
}

interface PersistedDeviceSettingsPayload {
  themeMode: ThemeMode;
  layoutDensity: LayoutDensity;
  fontScalePercent: number;
  readingFontFamily: ReadingFontFamily;
  backupIntervalMinutes?: number;
  pinLockEnabled?: boolean;
  aiProvider?: LocalAiProvider;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  ollamaFallbackOnQuota?: boolean;
  ollamaOptions?: OllamaRuntimeOptions;
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

export class BrowserLocalDeviceSettingsStorage implements LocalDeviceSettingsStoragePort {
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? resolveDefaultStorage() : storage;
  }

  public load(deviceId: string): LocalDeviceSettings {
    const defaults = LocalDeviceSettings.createDefault(deviceId);
    if (!this.storage) {
      return defaults;
    }

    try {
      const raw = this.storage.getItem(LOCAL_DEVICE_SETTINGS_STORAGE_KEY);
      if (!raw) {
        return defaults;
      }

      const parsed = JSON.parse(raw) as Partial<PersistedDeviceSettingsPayload>;
      let ollamaOptions = defaults.ollamaOptions;
      if (parsed.ollamaOptions && typeof parsed.ollamaOptions === 'object') {
        try {
          ollamaOptions = normalizeOllamaRuntimeOptions(parsed.ollamaOptions);
        } catch {
          ollamaOptions = defaults.ollamaOptions;
        }
      }
      return new LocalDeviceSettings(deviceId, {
        themeMode: parsed.themeMode ?? defaults.themeMode,
        layoutDensity: parsed.layoutDensity ?? defaults.layoutDensity,
        fontScalePercent: parsed.fontScalePercent ?? defaults.fontScalePercent,
        readingFontFamily: parsed.readingFontFamily ?? defaults.readingFontFamily,
        backupIntervalMinutes: parsed.backupIntervalMinutes ?? defaults.backupIntervalMinutes,
        pinLockEnabled: parsed.pinLockEnabled ?? defaults.pinLockEnabled,
        aiProvider: parsed.aiProvider ?? defaults.aiProvider,
        ollamaBaseUrl: parsed.ollamaBaseUrl ?? defaults.ollamaBaseUrl,
        ollamaModel: parsed.ollamaModel ?? defaults.ollamaModel,
        ollamaFallbackOnQuota: parsed.ollamaFallbackOnQuota ?? defaults.ollamaFallbackOnQuota,
        ollamaOptions,
      });
    } catch {
      return defaults;
    }
  }

  public save(settings: LocalDeviceSettings): void {
    if (!this.storage) {
      return;
    }

    try {
      const payload: PersistedDeviceSettingsPayload = {
        themeMode: settings.themeMode,
        layoutDensity: settings.layoutDensity,
        fontScalePercent: settings.fontScalePercent,
        readingFontFamily: settings.readingFontFamily,
        backupIntervalMinutes: settings.backupIntervalMinutes,
        pinLockEnabled: settings.pinLockEnabled,
        aiProvider: settings.aiProvider,
        ollamaBaseUrl: settings.ollamaBaseUrl,
        ollamaModel: settings.ollamaModel,
        ollamaFallbackOnQuota: settings.ollamaFallbackOnQuota,
        ollamaOptions: settings.ollamaOptions,
      };
      this.storage.setItem(LOCAL_DEVICE_SETTINGS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota or privacy mode errors gracefully
    }
  }
}
