import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { DomainEvent } from '../shared/DomainEvent';

export type ThemeMode = 'light' | 'dark' | 'high_contrast';
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious';
export type ReadingFontFamily = 'inter' | 'lexend';
export type LocalAiProvider = 'gemini' | 'ollama';

export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_NUM_CTX = 4096;
export const DEFAULT_OLLAMA_NUM_PREDICT = 1024;
export const OLLAMA_NUM_CTX_MIN = 512;
export const OLLAMA_NUM_CTX_MAX = 131072;
export const OLLAMA_NUM_PREDICT_MIN = 64;
export const OLLAMA_NUM_PREDICT_MAX = 16384;
export const OLLAMA_NUM_THREAD_MIN = 1;
export const OLLAMA_NUM_THREAD_MAX = 128;
export const OLLAMA_NUM_GPU_MIN = 0;
export const OLLAMA_NUM_GPU_MAX = 999;

export interface OllamaRuntimeOptions {
  readonly numCtx?: number;
  readonly numPredict?: number;
  readonly numThread?: number;
  readonly numGpu?: number;
}

export interface ResolvedOllamaRuntimeOptions {
  readonly numCtx: number;
  readonly numPredict: number;
  readonly numThread?: number;
  readonly numGpu?: number;
}

export function createDefaultOllamaRuntimeOptions(): ResolvedOllamaRuntimeOptions {
  return {
    numCtx: DEFAULT_OLLAMA_NUM_CTX,
    numPredict: DEFAULT_OLLAMA_NUM_PREDICT,
  };
}

function validateOllamaIntBound(
  fieldName: string,
  value: number,
  min: number,
  max: number
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new InvariantViolationException(
      'UI-01',
      `${fieldName} must be an integer between ${min} and ${max}. Received: ${value}`
    );
  }
  return value;
}

export function normalizeOllamaRuntimeOptions(
  input?: OllamaRuntimeOptions | null
): ResolvedOllamaRuntimeOptions {
  if (!input) {
    return createDefaultOllamaRuntimeOptions();
  }

  const numCtx =
    input.numCtx !== undefined
      ? validateOllamaIntBound('numCtx', input.numCtx, OLLAMA_NUM_CTX_MIN, OLLAMA_NUM_CTX_MAX)
      : DEFAULT_OLLAMA_NUM_CTX;
  const numPredict =
    input.numPredict !== undefined
      ? validateOllamaIntBound(
          'numPredict',
          input.numPredict,
          OLLAMA_NUM_PREDICT_MIN,
          OLLAMA_NUM_PREDICT_MAX
        )
      : DEFAULT_OLLAMA_NUM_PREDICT;

  const resolved: {
    numCtx: number;
    numPredict: number;
    numThread?: number;
    numGpu?: number;
  } = {
    numCtx,
    numPredict,
  };

  if (input.numThread !== undefined) {
    resolved.numThread = validateOllamaIntBound(
      'numThread',
      input.numThread,
      OLLAMA_NUM_THREAD_MIN,
      OLLAMA_NUM_THREAD_MAX
    );
  }

  if (input.numGpu !== undefined) {
    resolved.numGpu = validateOllamaIntBound(
      'numGpu',
      input.numGpu,
      OLLAMA_NUM_GPU_MIN,
      OLLAMA_NUM_GPU_MAX
    );
  }

  return resolved;
}

export interface AccessibilityPreferences {
  themeMode: ThemeMode;
  fontScalePercent: number;
  layoutDensity: LayoutDensity;
  readingFontFamily: ReadingFontFamily;
}

export interface LocalDeviceSettingsProps {
  fontScalePercent: number;
  themeMode: ThemeMode;
  layoutDensity: LayoutDensity;
  readingFontFamily: ReadingFontFamily;
  backupIntervalMinutes: number;
  pinLockEnabled: boolean;
  aiProvider?: LocalAiProvider;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  ollamaFallbackOnQuota?: boolean;
  ollamaOptions?: OllamaRuntimeOptions;
}

export class LocalDeviceSettings extends AggregateRoot<string> {
  private _fontScalePercent: number;
  private _themeMode: ThemeMode;
  private _layoutDensity: LayoutDensity;
  private _readingFontFamily: ReadingFontFamily;
  private _backupIntervalMinutes: number;
  private _pinLockEnabled: boolean;
  private _aiProvider: LocalAiProvider;
  private _ollamaBaseUrl: string;
  private _ollamaModel: string;
  private _ollamaFallbackOnQuota: boolean;
  private _ollamaOptions: ResolvedOllamaRuntimeOptions;

  constructor(deviceId: string, props: LocalDeviceSettingsProps) {
    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim().length === 0) {
      throw new InvariantViolationException('UI-01', 'deviceId cannot be empty');
    }
    super(deviceId.trim());

    LocalDeviceSettings.validateFontScale(props.fontScalePercent);
    LocalDeviceSettings.validateThemeMode(props.themeMode);
    LocalDeviceSettings.validateLayoutDensity(props.layoutDensity);

    this._fontScalePercent = Math.round(props.fontScalePercent);
    this._themeMode = props.themeMode;
    this._layoutDensity = props.layoutDensity;
    this._readingFontFamily = props.readingFontFamily || 'inter';
    this._backupIntervalMinutes = props.backupIntervalMinutes ?? 30;
    this._pinLockEnabled = !!props.pinLockEnabled;
    this._aiProvider = props.aiProvider === 'ollama' ? 'ollama' : 'gemini';
    this._ollamaBaseUrl = (props.ollamaBaseUrl?.trim() || DEFAULT_OLLAMA_BASE_URL);
    this._ollamaModel = props.ollamaModel?.trim() || '';
    this._ollamaFallbackOnQuota = Boolean(props.ollamaFallbackOnQuota);
    this._ollamaOptions = normalizeOllamaRuntimeOptions(props.ollamaOptions);
  }

  public get deviceId(): string {
    return this.id;
  }

  public get fontScalePercent(): number {
    return this._fontScalePercent;
  }

  public get themeMode(): ThemeMode {
    return this._themeMode;
  }

  public get layoutDensity(): LayoutDensity {
    return this._layoutDensity;
  }

  public get readingFontFamily(): ReadingFontFamily {
    return this._readingFontFamily;
  }

  public get backupIntervalMinutes(): number {
    return this._backupIntervalMinutes;
  }

  public get pinLockEnabled(): boolean {
    return this._pinLockEnabled;
  }

  public get aiProvider(): LocalAiProvider {
    return this._aiProvider;
  }

  public get ollamaBaseUrl(): string {
    return this._ollamaBaseUrl;
  }

  public get ollamaModel(): string {
    return this._ollamaModel;
  }

  public get ollamaFallbackOnQuota(): boolean {
    return this._ollamaFallbackOnQuota;
  }

  public get ollamaOptions(): ResolvedOllamaRuntimeOptions {
    return { ...this._ollamaOptions };
  }

  public updatePreferences(params: Partial<LocalDeviceSettingsProps>): void {
    if (params.fontScalePercent !== undefined) {
      LocalDeviceSettings.validateFontScale(params.fontScalePercent);
      this._fontScalePercent = Math.round(params.fontScalePercent);
    }
    if (params.themeMode !== undefined) {
      LocalDeviceSettings.validateThemeMode(params.themeMode);
      this._themeMode = params.themeMode;
    }
    if (params.layoutDensity !== undefined) {
      LocalDeviceSettings.validateLayoutDensity(params.layoutDensity);
      this._layoutDensity = params.layoutDensity;
    }
    if (params.readingFontFamily !== undefined) {
      this._readingFontFamily = params.readingFontFamily;
    }
    if (params.backupIntervalMinutes !== undefined) {
      this._backupIntervalMinutes = params.backupIntervalMinutes;
    }
    if (params.pinLockEnabled !== undefined) {
      this._pinLockEnabled = params.pinLockEnabled;
    }
    if (params.aiProvider !== undefined) {
      this._aiProvider = params.aiProvider === 'ollama' ? 'ollama' : 'gemini';
    }
    if (params.ollamaBaseUrl !== undefined) {
      this._ollamaBaseUrl = params.ollamaBaseUrl.trim() || DEFAULT_OLLAMA_BASE_URL;
    }
    if (params.ollamaModel !== undefined) {
      this._ollamaModel = params.ollamaModel.trim();
    }
    if (params.ollamaFallbackOnQuota !== undefined) {
      this._ollamaFallbackOnQuota = Boolean(params.ollamaFallbackOnQuota);
    }
    if (params.ollamaOptions !== undefined) {
      this._ollamaOptions = normalizeOllamaRuntimeOptions(params.ollamaOptions);
    }

    const event: DomainEvent = {
      eventId: `evt-settings-updated-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'LocalDeviceSettingsUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: {
        deviceId: this.id,
        fontScalePercent: this._fontScalePercent,
        themeMode: this._themeMode,
        layoutDensity: this._layoutDensity,
      },
    };
    this.addDomainEvent(event);
  }

  public resetOllamaOptions(): void {
    this._ollamaOptions = createDefaultOllamaRuntimeOptions();
    this.updatePreferences({});
  }

  public static createDefault(deviceId: string): LocalDeviceSettings {
    return new LocalDeviceSettings(deviceId, {
      fontScalePercent: 100,
      themeMode: 'light',
      layoutDensity: 'comfortable',
      readingFontFamily: 'inter',
      backupIntervalMinutes: 30,
      pinLockEnabled: false,
    });
  }

  private static validateFontScale(fontScale: number): void {
    if (
      typeof fontScale !== 'number' ||
      isNaN(fontScale) ||
      fontScale < 85 ||
      fontScale > 150
    ) {
      throw new InvariantViolationException(
        'UI-01',
        `fontScalePercent must be between 85 and 150 percent. Received: ${fontScale}`
      );
    }
  }

  private static validateThemeMode(mode: string): void {
    if (mode !== 'light' && mode !== 'dark' && mode !== 'high_contrast') {
      throw new InvariantViolationException(
        'UI-01',
        `Invalid themeMode: '${mode}'. Allowed: 'light', 'dark', 'high_contrast'.`
      );
    }
  }

  private static validateLayoutDensity(density: string): void {
    if (density !== 'compact' && density !== 'comfortable' && density !== 'spacious') {
      throw new InvariantViolationException(
        'UI-01',
        `Invalid layoutDensity: '${density}'. Allowed: 'compact', 'comfortable', 'spacious'.`
      );
    }
  }
}
