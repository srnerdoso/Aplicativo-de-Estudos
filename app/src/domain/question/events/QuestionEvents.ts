import { DomainEvent } from '../../shared/DomainEvent';
import { QuestionStatus } from '../QuestionSnapshot';

export interface QuestionCreatedEvent extends DomainEvent {
  readonly eventName: 'QuestionCreated';
  readonly questionType: string;
  readonly difficulty: string;
  readonly status: QuestionStatus;
  readonly isDraft: boolean;
}

export interface QuestionActivatedEvent extends DomainEvent {
  readonly eventName: 'QuestionActivated';
  readonly version: number;
}

export interface QuestionContentEditedEvent extends DomainEvent {
  readonly eventName: 'QuestionContentEdited';
  readonly previousVersion: number;
  readonly newVersion: number;
}

export interface QuestionStatusChangedEvent extends DomainEvent {
  readonly eventName: 'QuestionStatusChanged';
  readonly previousStatus: QuestionStatus;
  readonly newStatus: QuestionStatus;
  readonly reason?: string;
}

export interface QuestionTrashedEvent extends DomainEvent {
  readonly eventName: 'QuestionTrashed';
  readonly trashBatchId: string;
  readonly deletedAt: string;
}

export interface QuestionRestoredEvent extends DomainEvent {
  readonly eventName: 'QuestionRestored';
}

export interface QuestionRejectedEvent extends DomainEvent {
  readonly eventName: 'QuestionRejected';
  readonly trashBatchId: string;
  readonly deletedAt: string;
}
