import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import { SelectionCriteria } from './SelectionCriteria';
import {
  SimulationCreatedEvent,
  SimulationRestoredEvent,
  SimulationTrashedEvent,
  SimulationUpdatedEvent,
} from './events/SimulationEvents';

export type SimulationMode = 'manual' | 'criteria' | 'recovery';
export type CorrectionTiming = 'after_each_question' | 'on_finish';

export interface CreateManualSimulationProps {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly questionIds: ReadonlyArray<string>;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
  readonly syncMetadata: SyncMetadata;
  readonly createdAt?: string;
}

export interface CreateCriteriaSimulationProps {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly criteria: SelectionCriteria;
  readonly questionIds?: ReadonlyArray<string>;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
  readonly mode?: 'criteria' | 'recovery';
  readonly syncMetadata: SyncMetadata;
  readonly createdAt?: string;
}

export interface ReconstituteSimulationProps {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly mode: SimulationMode;
  readonly selectionCriteria: SelectionCriteria | null;
  readonly fixedQuestionIds: ReadonlyArray<string>;
  readonly timeLimitSeconds: number | null;
  readonly correctionTiming: CorrectionTiming;
  readonly lifecycle: LifecycleState;
  readonly syncMetadata: SyncMetadata;
  readonly createdAt: string;
}

export interface UpdateSimulationProps {
  readonly title?: string;
  readonly description?: string;
  readonly mode?: SimulationMode;
  readonly questionIds?: ReadonlyArray<string>;
  readonly criteria?: SelectionCriteria | null;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
  readonly syncMetadata: SyncMetadata;
  readonly updatedAt?: string;
}

export class Simulation extends AggregateRoot<string> {
  private _title: string;
  private _description: string;
  private _mode: SimulationMode;
  private _selectionCriteria: SelectionCriteria | null;
  private _fixedQuestionIds: string[];
  private _timeLimitSeconds: number | null;
  private _correctionTiming: CorrectionTiming;
  private _lifecycle: LifecycleState;
  private _syncMetadata: SyncMetadata;
  private readonly _createdAt: string;

  private constructor(props: ReconstituteSimulationProps) {
    super(props.id);
    this._title = props.title;
    this._description = props.description;
    this._mode = props.mode;
    this._selectionCriteria = props.selectionCriteria;
    this._fixedQuestionIds = [...props.fixedQuestionIds];
    this._timeLimitSeconds = props.timeLimitSeconds;
    this._correctionTiming = props.correctionTiming;
    this._lifecycle = props.lifecycle;
    this._syncMetadata = props.syncMetadata;
    this._createdAt = props.createdAt;
  }

  public static createManual(props: CreateManualSimulationProps): Simulation {
    const trimmedTitle = props.title ? props.title.trim() : '';
    if (!trimmedTitle || trimmedTitle.length > 100) {
      throw new InvariantViolationException(
        'S-01',
        `Simulation title must be between 1 and 100 characters, got ${trimmedTitle.length}.`
      );
    }

    if (!props.questionIds || props.questionIds.length === 0) {
      throw new InvariantViolationException(
        'S-02',
        'Manual simulation requires at least 1 question.'
      );
    }

    const unique = new Set(props.questionIds);
    if (unique.size !== props.questionIds.length) {
      throw new InvariantViolationException(
        'S-01',
        'Manual simulation fixedQuestionIds cannot contain duplicate IDs.'
      );
    }

    if (props.timeLimitSeconds !== undefined && props.timeLimitSeconds !== null) {
      if (props.timeLimitSeconds <= 0) {
        throw new InvariantViolationException(
          'S-04',
          `Simulation timeLimitSeconds must be greater than 0, got ${props.timeLimitSeconds}.`
        );
      }
    }

    const now = props.createdAt ?? new Date().toISOString();
    const sim = new Simulation({
      id: props.id,
      title: trimmedTitle,
      description: props.description ?? '',
      mode: 'manual',
      selectionCriteria: null,
      fixedQuestionIds: [...props.questionIds],
      timeLimitSeconds: props.timeLimitSeconds ?? null,
      correctionTiming: props.correctionTiming ?? 'on_finish',
      lifecycle: LifecycleState.active(),
      syncMetadata: props.syncMetadata,
      createdAt: now,
    });

    const event: SimulationCreatedEvent = {
      eventId: `evt-sim-created-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'SimulationCreatedEvent',
      aggregateId: sim.id,
      occurredAt: now,
      payload: {
        simulationId: sim.id,
        title: sim.title,
        mode: 'manual',
        questionCount: sim.fixedQuestionIds.length,
      },
    };
    sim.addDomainEvent(event);

    return sim;
  }

  public static createCriteria(props: CreateCriteriaSimulationProps): Simulation {
    const trimmedTitle = props.title ? props.title.trim() : '';
    if (!trimmedTitle || trimmedTitle.length > 100) {
      throw new InvariantViolationException(
        'S-01',
        `Simulation title must be between 1 and 100 characters, got ${trimmedTitle.length}.`
      );
    }

    if (props.timeLimitSeconds !== undefined && props.timeLimitSeconds !== null) {
      if (props.timeLimitSeconds <= 0) {
        throw new InvariantViolationException(
          'S-04',
          `Simulation timeLimitSeconds must be greater than 0, got ${props.timeLimitSeconds}.`
        );
      }
    }

    const now = props.createdAt ?? new Date().toISOString();
    const mode = props.mode ?? 'criteria';
    const selectedQuestionIds = props.questionIds ? [...props.questionIds] : [];
    const sim = new Simulation({
      id: props.id,
      title: trimmedTitle,
      description: props.description ?? '',
      mode,
      selectionCriteria: props.criteria,
      fixedQuestionIds: selectedQuestionIds,
      timeLimitSeconds: props.timeLimitSeconds ?? null,
      correctionTiming: props.correctionTiming ?? 'on_finish',
      lifecycle: LifecycleState.active(),
      syncMetadata: props.syncMetadata,
      createdAt: now,
    });

    const event: SimulationCreatedEvent = {
      eventId: `evt-sim-created-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'SimulationCreatedEvent',
      aggregateId: sim.id,
      occurredAt: now,
      payload: {
        simulationId: sim.id,
        title: sim.title,
        mode,
        questionCount: props.criteria.requestedCount,
      },
    };
    sim.addDomainEvent(event);

    return sim;
  }

  public static reconstitute(props: ReconstituteSimulationProps): Simulation {
    return new Simulation(props);
  }

  public clone(): Simulation {
    return Simulation.reconstitute({
      id: this.id,
      title: this._title,
      description: this._description,
      mode: this._mode,
      selectionCriteria: this._selectionCriteria
        ? SelectionCriteria.create({ ...this._selectionCriteria.props })
        : null,
      fixedQuestionIds: [...this._fixedQuestionIds],
      timeLimitSeconds: this._timeLimitSeconds,
      correctionTiming: this._correctionTiming,
      lifecycle: this._lifecycle,
      syncMetadata: this._syncMetadata,
      createdAt: this._createdAt,
    });
  }

  public get title(): string {
    return this._title;
  }

  public get description(): string {
    return this._description;
  }

  public get mode(): SimulationMode {
    return this._mode;
  }

  public get selectionCriteria(): SelectionCriteria | null {
    return this._selectionCriteria;
  }

  public get fixedQuestionIds(): ReadonlyArray<string> {
    return this._fixedQuestionIds;
  }

  public get timeLimitSeconds(): number | null {
    return this._timeLimitSeconds;
  }

  public get correctionTiming(): CorrectionTiming {
    return this._correctionTiming;
  }

  public get lifecycle(): LifecycleState {
    return this._lifecycle;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  public get createdAt(): string {
    return this._createdAt;
  }

  public update(props: UpdateSimulationProps): void {
    if (!this._lifecycle.isActive()) {
      throw new InvariantViolationException(
        'S-01',
        'Cannot update a trashed simulation.'
      );
    }

    const nextTitle = props.title !== undefined ? props.title.trim() : this._title;
    if (!nextTitle || nextTitle.length > 100) {
      throw new InvariantViolationException(
        'S-01',
        `Simulation title must be between 1 and 100 characters, got ${nextTitle.length}.`
      );
    }

    const nextTimeLimit =
      props.timeLimitSeconds !== undefined ? props.timeLimitSeconds : this._timeLimitSeconds;
    if (nextTimeLimit !== null && nextTimeLimit <= 0) {
      throw new InvariantViolationException(
        'S-04',
        `Simulation timeLimitSeconds must be greater than 0, got ${nextTimeLimit}.`
      );
    }

    const nextMode = props.mode ?? this._mode;
    let nextQuestionIds: string[];
    let nextCriteria: SelectionCriteria | null;

    if (nextMode === 'manual') {
      nextQuestionIds =
        props.questionIds !== undefined ? [...props.questionIds] : [...this._fixedQuestionIds];
      if (nextQuestionIds.length === 0) {
        throw new InvariantViolationException(
          'S-02',
          'Manual simulation requires at least 1 question.'
        );
      }
      if (new Set(nextQuestionIds).size !== nextQuestionIds.length) {
        throw new InvariantViolationException(
          'S-01',
          'Manual simulation fixedQuestionIds cannot contain duplicate IDs.'
        );
      }
      nextCriteria = null;
    } else {
      nextCriteria =
        props.criteria !== undefined ? props.criteria : this._selectionCriteria;
      if (!nextCriteria || nextCriteria.requestedCount < 1) {
        throw new InvariantViolationException(
          'S-05',
          'Criteria simulation requires valid SelectionCriteria with requestedCount >= 1.'
        );
      }
      nextQuestionIds =
        props.questionIds !== undefined ? [...props.questionIds] : [...this._fixedQuestionIds];
      if (new Set(nextQuestionIds).size !== nextQuestionIds.length) {
        throw new InvariantViolationException(
          'S-01',
          'Simulation fixedQuestionIds cannot contain duplicate IDs.'
        );
      }
    }

    const updatedAt = props.updatedAt ?? props.syncMetadata.updatedAt ?? new Date().toISOString();

    this._title = nextTitle;
    this._description = props.description !== undefined ? props.description : this._description;
    this._mode = nextMode;
    this._selectionCriteria = nextCriteria;
    this._fixedQuestionIds = nextQuestionIds;
    this._timeLimitSeconds = nextTimeLimit;
    this._correctionTiming = props.correctionTiming ?? this._correctionTiming;
    this._syncMetadata = props.syncMetadata;

    const event: SimulationUpdatedEvent = {
      eventId: `evt-sim-updated-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'SimulationUpdatedEvent',
      aggregateId: this.id,
      occurredAt: updatedAt,
      payload: {
        simulationId: this.id,
        title: this._title,
        mode: this._mode,
        questionCount:
          this._mode === 'manual'
            ? this._fixedQuestionIds.length
            : (this._selectionCriteria?.requestedCount ?? this._fixedQuestionIds.length),
        updatedAt,
      },
    };
    this.addDomainEvent(event);
  }

  public moveToTrash(deletedAt: string, trashBatchId: string): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, trashBatchId);
    const event: SimulationTrashedEvent = {
      eventId: `evt-sim-trashed-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'SimulationTrashedEvent',
      aggregateId: this.id,
      occurredAt: deletedAt,
      payload: {
        simulationId: this.id,
        trashBatchId,
        deletedAt,
      },
    };
    this.addDomainEvent(event);
  }

  public restore(): void {
    this._lifecycle = this._lifecycle.restore();
    const event: SimulationRestoredEvent = {
      eventId: `evt-sim-restored-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      eventName: 'SimulationRestoredEvent',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      payload: {
        simulationId: this.id,
      },
    };
    this.addDomainEvent(event);
  }
}
