import { describe, it, expect } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { WeakPointFactorWeights } from '../WeakPointFactorWeights';
import { WeakPointScoringPolicy } from '../WeakPointModels';
import { RecoveryTracker } from '../RecoveryTracker';

describe('BC-03 Domain: Analytics & Weak Points', () => {
  describe('WeakPointFactorWeights (P-02)', () => {
    it('accepts valid weights summing to 1.0 +- 0.001', () => {
      const weights = new WeakPointFactorWeights({
        accuracyWeight: 0.35,
        errorVolumeWeight: 0.25,
        recencyWeight: 0.15,
        difficultyWeight: 0.15,
        timePressureWeight: 0.10,
      });

      expect(weights.accuracyWeight).toBe(0.35);
      expect(weights.errorVolumeWeight).toBe(0.25);
      expect(weights.recencyWeight).toBe(0.15);
      expect(weights.difficultyWeight).toBe(0.15);
      expect(weights.timePressureWeight).toBe(0.10);
    });

    it('rejects weights summing to anything other than 1.0 (P-02)', () => {
      expect(() => {
        new WeakPointFactorWeights({
          accuracyWeight: 0.2,
          errorVolumeWeight: 0.2,
          recencyWeight: 0.2,
          difficultyWeight: 0.1,
          timePressureWeight: 0.1, // sum = 0.8
        });
      }).toThrow(InvariantViolationException);
    });

    it('rejects negative factor weights (P-02)', () => {
      expect(() => {
        new WeakPointFactorWeights({
          accuracyWeight: -0.1,
          errorVolumeWeight: 0.4,
          recencyWeight: 0.3,
          difficultyWeight: 0.2,
          timePressureWeight: 0.2,
        });
      }).toThrow(InvariantViolationException);
    });
  });

  describe('WeakPointScoringPolicy & 5 Factors (P-01..P-06)', () => {
    const nodeRef = KnowledgeNodeRef.forDiscipline('disc-dir-adm');
    const defaultWeights = WeakPointFactorWeights.defaultWeights();

    it('discards nodes with sample size less than minimum threshold N < 3 (P-03)', () => {
      const result = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-1',
        nodeRef,
        weights: defaultWeights,
        minSampleSize: 3,
        observations: [
          { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 40, ageDays: 1 },
          { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 40, ageDays: 1 },
        ],
      });

      expect(result).toBeNull();
    });

    it('identifies high/critical weak point when sample size >= 5 and error rate is 100% (P-04, P-05)', () => {
      const result = WeakPointScoringPolicy.evaluateNode({
        id: 'wp-high',
        nodeRef,
        weights: defaultWeights,
        minSampleSize: 5,
        observations: [
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 120, ageDays: 0 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 130, ageDays: 1 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 140, ageDays: 2 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 150, ageDays: 3 },
          { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 160, ageDays: 4 },
        ],
      });

      expect(result).not.toBeNull();
      expect(result?.sampleSize).toBe(5);
      expect(result?.errorRate).toBe(1.0);
      expect(result?.severityScore).toBeGreaterThanOrEqual(0.75);
      expect(result?.severityLevel).toBe('high');
      expect(result?.recoveryStatus).toBe('active');
    });

    it('penalizes easy errors more heavily than hard errors in difficulty factor', () => {
      const easyErrors = WeakPointScoringPolicy.computeFactors([
        { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 0 },
        { isCorrect: false, difficulty: 'EASY', timeSpentSeconds: 60, ageDays: 0 },
      ]);

      const hardErrors = WeakPointScoringPolicy.computeFactors([
        { isCorrect: false, difficulty: 'HARD', timeSpentSeconds: 60, ageDays: 0 },
        { isCorrect: false, difficulty: 'HARD', timeSpentSeconds: 60, ageDays: 0 },
      ]);

      expect(easyErrors.factors.difficultyPenaltyFactor).toBeGreaterThan(
        hardErrors.factors.difficultyPenaltyFactor
      );
    });

    it('applies exponential decay to older errors in recency factor', () => {
      const recentErrors = WeakPointScoringPolicy.computeFactors([
        { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 60, ageDays: 0 },
        { isCorrect: true, difficulty: 'MEDIUM', timeSpentSeconds: 60, ageDays: 30 },
      ]);

      const oldErrors = WeakPointScoringPolicy.computeFactors([
        { isCorrect: true, difficulty: 'MEDIUM', timeSpentSeconds: 60, ageDays: 0 },
        { isCorrect: false, difficulty: 'MEDIUM', timeSpentSeconds: 60, ageDays: 30 },
      ]);

      expect(recentErrors.factors.recencyFactor).toBeGreaterThan(
        oldErrors.factors.recencyFactor
      );
    });
  });

  describe('RecoveryTracker (P-06, P-07, DD-05)', () => {
    it('requires dual condition: >=3 consecutive AND >=3.0 points for recovered status (P-07)', () => {
      const tracker = RecoveryTracker.create('disc-dir-adm');
      expect(tracker.status).toBe('active');

      // 1st correct MEDIUM -> 1.0 pt, streak = 1 -> in_recovery
      tracker.registerResponse(true, 'MEDIUM');
      expect(tracker.consecutiveCorrect).toBe(1);
      expect(tracker.accumulatedPoints).toBe(1.0);
      expect(tracker.status).toBe('in_recovery');

      // 2nd correct MEDIUM -> 2.0 pts, streak = 2 -> still in_recovery
      tracker.registerResponse(true, 'MEDIUM');
      expect(tracker.consecutiveCorrect).toBe(2);
      expect(tracker.accumulatedPoints).toBe(2.0);
      expect(tracker.status).toBe('in_recovery');

      // 3rd correct MEDIUM -> 3.0 pts, streak = 3 -> recovered!
      tracker.registerResponse(true, 'MEDIUM');
      expect(tracker.consecutiveCorrect).toBe(3);
      expect(tracker.accumulatedPoints).toBe(3.0);
      expect(tracker.status).toBe('recovered');
    });

    it('requires 4 consecutive EASY answers (4 * 0.75 = 3.0 points) to recover (DD-05, P-07)', () => {
      const tracker = RecoveryTracker.create('subj-licitacoes');

      tracker.registerResponse(true, 'EASY');
      tracker.registerResponse(true, 'EASY');
      tracker.registerResponse(true, 'EASY');
      expect(tracker.consecutiveCorrect).toBe(3);
      expect(tracker.accumulatedPoints).toBe(2.25);
      expect(tracker.status).toBe('in_recovery');

      tracker.registerResponse(true, 'EASY');
      expect(tracker.consecutiveCorrect).toBe(4);
      expect(tracker.accumulatedPoints).toBe(3.0);
      expect(tracker.status).toBe('recovered');
    });

    it('resets streak to 0 and status to active on single incorrect response (P-06)', () => {
      const tracker = RecoveryTracker.create('subj-licitacoes');

      tracker.registerResponse(true, 'HARD'); // 1.5 pts, streak = 1
      tracker.registerResponse(true, 'HARD'); // 3.0 pts, streak = 2
      expect(tracker.consecutiveCorrect).toBe(2);
      expect(tracker.accumulatedPoints).toBe(3.0);
      expect(tracker.status).toBe('in_recovery');

      // Error on 3rd attempt
      tracker.registerResponse(false, 'HARD');
      expect(tracker.consecutiveCorrect).toBe(0);
      expect(tracker.accumulatedPoints).toBe(0);
      expect(tracker.status).toBe('active');
    });
  });
});
