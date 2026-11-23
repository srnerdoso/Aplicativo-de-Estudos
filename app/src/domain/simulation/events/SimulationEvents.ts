import { DomainEvent } from '../../shared/DomainEvent';

export interface SimulationCreatedEvent extends DomainEvent {
  readonly eventName: 'SimulationCreatedEvent';
  readonly payload: {
    readonly simulationId: string;
    readonly title: string;
    readonly mode: 'manual' | 'criteria' | 'recovery';
    readonly questionCount: number;
  };
}

export interface SimulationUpdatedEvent extends DomainEvent {
  readonly eventName: 'SimulationUpdatedEvent';
  readonly payload: {
    readonly simulationId: string;
    readonly title: string;
    readonly mode: 'manual' | 'criteria' | 'recovery';
    readonly questionCount: number;
    readonly updatedAt: string;
  };
}

export interface SimulationTrashedEvent extends DomainEvent {
  readonly eventName: 'SimulationTrashedEvent';
  readonly payload: {
    readonly simulationId: string;
    readonly trashBatchId: string;
    readonly deletedAt: string;
  };
}

export interface SimulationRestoredEvent extends DomainEvent {
  readonly eventName: 'SimulationRestoredEvent';
  readonly payload: {
    readonly simulationId: string;
  };
}

export interface AttemptStartedEvent extends DomainEvent {
  readonly eventName: 'AttemptStartedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly simulationId: string;
    readonly totalQuestions: number;
    readonly startedAt: string;
  };
}

export interface AttemptPausedEvent extends DomainEvent {
  readonly eventName: 'AttemptPausedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly elapsedSeconds: number;
  };
}

export interface AttemptResumedEvent extends DomainEvent {
  readonly eventName: 'AttemptResumedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly resumedAt: string;
  };
}

export interface AttemptFinishedEvent extends DomainEvent {
  readonly eventName: 'AttemptFinishedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly simulationId: string;
    readonly scorePercentage: number;
    readonly correctCount: number;
    readonly totalQuestions: number;
    readonly elapsedSeconds: number;
    readonly finishedAt: string;
  };
}

export interface AttemptScoreAmendedEvent extends DomainEvent {
  readonly eventName: 'AttemptScoreAmendedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly revisionId: string;
    readonly questionId: string;
    readonly previousIsCorrect: boolean;
    readonly newIsCorrect: boolean;
    readonly previousScore: number;
    readonly newScore: number;
    readonly scorePercentage: number;
    readonly reason: string;
    readonly amendedAt: string;
  };
}

export interface AttemptTrashedEvent extends DomainEvent {
  readonly eventName: 'AttemptTrashedEvent';
  readonly payload: {
    readonly attemptId: string;
    readonly trashBatchId: string;
    readonly deletedAt: string;
  };
}
