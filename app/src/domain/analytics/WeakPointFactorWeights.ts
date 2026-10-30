import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

export interface WeakPointFactorWeightsProps {
  readonly accuracyWeight: number;
  readonly errorVolumeWeight: number;
  readonly recencyWeight: number;
  readonly difficultyWeight: number;
  readonly timePressureWeight: number;
}

export class WeakPointFactorWeights extends ValueObject<WeakPointFactorWeightsProps> {
  constructor(props: WeakPointFactorWeightsProps) {
    if (
      Number.isNaN(props.accuracyWeight) ||
      Number.isNaN(props.errorVolumeWeight) ||
      Number.isNaN(props.recencyWeight) ||
      Number.isNaN(props.difficultyWeight) ||
      Number.isNaN(props.timePressureWeight)
    ) {
      throw new InvariantViolationException(
        'P-02',
        'Factor weights cannot be NaN.'
      );
    }

    if (
      props.accuracyWeight < 0 ||
      props.errorVolumeWeight < 0 ||
      props.recencyWeight < 0 ||
      props.difficultyWeight < 0 ||
      props.timePressureWeight < 0
    ) {
      throw new InvariantViolationException(
        'P-02',
        'All 5 factor weights must be non-negative.'
      );
    }

    const sum =
      props.accuracyWeight +
      props.errorVolumeWeight +
      props.recencyWeight +
      props.difficultyWeight +
      props.timePressureWeight;

    const delta = Math.round(Math.abs(sum - 1.0) * 100000) / 100000;
    if (delta > 0.001) {
      throw new InvariantViolationException(
        'P-02',
        `Factor weights must sum to 1.0 +- 0.001, got ${sum}`
      );
    }

    super(props);
  }

  public get accuracyWeight(): number {
    return this.props.accuracyWeight;
  }

  public get errorVolumeWeight(): number {
    return this.props.errorVolumeWeight;
  }

  public get recencyWeight(): number {
    return this.props.recencyWeight;
  }

  public get difficultyWeight(): number {
    return this.props.difficultyWeight;
  }

  public get timePressureWeight(): number {
    return this.props.timePressureWeight;
  }

  public static defaultWeights(): WeakPointFactorWeights {
    return new WeakPointFactorWeights({
      accuracyWeight: 0.35,
      errorVolumeWeight: 0.25,
      recencyWeight: 0.15,
      difficultyWeight: 0.15,
      timePressureWeight: 0.10,
    });
  }
}
