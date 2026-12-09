import { AggregateRoot } from '../shared/AggregateRoot';
import { SyncMetadata } from '../shared/SyncMetadata';
import { InvariantViolationException } from '../shared/DomainException';
import { DomainEvent } from '../shared/DomainEvent';

export type SyncedCorrectionTiming = 'after_each_question' | 'on_finish';

export interface WeakPointDetectionConfigDto {
  readonly errorRateWeight: number;
  readonly recencyWeight: number;
  readonly difficultyWeight: number;
  readonly minSampleSize: number;
}

export const DEFAULT_WEAK_POINT_CONFIG: WeakPointDetectionConfigDto = {
  errorRateWeight: 0.5,
  recencyWeight: 0.3,
  difficultyWeight: 0.2,
  minSampleSize: 3,
};

export interface SyncedSettingsProps {
  activeAiProviderId: string;
  globalAiModelId: string;
  defaultCorrectionTiming: SyncedCorrectionTiming;
  weakPointConfig: WeakPointDetectionConfigDto;
  trashRetentionDays: number;
  autoSyncEnabled: boolean;
  ragAutoIndexEnabled: boolean;
  notificationsEnabled: boolean;
  dailyTargetMinutes: number;
  dailyQuestionGoal: number;
  syncMetadata: SyncMetadata;
}

export class SyncedSettings extends AggregateRoot<string> {
  private _activeAiProviderId: string;
  private _globalAiModelId: string;
  private _defaultCorrectionTiming: SyncedCorrectionTiming;
  private _weakPointConfig: WeakPointDetectionConfigDto;
  private _trashRetentionDays: number;
  private _autoSyncEnabled: boolean;
  private _ragAutoIndexEnabled: boolean;
  private _notificationsEnabled: boolean;
  private _dailyTargetMinutes: number;
  private _dailyQuestionGoal: number;
  private _syncMetadata: SyncMetadata;

  constructor(id: string = 'synced_settings', props: SyncedSettingsProps) {
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      throw new InvariantViolationException('SEC-01', 'id cannot be empty');
    }
    super(id.trim());

    SyncedSettings.validateNonEmptyString(props.activeAiProviderId, 'activeAiProviderId');
    SyncedSettings.validateNonEmptyString(props.globalAiModelId, 'globalAiModelId');
    SyncedSettings.validateCorrectionTiming(props.defaultCorrectionTiming);
    SyncedSettings.validateWeakPointConfig(props.weakPointConfig);
    SyncedSettings.validateDailyQuestionGoal(props.dailyQuestionGoal);
    SyncedSettings.validateTrashRetentionDays(props.trashRetentionDays);
    SyncedSettings.validateDailyTargetMinutes(props.dailyTargetMinutes);

    this._activeAiProviderId = props.activeAiProviderId.trim();
    this._globalAiModelId = props.globalAiModelId.trim();
    this._defaultCorrectionTiming = props.defaultCorrectionTiming;
    this._weakPointConfig = { ...props.weakPointConfig };
    this._trashRetentionDays = props.trashRetentionDays;
    this._autoSyncEnabled = Boolean(props.autoSyncEnabled);
    this._ragAutoIndexEnabled = Boolean(props.ragAutoIndexEnabled);
    this._notificationsEnabled = Boolean(props.notificationsEnabled);
    this._dailyTargetMinutes = props.dailyTargetMinutes;
    this._dailyQuestionGoal = props.dailyQuestionGoal;
    this._syncMetadata = props.syncMetadata;
  }

  public get activeAiProviderId(): string {
    return this._activeAiProviderId;
  }

  public get globalAiModelId(): string {
    return this._globalAiModelId;
  }

  public get defaultCorrectionTiming(): SyncedCorrectionTiming {
    return this._defaultCorrectionTiming;
  }

  public get weakPointConfig(): WeakPointDetectionConfigDto {
    return { ...this._weakPointConfig };
  }

  public get trashRetentionDays(): number {
    return this._trashRetentionDays;
  }

  public get autoSyncEnabled(): boolean {
    return this._autoSyncEnabled;
  }

  public get ragAutoIndexEnabled(): boolean {
    return this._ragAutoIndexEnabled;
  }

  public get notificationsEnabled(): boolean {
    return this._notificationsEnabled;
  }

  public get dailyTargetMinutes(): number {
    return this._dailyTargetMinutes;
  }

  public get dailyQuestionGoal(): number {
    return this._dailyQuestionGoal;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  public updateSettings(
    params: {
      activeAiProviderId?: string;
      globalAiModelId?: string;
      defaultCorrectionTiming?: SyncedCorrectionTiming;
      weakPointConfig?: WeakPointDetectionConfigDto;
      trashRetentionDays?: number;
      autoSyncEnabled?: boolean;
      ragAutoIndexEnabled?: boolean;
      notificationsEnabled?: boolean;
      dailyTargetMinutes?: number;
      dailyQuestionGoal?: number;
    },
    nextRevision: string,
    nextContentHash: string
  ): void {
    if (params.activeAiProviderId !== undefined) {
      SyncedSettings.validateNonEmptyString(params.activeAiProviderId, 'activeAiProviderId');
      this._activeAiProviderId = params.activeAiProviderId.trim();
    }
    if (params.globalAiModelId !== undefined) {
      SyncedSettings.validateNonEmptyString(params.globalAiModelId, 'globalAiModelId');
      this._globalAiModelId = params.globalAiModelId.trim();
    }
    if (params.defaultCorrectionTiming !== undefined) {
      SyncedSettings.validateCorrectionTiming(params.defaultCorrectionTiming);
      this._defaultCorrectionTiming = params.defaultCorrectionTiming;
    }
    if (params.weakPointConfig !== undefined) {
      SyncedSettings.validateWeakPointConfig(params.weakPointConfig);
      this._weakPointConfig = { ...params.weakPointConfig };
    }
    if (params.dailyTargetMinutes !== undefined) {
      SyncedSettings.validateDailyTargetMinutes(params.dailyTargetMinutes);
      this._dailyTargetMinutes = params.dailyTargetMinutes;
    }
    if (params.dailyQuestionGoal !== undefined) {
      SyncedSettings.validateDailyQuestionGoal(params.dailyQuestionGoal);
      this._dailyQuestionGoal = params.dailyQuestionGoal;
    }
    if (params.trashRetentionDays !== undefined) {
      SyncedSettings.validateTrashRetentionDays(params.trashRetentionDays);
      this._trashRetentionDays = params.trashRetentionDays;
    }
    if (params.autoSyncEnabled !== undefined) {
      this._autoSyncEnabled = Boolean(params.autoSyncEnabled);
    }
    if (params.ragAutoIndexEnabled !== undefined) {
      this._ragAutoIndexEnabled = Boolean(params.ragAutoIndexEnabled);
    }
    if (params.notificationsEnabled !== undefined) {
      this._notificationsEnabled = Boolean(params.notificationsEnabled);
    }

    this._syncMetadata = this._syncMetadata.advance(nextRevision, nextContentHash);

    const event: DomainEvent = {
      eventId: `evt-synced-settings-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'SyncedSettingsUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: this.toRecord(),
    };
    this.addDomainEvent(event);
  }

  public toRecord(): Record<string, unknown> {
    return {
      id: this.id,
      activeAiProviderId: this._activeAiProviderId,
      globalAiModelId: this._globalAiModelId,
      defaultCorrectionTiming: this._defaultCorrectionTiming,
      weakPointConfig: { ...this._weakPointConfig },
      trashRetentionDays: this._trashRetentionDays,
      autoSyncEnabled: this._autoSyncEnabled,
      ragAutoIndexEnabled: this._ragAutoIndexEnabled,
      notificationsEnabled: this._notificationsEnabled,
      dailyTargetMinutes: this._dailyTargetMinutes,
      dailyQuestionGoal: this._dailyQuestionGoal,
      syncRevision: this._syncMetadata.syncRevision,
      syncBaseRevision: this._syncMetadata.syncBaseRevision,
      syncContentHash: this._syncMetadata.syncContentHash,
      updatedAt: this._syncMetadata.updatedAt,
    };
  }

  public static createDefault(
    id: string = 'synced_settings',
    initialRevision: string,
    initialHash: string
  ): SyncedSettings {
    const metadata = SyncMetadata.createInitial(initialRevision, initialHash);
    return new SyncedSettings(id, {
      activeAiProviderId: 'gemini',
      globalAiModelId: 'gemini-2.5-flash',
      defaultCorrectionTiming: 'on_finish',
      weakPointConfig: { ...DEFAULT_WEAK_POINT_CONFIG },
      trashRetentionDays: 30,
      autoSyncEnabled: true,
      ragAutoIndexEnabled: true,
      notificationsEnabled: true,
      dailyTargetMinutes: 60,
      dailyQuestionGoal: 20,
      syncMetadata: metadata,
    });
  }

  private static validateNonEmptyString(val: string, fieldName: string): void {
    if (!val || typeof val !== 'string' || val.trim().length === 0) {
      throw new InvariantViolationException('AI-01', `${fieldName} cannot be empty`);
    }
  }

  private static validateCorrectionTiming(timing: SyncedCorrectionTiming): void {
    if (timing !== 'after_each_question' && timing !== 'on_finish') {
      throw new InvariantViolationException(
        'S-02',
        `defaultCorrectionTiming must be 'after_each_question' or 'on_finish'. Received: ${String(timing)}`
      );
    }
  }

  private static validateWeakPointConfig(config: WeakPointDetectionConfigDto): void {
    if (
      !config ||
      typeof config.errorRateWeight !== 'number' ||
      typeof config.recencyWeight !== 'number' ||
      typeof config.difficultyWeight !== 'number' ||
      config.errorRateWeight < 0 ||
      config.recencyWeight < 0 ||
      config.difficultyWeight < 0 ||
      config.errorRateWeight + config.recencyWeight + config.difficultyWeight <= 0
    ) {
      throw new InvariantViolationException(
        'W-01',
        'weakPointConfig weights must be non-negative and sum to > 0'
      );
    }
    if (!Number.isInteger(config.minSampleSize) || config.minSampleSize < 1) {
      throw new InvariantViolationException(
        'W-01',
        `weakPointConfig.minSampleSize must be an integer >= 1. Received: ${config.minSampleSize}`
      );
    }
  }

  private static validateDailyQuestionGoal(goal: number): void {
    if (typeof goal !== 'number' || !Number.isInteger(goal) || goal < 1 || goal > 500) {
      throw new InvariantViolationException(
        'P-01',
        `dailyQuestionGoal must be an integer between 1 and 500. Received: ${goal}`
      );
    }
  }

  private static validateTrashRetentionDays(days: number): void {
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365) {
      throw new InvariantViolationException(
        'L-04',
        `trashRetentionDays must be an integer between 1 and 365. Received: ${days}`
      );
    }
  }

  private static validateDailyTargetMinutes(minutes: number): void {
    if (typeof minutes !== 'number' || minutes < 0 || minutes > 1440) {
      throw new InvariantViolationException(
        'UI-01',
        `dailyTargetMinutes must be between 0 and 1440. Received: ${minutes}`
      );
    }
  }
}
