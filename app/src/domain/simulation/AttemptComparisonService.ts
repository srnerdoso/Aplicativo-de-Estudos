import { InvariantViolationException } from '../shared/DomainException';
import { Attempt } from './Attempt';

export interface QuestionComparisonResult {
  readonly questionId: string;
  readonly baselineIsCorrect: boolean | null;
  readonly targetIsCorrect: boolean | null;
  readonly baselineTimeSeconds: number;
  readonly targetTimeSeconds: number;
  readonly statusChanged: 'improved' | 'regressed' | 'maintained_correct' | 'maintained_incorrect' | 'unanswered';
}

export interface AttemptComparisonReport {
  readonly baselineAttemptId: string;
  readonly targetAttemptId: string;
  readonly simulationId: string;
  readonly baselineScorePercentage: number;
  readonly targetScorePercentage: number;
  readonly scoreDeltaPercentage: number;
  readonly baselineElapsedSeconds: number;
  readonly targetElapsedSeconds: number;
  readonly elapsedSecondsDelta: number;
  readonly questionComparisons: ReadonlyArray<QuestionComparisonResult>;
  readonly improvedCount: number;
  readonly regressedCount: number;
}

export class AttemptComparisonService {
  public static compare(baseline: Attempt, target: Attempt): AttemptComparisonReport {
    if (!baseline.lifecycle.isActive() || !target.lifecycle.isActive()) {
      throw new InvariantViolationException(
        'A-12',
        'Trashed attempts cannot be compared.'
      );
    }

    if (baseline.status !== 'finished' || target.status !== 'finished') {
      throw new InvariantViolationException(
        'A-12',
        `Both attempts must be 'finished' to compare performance. Baseline: '${baseline.status}', Target: '${target.status}'.`
      );
    }

    if (baseline.simulationId !== target.simulationId) {
      throw new InvariantViolationException(
        'A-12',
        `Cannot compare attempts from different simulations: '${baseline.simulationId}' vs '${target.simulationId}'.`
      );
    }

    const baselineScore = baseline.scorePercentage ?? 0;
    const targetScore = target.scorePercentage ?? 0;
    const scoreDelta = targetScore - baselineScore;

    const timeDelta = target.elapsedSeconds - baseline.elapsedSeconds;

    const comparisons: QuestionComparisonResult[] = [];
    let improvedCount = 0;
    let regressedCount = 0;

    for (const bResp of baseline.responses) {
      const tResp = target.responses.find((r) => r.questionId === bResp.questionId);
      const bCorrect = bResp.isCorrect;
      const tCorrect = tResp ? tResp.isCorrect : null;
      const bTime = bResp.timeSpentSeconds;
      const tTime = tResp ? tResp.timeSpentSeconds : 0;

      let statusChanged: QuestionComparisonResult['statusChanged'] = 'unanswered';
      if (bCorrect === true && tCorrect === true) {
        statusChanged = 'maintained_correct';
      } else if (bCorrect === false && tCorrect === true) {
        statusChanged = 'improved';
        improvedCount++;
      } else if (bCorrect === true && tCorrect === false) {
        statusChanged = 'regressed';
        regressedCount++;
      } else if (bCorrect === false && tCorrect === false) {
        statusChanged = 'maintained_incorrect';
      }

      comparisons.push({
        questionId: bResp.questionId,
        baselineIsCorrect: bCorrect,
        targetIsCorrect: tCorrect,
        baselineTimeSeconds: bTime,
        targetTimeSeconds: tTime,
        statusChanged,
      });
    }

    return {
      baselineAttemptId: baseline.id,
      targetAttemptId: target.id,
      simulationId: baseline.simulationId,
      baselineScorePercentage: baselineScore,
      targetScorePercentage: targetScore,
      scoreDeltaPercentage: scoreDelta,
      baselineElapsedSeconds: baseline.elapsedSeconds,
      targetElapsedSeconds: target.elapsedSeconds,
      elapsedSecondsDelta: timeDelta,
      questionComparisons: comparisons,
      improvedCount,
      regressedCount,
    };
  }
}
