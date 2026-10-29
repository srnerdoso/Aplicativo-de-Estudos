import { ValueObject } from './ValueObject';
import { InvariantViolationException } from './DomainException';

export interface HlcTimestampProps {
  readonly wallTimeMs: number;
  readonly counter: number;
  readonly deviceId: string;
}

export class HlcTimestamp extends ValueObject<HlcTimestampProps> {
  constructor(props: HlcTimestampProps) {
    if (
      typeof props.wallTimeMs !== 'number' ||
      !Number.isInteger(props.wallTimeMs) ||
      props.wallTimeMs < 0
    ) {
      throw new InvariantViolationException(
        'Y-01',
        'wallTimeMs must be a non-negative integer'
      );
    }
    if (
      typeof props.counter !== 'number' ||
      !Number.isInteger(props.counter) ||
      props.counter < 0 ||
      props.counter > 0xffff
    ) {
      throw new InvariantViolationException(
        'Y-01',
        'counter must be an integer between 0 and 65535 (0xffff)'
      );
    }
    if (!props.deviceId || typeof props.deviceId !== 'string' || props.deviceId.trim().length === 0) {
      throw new InvariantViolationException(
        'Y-01',
        'deviceId must be a non-empty string'
      );
    }
    super(props);
  }

  public get wallTimeMs(): number {
    return this.props.wallTimeMs;
  }

  public get counter(): number {
    return this.props.counter;
  }

  public get deviceId(): string {
    return this.props.deviceId;
  }

  public toString(): string {
    const wallStr = this.props.wallTimeMs.toString().padStart(14, '0');
    const counterStr = this.props.counter.toString(16).padStart(4, '0');
    return `${wallStr}-${counterStr}-${this.props.deviceId}`;
  }

  public compareTo(other: HlcTimestamp): number {
    if (this.props.wallTimeMs !== other.props.wallTimeMs) {
      return this.props.wallTimeMs - other.props.wallTimeMs;
    }
    if (this.props.counter !== other.props.counter) {
      return this.props.counter - other.props.counter;
    }
    return this.props.deviceId.localeCompare(other.props.deviceId);
  }

  public static parse(raw: string): HlcTimestamp {
    if (typeof raw !== 'string') {
      throw new InvariantViolationException('Y-01', 'Raw HLC string must be a string');
    }
    const firstDash = raw.indexOf('-');
    if (firstDash === -1) {
      throw new InvariantViolationException('Y-01', `Invalid HLC format: missing first delimiter in '${raw}'`);
    }
    const secondDash = raw.indexOf('-', firstDash + 1);
    if (secondDash === -1) {
      throw new InvariantViolationException('Y-01', `Invalid HLC format: missing second delimiter in '${raw}'`);
    }

    const wallStr = raw.substring(0, firstDash);
    const counterStr = raw.substring(firstDash + 1, secondDash);
    const deviceId = raw.substring(secondDash + 1);

    const wallTimeMs = parseInt(wallStr, 10);
    const counter = parseInt(counterStr, 16);

    if (isNaN(wallTimeMs) || isNaN(counter) || !deviceId) {
      throw new InvariantViolationException('Y-01', `Cannot parse HLC timestamp from '${raw}'`);
    }

    return new HlcTimestamp({ wallTimeMs, counter, deviceId });
  }
}

export class HybridLogicalClock {
  public readonly deviceId: string;
  private lastWallTimeMs: number = 0;
  private lastCounter: number = 0;

  constructor(deviceId: string) {
    if (!deviceId || typeof deviceId !== 'string' || deviceId.trim().length === 0) {
      throw new InvariantViolationException('Y-01', 'HLC deviceId must be a non-empty string');
    }
    this.deviceId = deviceId.trim();
  }

  public now(physicalWallMs: number = Date.now()): HlcTimestamp {
    if (physicalWallMs > this.lastWallTimeMs) {
      this.lastWallTimeMs = physicalWallMs;
      this.lastCounter = 0;
    } else {
      this.lastCounter += 1;
    }

    if (this.lastCounter > 0xffff) {
      throw new InvariantViolationException('Y-01', 'HLC counter overflow (> 65535)');
    }

    return new HlcTimestamp({
      wallTimeMs: this.lastWallTimeMs,
      counter: this.lastCounter,
      deviceId: this.deviceId,
    });
  }

  public receive(remote: HlcTimestamp, physicalWallMs: number = Date.now()): HlcTimestamp {
    const maxWall = Math.max(physicalWallMs, this.lastWallTimeMs, remote.wallTimeMs);

    if (maxWall === this.lastWallTimeMs && maxWall === remote.wallTimeMs) {
      this.lastCounter = Math.max(this.lastCounter, remote.counter) + 1;
    } else if (maxWall === this.lastWallTimeMs) {
      this.lastCounter += 1;
    } else if (maxWall === remote.wallTimeMs) {
      this.lastCounter = remote.counter + 1;
    } else {
      this.lastCounter = 0;
    }

    this.lastWallTimeMs = maxWall;

    if (this.lastCounter > 0xffff) {
      throw new InvariantViolationException('Y-01', 'HLC counter overflow on receive (> 65535)');
    }

    return new HlcTimestamp({
      wallTimeMs: this.lastWallTimeMs,
      counter: this.lastCounter,
      deviceId: this.deviceId,
    });
  }
}
