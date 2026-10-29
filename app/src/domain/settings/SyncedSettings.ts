import { AggregateRoot } from '../shared/AggregateRoot';
import { SyncMetadata } from '../shared/SyncMetadata';
import { InvariantViolationException } from '../shared/DomainException';
import { DomainEvent } from '../shared/DomainEvent';

export interface SyncedSettingsProps {
  dailyTargetMinutes: number;
  dailyQuestionGoal: number;
  autoBackupFrequency: string;
  trashRetentionDays: number;
  syncMetadata: SyncMetadata;
}

export class SyncedSettings extends AggregateRoot<string> {
  private _dailyTargetMinutes: number;
  private _dailyQuestionGoal: number;
  private _autoBackupFrequency: string;
  private _trashRetentionDays: number;
  private _syncMetadata: SyncMetadata;

  constructor(id: string = 'synced_settings', props: SyncedSettingsProps) {
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      throw new InvariantViolationException('SEC-01', 'id cannot be empty');
    }
    super(id.trim());

    SyncedSettings.validateDailyQuestionGoal(props.dailyQuestionGoal);
    SyncedSettings.validateTrashRetentionDays(props.trashRetentionDays);
    SyncedSettings.validateDailyTargetMinutes(props.dailyTargetMinutes);

    this._dailyTargetMinutes = props.dailyTargetMinutes;
    this._dailyQuestionGoal = props.dailyQuestionGoal;
    this._autoBackupFrequency = props.autoBackupFrequency || 'daily';
    this._trashRetentionDays = props.trashRetentionDays;
    this._syncMetadata = props.syncMetadata;
  }

  public get dailyTargetMinutes(): number {
    return this._dailyTargetMinutes;
  }

  public get dailyQuestionGoal(): number {
    return this._dailyQuestionGoal;
  }

  public get autoBackupFrequency(): string {
    return this._autoBackupFrequency;
  }

  public get trashRetentionDays(): number {
    return this._trashRetentionDays;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  public updateSettings(
    params: {
      dailyTargetMinutes?: number;
      dailyQuestionGoal?: number;
      autoBackupFrequency?: string;
      trashRetentionDays?: number;
    },
    nextRevision: string,
    nextContentHash: string
  ): void {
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
    if (params.autoBackupFrequency !== undefined) {
      this._autoBackupFrequency = params.autoBackupFrequency;
    }

    this._syncMetadata = this._syncMetadata.advance(nextRevision, nextContentHash);

    const event: DomainEvent = {
      eventId: `evt-synced-settings-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      eventName: 'SyncedSettingsUpdated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: {
        dailyTargetMinutes: this._dailyTargetMinutes,
        dailyQuestionGoal: this._dailyQuestionGoal,
        autoBackupFrequency: this._autoBackupFrequency,
        trashRetentionDays: this._trashRetentionDays,
        syncRevision: this._syncMetadata.syncRevision,
      },
    };
    this.addDomainEvent(event);
  }

  public static createDefault(id: string = 'synced_settings', initialRevision: string, initialHash: string): SyncedSettings {
    const metadata = SyncMetadata.createInitial(initialRevision, initialHash);
    return new SyncedSettings(id, {
      dailyTargetMinutes: 60,
      dailyQuestionGoal: 20,
      autoBackupFrequency: 'daily',
      trashRetentionDays: 30,
      syncMetadata: metadata,
    });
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
