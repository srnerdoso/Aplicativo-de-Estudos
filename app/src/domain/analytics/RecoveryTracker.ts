import { WeakPointRecoveryStatus } from './WeakPointModels';

export interface RecoveryTrackerProps {
  readonly id?: string;
  readonly nodeRefId: string;
  consecutiveCorrect: number;
  accumulatedPoints: number;
  status: WeakPointRecoveryStatus;
  lastEvaluatedAt?: string;
}

export class RecoveryTracker {
  public readonly id: string;
  public readonly nodeRefId: string;
  private _consecutiveCorrect: number;
  private _accumulatedPoints: number;
  private _status: WeakPointRecoveryStatus;
  private _lastEvaluatedAt: string;

  constructor(props: RecoveryTrackerProps) {
    this.nodeRefId = props.nodeRefId;
    this.id = props.id ?? `rt-${props.nodeRefId}`;
    this._consecutiveCorrect = props.consecutiveCorrect;
    this._accumulatedPoints = props.accumulatedPoints;
    this._status = props.status;
    this._lastEvaluatedAt = props.lastEvaluatedAt ?? new Date().toISOString();
  }

  public static create(nodeRefId: string): RecoveryTracker {
    return new RecoveryTracker({
      nodeRefId,
      consecutiveCorrect: 0,
      accumulatedPoints: 0,
      status: 'active',
      lastEvaluatedAt: new Date().toISOString(),
    });
  }

  public static reconstitute(props: RecoveryTrackerProps): RecoveryTracker {
    return new RecoveryTracker(props);
  }

  public clone(): RecoveryTracker {
    return new RecoveryTracker({
      id: this.id,
      nodeRefId: this.nodeRefId,
      consecutiveCorrect: this._consecutiveCorrect,
      accumulatedPoints: this._accumulatedPoints,
      status: this._status,
      lastEvaluatedAt: this._lastEvaluatedAt,
    });
  }

  public get consecutiveCorrect(): number {
    return this._consecutiveCorrect;
  }

  public get accumulatedPoints(): number {
    return this._accumulatedPoints;
  }

  public get weightedRecoveryPoints(): number {
    return this._accumulatedPoints;
  }

  public get status(): WeakPointRecoveryStatus {
    return this._status;
  }

  public get lastEvaluatedAt(): string {
    return this._lastEvaluatedAt;
  }

  public registerResponse(isCorrect: boolean, difficulty: string, timestamp?: string): void {
    this._lastEvaluatedAt = timestamp ?? new Date().toISOString();

    if (!isCorrect) {
      // Invariant P-09: Error resets recovery streak immediately
      this._consecutiveCorrect = 0;
      this._accumulatedPoints = 0;
      this._status = 'active';
      return;
    }

    // Correct answer
    this._consecutiveCorrect += 1;

    // Difficulty weight (DD-05 / RN-18 / RN-19 / P-07): EASY = 0.75, MEDIUM = 1.0, HARD = 1.5
    const diffNorm = difficulty.toUpperCase();
    let weight = 1.0;
    if (diffNorm === 'EASY') weight = 0.75;
    else if (diffNorm === 'HARD') weight = 1.5;

    this._accumulatedPoints += weight;

    // Invariant P-08: Dual condition for recovery
    if (this._consecutiveCorrect >= 3 && this._accumulatedPoints >= 3.0) {
      this._status = 'recovered';
    } else {
      this._status = 'in_recovery';
    }
  }

  public reset(): void {
    this._consecutiveCorrect = 0;
    this._accumulatedPoints = 0;
    this._status = 'active';
    this._lastEvaluatedAt = new Date().toISOString();
  }
}
