import { DomainEvent } from '../../shared/DomainEvent';
import { WeakPointSeverityLevel } from '../WeakPointModels';

export interface WeakPointIdentifiedEvent extends DomainEvent {
  readonly eventName: 'WeakPointIdentifiedEvent';
  readonly payload: {
    readonly weakPointId: string;
    readonly nodeRefId: string;
    readonly severityScore: number;
    readonly severityLevel: WeakPointSeverityLevel;
    readonly identifiedAt: string;
  };
}

export interface WeakPointRecoveredEvent extends DomainEvent {
  readonly eventName: 'WeakPointRecoveredEvent';
  readonly payload: {
    readonly weakPointId: string;
    readonly nodeRefId: string;
    readonly recoveredAt: string;
  };
}

export interface WeakPointUpdatedEvent extends DomainEvent {
  readonly eventName: 'WeakPointUpdatedEvent';
  readonly payload: {
    readonly weakPointId: string;
    readonly nodeRefId: string;
    readonly severityScore: number;
    readonly severityLevel: WeakPointSeverityLevel;
    readonly consecutiveCorrect: number;
    readonly updatedAt: string;
  };
}
