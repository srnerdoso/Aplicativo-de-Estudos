import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { DomainEvent } from '../shared/DomainEvent';

export type ThemeMode = 'light' | 'dark' | 'high_contrast';
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious';
export type ReadingFontFamily = 'inter' | 'lexend';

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
}

export class LocalDeviceSettings extends AggregateRoot<string> {
  private _fontScalePercent: number;
  private _themeMode: ThemeMode;
  private _layoutDensity: LayoutDensity;
  private _readingFontFamily: ReadingFontFamily;
  private _backupIntervalMinutes: number;
  private _pinLockEnabled: boolean;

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
