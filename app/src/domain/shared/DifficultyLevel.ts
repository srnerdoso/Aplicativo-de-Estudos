import { ValueObject } from './ValueObject';
import { InvariantViolationException } from './DomainException';

export type DifficultyLevelType = 'EASY' | 'MEDIUM' | 'HARD';

export const DifficultyLevel = {
  EASY: 'EASY' as const,
  MEDIUM: 'MEDIUM' as const,
  HARD: 'HARD' as const,
};

export interface DifficultyLevelProps {
  readonly level: DifficultyLevelType;
  readonly weight: number;
}

const DIFFICULTY_WEIGHTS: Record<DifficultyLevelType, number> = {
  EASY: 1.0,
  MEDIUM: 1.5,
  HARD: 2.0,
};

export class DifficultyLevelVo extends ValueObject<DifficultyLevelProps> {
  constructor(props: DifficultyLevelProps) {
    if (!props.level || !DIFFICULTY_WEIGHTS[props.level]) {
      throw new InvariantViolationException(
        'Q-05',
        `Invalid difficulty level: '${(props as { level: unknown }).level}'. Allowed values: EASY, MEDIUM, HARD.`
      );
    }
    const expectedWeight = DIFFICULTY_WEIGHTS[props.level];
    if (props.weight !== expectedWeight) {
      throw new InvariantViolationException(
        'Q-05',
        `Weight mismatch for ${props.level}: expected ${expectedWeight}, got ${props.weight}`
      );
    }
    super(props);
  }

  public get level(): DifficultyLevelType {
    return this.props.level;
  }

  public get weight(): number {
    return this.props.weight;
  }

  public static from(raw: string): DifficultyLevelVo {
    if (!raw || typeof raw !== 'string') {
      throw new InvariantViolationException('Q-05', 'Difficulty level must be a non-empty string');
    }
    const normalized = raw.trim().toUpperCase();
    if (normalized !== 'EASY' && normalized !== 'MEDIUM' && normalized !== 'HARD') {
      throw new InvariantViolationException(
        'Q-05',
        `Invalid difficulty level: '${raw}'. Allowed values: EASY, MEDIUM, HARD.`
      );
    }
    const level = normalized as DifficultyLevelType;
    return new DifficultyLevelVo({
      level,
      weight: DIFFICULTY_WEIGHTS[level],
    });
  }

  public static easy(): DifficultyLevelVo {
    return DifficultyLevelVo.from('EASY');
  }

  public static medium(): DifficultyLevelVo {
    return DifficultyLevelVo.from('MEDIUM');
  }

  public static hard(): DifficultyLevelVo {
    return DifficultyLevelVo.from('HARD');
  }
}
