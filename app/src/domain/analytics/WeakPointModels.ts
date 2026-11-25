import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { WeakPointFactorWeights } from './WeakPointFactorWeights';

export type WeakPointSeverityLevel = 'normal' | 'low' | 'moderate' | 'high' | 'critical';
export type WeakPointRecoveryStatus = 'active' | 'in_recovery' | 'recovered';

export interface FactorBreakdown {
  readonly accuracyFactor: number;
  readonly errorVolumeFactor: number;
  readonly recencyFactor: number;
  readonly difficultyPenaltyFactor: number;
  readonly timePressureFactor: number;
}

export interface NodeQuestionObservation {
  readonly isCorrect: boolean;
  readonly difficulty: string;
  readonly timeSpentSeconds: number;
  readonly expectedSeconds?: number;
  readonly ageDays: number;
}

export interface WeakPointRecord {
  readonly id: string;
  readonly nodeRef: KnowledgeNodeRef;
  readonly nodeRefId: string;
  readonly severityScore: number;
  readonly severityLevel: WeakPointSeverityLevel;
  readonly recoveryStatus: WeakPointRecoveryStatus;
  readonly consecutiveCorrect: number;
  readonly weightedRecoveryPoints: number;
  readonly accumulatedPoints: number;
  readonly factorsBreakdown: FactorBreakdown;
  readonly sampleSize: number;
  readonly errorRate: number;
  readonly lastEvaluatedAt: string;
}

export class WeakPointScoringPolicy {
  public static classifySeverity(score: number): WeakPointSeverityLevel {
    if (score >= 0.90) return 'critical';
    if (score >= 0.75) return 'high';
    if (score >= 0.60) return 'moderate';
    if (score >= 0.40) return 'low';
    return 'normal';
  }

  public static computeFactors(observations: ReadonlyArray<NodeQuestionObservation>): {
    factors: FactorBreakdown;
    errorRate: number;
  } {
    const total = observations.length;
    if (total === 0) {
      return {
        factors: {
          accuracyFactor: 0,
          errorVolumeFactor: 0,
          recencyFactor: 0,
          difficultyPenaltyFactor: 0,
          timePressureFactor: 0,
        },
        errorRate: 0,
      };
    }

    let errorCount = 0;
    let recencyNumerator = 0;
    let recencyDenominator = 0;
    let difficultyPenaltySum = 0;
    let totalTimeSpent = 0;

    const lambda = Math.LN2 / 14; // 14-day half-life

    for (const obs of observations) {
      const isError = !obs.isCorrect;
      if (isError) {
        errorCount++;
      }

      // Exponential decay weight
      const weight = Math.exp(-lambda * Math.max(0, obs.ageDays));
      recencyDenominator += weight;
      if (isError) {
        recencyNumerator += weight;
      }

      // Difficulty penalty (DD-03): EASY = 1.0, MEDIUM = 0.7, HARD = 0.4
      if (isError) {
        const diffNormalized = obs.difficulty.toUpperCase();
        let penalty = 0.7;
        if (diffNormalized === 'EASY') penalty = 1.0;
        else if (diffNormalized === 'HARD') penalty = 0.4;
        difficultyPenaltySum += penalty;
      }

      totalTimeSpent += obs.timeSpentSeconds;
    }

    // 1. Accuracy factor (Proportion of errors)
    const accuracyFactor = errorCount / total;

    // 2. Error volume factor (saturation at 10 errors)
    const errorVolumeFactor = Math.min(1.0, errorCount / 10);

    // 3. Recency factor
    const recencyFactor =
      recencyDenominator > 0 ? Math.min(1.0, recencyNumerator / recencyDenominator) : 0;

    // 4. Difficulty penalty factor (DD-03: mean penalty across errors in the node)
    const difficultyPenaltyFactor =
      errorCount > 0 ? Math.min(1.0, difficultyPenaltySum / errorCount) : 0;

    // 5. Time pressure factor: baseline 60s, ceiling 240s
    const avgTime = totalTimeSpent / total;
    const timePressureFactor = Math.min(1.0, Math.max(0.0, (avgTime - 60) / (240 - 60)));

    return {
      factors: {
        accuracyFactor: Number(accuracyFactor.toFixed(4)),
        errorVolumeFactor: Number(errorVolumeFactor.toFixed(4)),
        recencyFactor: Number(recencyFactor.toFixed(4)),
        difficultyPenaltyFactor: Number(difficultyPenaltyFactor.toFixed(4)),
        timePressureFactor: Number(timePressureFactor.toFixed(4)),
      },
      errorRate: Number((errorCount / total).toFixed(4)),
    };
  }

  public static evaluateNode(props: {
    id: string;
    nodeRef: KnowledgeNodeRef;
    weights: WeakPointFactorWeights;
    minSampleSize: number;
    observations: ReadonlyArray<NodeQuestionObservation>;
    consecutiveCorrect?: number;
    weightedRecoveryPoints?: number;
    recoveryStatus?: WeakPointRecoveryStatus;
    evaluatedAt?: string;
  }): WeakPointRecord | null {
    if (props.observations.length < props.minSampleSize) {
      return null;
    }

    const { factors, errorRate } = WeakPointScoringPolicy.computeFactors(props.observations);

    const score =
      props.weights.accuracyWeight * factors.accuracyFactor +
      props.weights.errorVolumeWeight * factors.errorVolumeFactor +
      props.weights.recencyWeight * factors.recencyFactor +
      props.weights.difficultyWeight * factors.difficultyPenaltyFactor +
      props.weights.timePressureWeight * factors.timePressureFactor;

    const clampedScore = Number(Math.min(1.0, Math.max(0.0, score)).toFixed(4));
    const severityLevel = WeakPointScoringPolicy.classifySeverity(clampedScore);
    const consecutive = props.consecutiveCorrect ?? 0;
    const recoveryPoints = props.weightedRecoveryPoints ?? 0.0;
    const recoveryStatus = props.recoveryStatus ?? (clampedScore >= 0.40 ? 'active' : 'recovered');

    return {
      id: props.id,
      nodeRef: props.nodeRef,
      nodeRefId: props.nodeRef.id,
      severityScore: clampedScore,
      severityLevel,
      recoveryStatus,
      consecutiveCorrect: consecutive,
      weightedRecoveryPoints: recoveryPoints,
      accumulatedPoints: recoveryPoints,
      factorsBreakdown: factors,
      sampleSize: props.observations.length,
      errorRate,
      lastEvaluatedAt: props.evaluatedAt ?? new Date().toISOString(),
    };
  }
}
