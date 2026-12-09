import { describe, it, expect } from 'vitest';
import {
  LocalDeviceSettings,
  SyncedSettings,
  DEFAULT_OLLAMA_NUM_CTX,
  DEFAULT_OLLAMA_NUM_PREDICT,
} from '../index';
import {
  CredentialVaultRef,
  SecurityPolicy,
} from '../../security/index';
import { InvariantViolationException } from '../../shared/DomainException';

describe('BC-08 Domain Models: Settings & Security', () => {
  describe('LocalDeviceSettings (Invariant UI-01)', () => {
    it('creates default settings with valid properties', () => {
      const settings = LocalDeviceSettings.createDefault('device-123');
      expect(settings.deviceId).toBe('device-123');
      expect(settings.fontScalePercent).toBe(100);
      expect(settings.themeMode).toBe('light');
      expect(settings.layoutDensity).toBe('comfortable');
      expect(settings.readingFontFamily).toBe('inter');
      expect(settings.backupIntervalMinutes).toBe(30);
      expect(settings.pinLockEnabled).toBe(false);
    });

    it('updates preferences within valid bounds and accumulates domain event', () => {
      const settings = LocalDeviceSettings.createDefault('device-123');
      expect(settings.peekDomainEvents().length).toBe(0);

      settings.updatePreferences({
        fontScalePercent: 125,
        themeMode: 'dark',
        layoutDensity: 'compact',
      });

      expect(settings.fontScalePercent).toBe(125);
      expect(settings.themeMode).toBe('dark');
      expect(settings.layoutDensity).toBe('compact');

      const events = settings.pullDomainEvents();
      expect(events.length).toBe(1);
      expect(events[0].eventName).toBe('LocalDeviceSettingsUpdated');
      expect(events[0].aggregateId).toBe('device-123');
    });

    it('throws InvariantViolationException UI-01 when fontScalePercent is out of range 85..150', () => {
      const settings = LocalDeviceSettings.createDefault('device-123');

      expect(() => settings.updatePreferences({ fontScalePercent: 80 })).toThrow(
        InvariantViolationException
      );
      expect(() => settings.updatePreferences({ fontScalePercent: 160 })).toThrow(
        InvariantViolationException
      );

      // Boundary values must be accepted
      expect(() => settings.updatePreferences({ fontScalePercent: 85 })).not.toThrow();
      expect(() => settings.updatePreferences({ fontScalePercent: 150 })).not.toThrow();
    });

    it('throws InvariantViolationException UI-01 on invalid themeMode or layoutDensity', () => {
      const settings = LocalDeviceSettings.createDefault('device-123');

      expect(() =>
        settings.updatePreferences({ themeMode: 'neon' as unknown as 'light' })
      ).toThrow(InvariantViolationException);

      expect(() =>
        settings.updatePreferences({ layoutDensity: 'huge' as unknown as 'compact' })
      ).toThrow(InvariantViolationException);
    });
  });

  describe('OllamaRuntimeOptions in LocalDeviceSettings (Issue #69)', () => {
    it('initializes with safe defaults (numCtx=4096, numPredict=1024, auto numThread/numGpu)', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      expect(settings.ollamaOptions).toEqual({
        numCtx: DEFAULT_OLLAMA_NUM_CTX,
        numPredict: DEFAULT_OLLAMA_NUM_PREDICT,
      });
      expect(settings.ollamaOptions.numThread).toBeUndefined();
      expect(settings.ollamaOptions.numGpu).toBeUndefined();
    });

    it('accepts valid overrides including numGpu=0 (CPU-only) and resets cleanly to defaults', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      settings.updatePreferences({
        ollamaOptions: { numCtx: 8192, numPredict: 2048, numThread: 4, numGpu: 0 },
      });

      expect(settings.ollamaOptions).toEqual({
        numCtx: 8192,
        numPredict: 2048,
        numThread: 4,
        numGpu: 0,
      });

      settings.resetOllamaOptions();
      expect(settings.ollamaOptions).toEqual({
        numCtx: 4096,
        numPredict: 1024,
      });
      expect(settings.pullDomainEvents().length).toBeGreaterThanOrEqual(2);
    });

    it('throws InvariantViolationException UI-01 for out-of-range or non-integer Ollama options', () => {
      const settings = LocalDeviceSettings.createDefault('device-ollama');
      expect(() => settings.updatePreferences({ ollamaOptions: { numCtx: 256 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numCtx: 200000 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numPredict: 32 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numPredict: 20000 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numThread: 0 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numThread: 2.5 } })).toThrow(InvariantViolationException);
      expect(() => settings.updatePreferences({ ollamaOptions: { numGpu: -1 } })).toThrow(InvariantViolationException);
    });
  });

  describe('SyncedSettings (Invariants P-01 & L-04)', () => {
    it('creates default synced settings with valid metadata and defaults (excluding autoBackupFrequency per RN-22)', () => {
      const settings = SyncedSettings.createDefault('synced_settings', 'rev-001', 'hash-initial');

      expect(settings.id).toBe('synced_settings');
      expect(settings.activeAiProviderId).toBe('gemini');
      expect(settings.globalAiModelId).toBe('gemini-2.5-flash');
      expect(settings.defaultCorrectionTiming).toBe('on_finish');
      expect(settings.weakPointConfig.minSampleSize).toBe(3);
      expect(settings.dailyTargetMinutes).toBe(60);
      expect(settings.dailyQuestionGoal).toBe(20);
      expect(settings.trashRetentionDays).toBe(30);
      expect(settings.autoSyncEnabled).toBe(true);
      expect(settings.ragAutoIndexEnabled).toBe(true);
      expect(settings.notificationsEnabled).toBe(true);
      expect('autoBackupFrequency' in settings).toBe(false);
      expect(settings.syncMetadata.syncRevision).toBe('rev-001');
      expect(settings.syncMetadata.syncBaseRevision).toBeNull();
    });

    it('rejects invalid defaultCorrectionTiming or invalid weakPointConfig weights', () => {
      const settings = SyncedSettings.createDefault('synced_settings', '01700000001000-0000-devA', 'hash-1');
      expect(() =>
        settings.updateSettings(
          { defaultCorrectionTiming: 'invalid' as unknown as 'on_finish' },
          '01700000002000-0000-devA',
          'hash-2',
        ),
      ).toThrow(InvariantViolationException);
      expect(() =>
        settings.updateSettings(
          { weakPointConfig: { errorRateWeight: -1, recencyWeight: 0.3, difficultyWeight: 0.2, minSampleSize: 0 } },
          '01700000002000-0000-devA',
          'hash-2',
        ),
      ).toThrow(InvariantViolationException);
    });

    it('updates settings, advances syncMetadata, and records domain event', () => {
      const settings = SyncedSettings.createDefault('synced_settings', 'rev-001', 'hash-1');

      settings.updateSettings(
        {
          dailyQuestionGoal: 50,
          dailyTargetMinutes: 90,
          trashRetentionDays: 60,
        },
        'rev-002',
        'hash-2'
      );

      expect(settings.dailyQuestionGoal).toBe(50);
      expect(settings.dailyTargetMinutes).toBe(90);
      expect(settings.trashRetentionDays).toBe(60);
      expect(settings.syncMetadata.syncRevision).toBe('rev-002');
      expect(settings.syncMetadata.syncBaseRevision).toBe('rev-001');
      expect(settings.syncMetadata.syncContentHash).toBe('hash-2');

      const events = settings.pullDomainEvents();
      expect(events.length).toBe(1);
      expect(events[0].eventName).toBe('SyncedSettingsUpdated');
    });

    it('throws InvariantViolationException P-01 when dailyQuestionGoal is out of range 1..500', () => {
      const settings = SyncedSettings.createDefault('synced_settings', 'rev-001', 'hash-1');

      expect(() =>
        settings.updateSettings({ dailyQuestionGoal: 0 }, 'rev-002', 'hash-2')
      ).toThrow(InvariantViolationException);

      expect(() =>
        settings.updateSettings({ dailyQuestionGoal: 501 }, 'rev-002', 'hash-2')
      ).toThrow(InvariantViolationException);

      // Boundaries accepted
      expect(() =>
        settings.updateSettings({ dailyQuestionGoal: 1 }, 'rev-002', 'hash-2')
      ).not.toThrow();
    });

    it('throws InvariantViolationException L-04 when trashRetentionDays is out of range 1..365', () => {
      const settings = SyncedSettings.createDefault('synced_settings', 'rev-001', 'hash-1');

      expect(() =>
        settings.updateSettings({ trashRetentionDays: 0 }, 'rev-002', 'hash-2')
      ).toThrow(InvariantViolationException);

      expect(() =>
        settings.updateSettings({ trashRetentionDays: 366 }, 'rev-002', 'hash-2')
      ).toThrow(InvariantViolationException);
    });
  });

  describe('CredentialVaultRef & SecurityPolicy (Invariant SEC-01 & SEC-02)', () => {
    it('creates valid CredentialVaultRef with keychain:// URI format', () => {
      const geminiRef = CredentialVaultRef.forGemini();
      expect(geminiRef.provider).toBe('gemini');
      expect(geminiRef.vaultUri).toBe('keychain://studyapp/gemini-api-key');

      const driveRef = CredentialVaultRef.forGoogleDrive();
      expect(driveRef.provider).toBe('google_drive_oauth');
      expect(driveRef.vaultUri).toBe('keychain://studyapp/google-drive-oauth');
    });

    it('throws InvariantViolationException SEC-01 if vaultUri does not use keychain:// URI', () => {
      // Direct raw API key is strictly forbidden
      expect(() =>
        CredentialVaultRef.create('gemini', 'AIzaSyA1234567890abcdef1234567890abcdef')
      ).toThrow(InvariantViolationException);

      // HTTP or other URI schemes rejected
      expect(() =>
        CredentialVaultRef.create('gemini', 'https://vault.example.com/secret')
      ).toThrow(InvariantViolationException);
    });

    it('SecurityPolicy validates PIN length (4..12 digits) and numeric composition', () => {
      expect(() => SecurityPolicy.validatePin('1234')).not.toThrow();
      expect(() => SecurityPolicy.validatePin('123456789012')).not.toThrow();

      // Too short (< 4)
      expect(() => SecurityPolicy.validatePin('123')).toThrow(InvariantViolationException);
      // Too long (> 12)
      expect(() => SecurityPolicy.validatePin('1234567890123')).toThrow(
        InvariantViolationException
      );
      // Non-numeric
      expect(() => SecurityPolicy.validatePin('123a')).toThrow(InvariantViolationException);
      expect(() => SecurityPolicy.validatePin('abcd')).toThrow(InvariantViolationException);
    });

    it('SecurityPolicy validates BYOK API key format (SEC-01)', () => {
      expect(() =>
        SecurityPolicy.validateApiKeyFormat('gemini', 'AIzaSyD-ValidTestKey1234567890')
      ).not.toThrow();

      // Too short (< 8 non-whitespace chars) or empty
      expect(() => SecurityPolicy.validateApiKeyFormat('gemini', '')).toThrow(
        InvariantViolationException
      );
      expect(() => SecurityPolicy.validateApiKeyFormat('gemini', 'short')).toThrow(
        InvariantViolationException
      );
      expect(() => SecurityPolicy.validateApiKeyFormat('gemini', '        ')).toThrow(
        InvariantViolationException
      );

      // Contains internal whitespace
      expect(() =>
        SecurityPolicy.validateApiKeyFormat('gemini', 'AIzaSyD invalid key')
      ).toThrow(InvariantViolationException);

      // Empty provider
      expect(() =>
        SecurityPolicy.validateApiKeyFormat('', 'AIzaSyD-ValidTestKey1234567890')
      ).toThrow(InvariantViolationException);
    });
  });
});
