import { ValueObject } from './ValueObject';
import { InvariantViolationException } from './DomainException';

export type LifecycleStatus = 'active' | 'trashed' | 'purged';

export const LifecycleStatusValues = {
  ACTIVE: 'active' as const,
  TRASHED: 'trashed' as const,
  PURGED: 'purged' as const,
};

export interface LifecycleStateProps {
  readonly status: LifecycleStatus;
  readonly deletedAt: string | null;
  readonly trashBatchId: string | null;
}

export class LifecycleState extends ValueObject<LifecycleStateProps> {
  constructor(props: LifecycleStateProps) {
    if (props.status === 'active') {
      if (props.deletedAt !== null || props.trashBatchId !== null) {
        throw new InvariantViolationException(
          'L-01',
          'Active lifecycle state cannot have deletedAt or trashBatchId'
        );
      }
    } else if (props.status === 'trashed') {
      if (!props.deletedAt || !props.trashBatchId) {
        throw new InvariantViolationException(
          'L-01',
          'Trashed lifecycle state must have non-empty deletedAt and trashBatchId'
        );
      }
    } else if (props.status === 'purged') {
      if (!props.deletedAt) {
        throw new InvariantViolationException(
          'L-01',
          'Purged lifecycle state must have non-empty deletedAt'
        );
      }
    } else {
      throw new InvariantViolationException(
        'L-01',
        `Unknown lifecycle status: ${(props as { status: unknown }).status}`
      );
    }
    super(props);
  }

  public get status(): LifecycleStatus {
    return this.props.status;
  }

  public get deletedAt(): string | null {
    return this.props.deletedAt;
  }

  public get trashBatchId(): string | null {
    return this.props.trashBatchId;
  }

  public isActive(): boolean {
    return this.props.status === 'active';
  }

  public isTrashed(): boolean {
    return this.props.status === 'trashed';
  }

  public isPurged(): boolean {
    return this.props.status === 'purged';
  }

  public static active(): LifecycleState {
    return new LifecycleState({
      status: 'active',
      deletedAt: null,
      trashBatchId: null,
    });
  }

  public static trashed(deletedAt: string, trashBatchId: string): LifecycleState {
    return new LifecycleState({
      status: 'trashed',
      deletedAt,
      trashBatchId,
    });
  }

  public static purged(deletedAt: string = new Date().toISOString(), trashBatchId: string | null = null): LifecycleState {
    return new LifecycleState({
      status: 'purged',
      deletedAt,
      trashBatchId,
    });
  }

  public moveToTrash(deletedAt: string, trashBatchId: string): LifecycleState {
    if (this.props.status !== 'active') {
      throw new InvariantViolationException(
        'L-01',
        `Cannot move to trash: state is currently '${this.props.status}'`
      );
    }
    return LifecycleState.trashed(deletedAt, trashBatchId);
  }

  public restore(): LifecycleState {
    if (this.props.status !== 'trashed') {
      throw new InvariantViolationException(
        'L-02',
        `Cannot restore: state is currently '${this.props.status}' (must be 'trashed')`
      );
    }
    return LifecycleState.active();
  }

  public purge(purgedAt: string = new Date().toISOString()): LifecycleState {
    return LifecycleState.purged(purgedAt, this.props.trashBatchId);
  }
}
