import { ValueObject } from './ValueObject';
import { InvariantViolationException } from './DomainException';

export interface SyncMetadataProps {
  readonly syncRevision: string;
  readonly syncBaseRevision: string | null;
  readonly syncContentHash: string;
  readonly updatedAt: string;
}

export class SyncMetadata extends ValueObject<SyncMetadataProps> {
  constructor(props: SyncMetadataProps) {
    if (!props.syncRevision || typeof props.syncRevision !== 'string' || props.syncRevision.trim().length === 0) {
      throw new InvariantViolationException('Y-01', 'syncRevision cannot be empty');
    }
    if (!props.syncContentHash || typeof props.syncContentHash !== 'string' || props.syncContentHash.trim().length === 0) {
      throw new InvariantViolationException('Y-02', 'syncContentHash cannot be empty');
    }
    if (!props.updatedAt || typeof props.updatedAt !== 'string') {
      throw new InvariantViolationException('Y-01', 'updatedAt cannot be empty');
    }
    super(props);
  }

  public get syncRevision(): string {
    return this.props.syncRevision;
  }

  public get syncBaseRevision(): string | null {
    return this.props.syncBaseRevision;
  }

  public get syncContentHash(): string {
    return this.props.syncContentHash;
  }

  public get updatedAt(): string {
    return this.props.updatedAt;
  }

  public static createInitial(
    syncRevision: string,
    syncContentHash: string,
    updatedAt: string = new Date().toISOString()
  ): SyncMetadata {
    return new SyncMetadata({
      syncRevision,
      syncBaseRevision: null,
      syncContentHash,
      updatedAt,
    });
  }

  public advance(
    nextRevision: string,
    nextContentHash: string,
    updatedAt: string = new Date().toISOString()
  ): SyncMetadata {
    if (nextRevision <= this.props.syncRevision) {
      throw new InvariantViolationException(
        'Y-01',
        `nextRevision (${nextRevision}) must be strictly greater than current revision (${this.props.syncRevision})`
      );
    }
    return new SyncMetadata({
      syncRevision: nextRevision,
      syncBaseRevision: this.props.syncRevision,
      syncContentHash: nextContentHash,
      updatedAt,
    });
  }
}
