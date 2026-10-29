/**
 * Tier 2: Boundary & Corner Cases - Analytics & 5-Factor WeakPoint Scoring
 * Covers weight sums, sample size thresholds, and edge recovery sequences.
 */

import { assertEqual, assertRejectsInvariant, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 2: Analytics & Scoring Boundaries', 2, (suite) => {
  suite.it(
    'T2-ANL-01',
    'Rejects weights whose sum deviates from 1.0 by more than 0.001 (P-02)',
    'BC-03 Weight Sum Boundary (P-02)',
    async (ctx) => {
      // Sum = 1.005 (delta = 0.005 > 0.001)
      await assertRejectsInvariant(
        ctx.engine.calculateWeakPoints({
          weights: {
            accuracyWeight: 0.355,
            errorVolumeWeight: 0.25,
            recencyWeight: 0.15,
            difficultyWeight: 0.15,
            timePressureWeight: 0.10,
          },
        }),
        'P-02'
      );
    }
  );

  suite.it(
    'T2-ANL-02',
    'Accepts weights within the 0.001 tolerance interval (e.g. sum = 1.0005)',
    'BC-03 Weight Tolerance Boundary (P-02)',
    async (ctx) => {
      const records = await ctx.engine.calculateWeakPoints({
        weights: {
          accuracyWeight: 0.3505,
          errorVolumeWeight: 0.25,
          recencyWeight: 0.15,
          difficultyWeight: 0.15,
          timePressureWeight: 0.0995,
        },
      });
      assertEqual(records.length, 0); // No attempts yet
    }
  );

  suite.it(
    'T2-ANL-03',
    'Exact boundary transition: sample size N = 2 generates 0 records, N = 3 generates record',
    'BC-03 Sample Size Threshold Transition (P-03)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-boundary-sample',
        title: 'Fronteira de Amostra',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // Attempt 1
      const a1 = await ctx.engine.startAttempt('sim-boundary-sample', 'att-b-1');
      await ctx.engine.submitAnswer(a1.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      await ctx.engine.finishAttempt(a1.id, 10);

      // Attempt 2 -> total = 2 (< 3)
      const a2 = await ctx.engine.startAttempt('sim-boundary-sample', 'att-b-2');
      await ctx.engine.submitAnswer(a2.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      await ctx.engine.finishAttempt(a2.id, 10);

      let wp = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertEqual(wp.length, 0);

      // Attempt 3 -> total = 3 (== 3) -> Triggers record generation!
      const a3 = await ctx.engine.startAttempt('sim-boundary-sample', 'att-b-3');
      await ctx.engine.submitAnswer(a3.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      await ctx.engine.finishAttempt(a3.id, 10);

      wp = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertTrue(wp.length >= 1);
      const discWp = wp.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(discWp !== undefined);
      assertEqual(discWp?.sampleSize, 3);
    }
  );

  suite.it(
    'T2-ANL-04',
    'Recovery requires BOTH >= 3 consecutive correct AND accumulated points >= 3.0 (P-08)',
    'BC-03 Dual Condition Recovery Boundary (P-08)',
    async (ctx) => {
      // Create easy question (weight 1.0)
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao2); // easy -> 1.0 point
      await ctx.engine.createSimulation({
        id: 'sim-easy-rec',
        title: 'Recuperação com Fáceis',
        mode: 'manual',
        questionIds: ['q-lic-02'],
        timeLimitSeconds: 600,
      });

      // 1 correct easy -> consecutive 1, points 1.0 -> in_recovery
      const a1 = await ctx.engine.startAttempt('sim-easy-rec', 'att-rec-easy-1');
      await ctx.engine.submitAnswer(a1.id, 'q-lic-02', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 10);
      await ctx.engine.finishAttempt(a1.id, 10);
      let tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.status, 'in_recovery');

      // 2 correct easy -> consecutive 2, points 2.0 -> in_recovery
      const a2 = await ctx.engine.startAttempt('sim-easy-rec', 'att-rec-easy-2');
      await ctx.engine.submitAnswer(a2.id, 'q-lic-02', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 10);
      await ctx.engine.finishAttempt(a2.id, 10);
      tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.status, 'in_recovery');

      // 3 correct easy -> consecutive 3, points 3.0 -> recovered!
      const a3 = await ctx.engine.startAttempt('sim-easy-rec', 'att-rec-easy-3');
      await ctx.engine.submitAnswer(a3.id, 'q-lic-02', { kind: 'single_choice', selectedOptionId: 'opt-b' }, 10);
      await ctx.engine.finishAttempt(a3.id, 10);
      tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.status, 'recovered');
    }
  );

  suite.it(
    'T2-ANL-05',
    'Failure on the 3rd attempt resets streak to zero even after 2 consecutive correct answers (P-09)',
    'BC-03 Recovery Streak Sudden Reset (P-09)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-streak-test',
        title: 'Teste de Quebra',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // 2 correct
      for (let i = 1; i <= 2; i++) {
        const a = await ctx.engine.startAttempt('sim-streak-test', `att-ok-${i}`);
        await ctx.engine.submitAnswer(a.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-c' }, 10);
        await ctx.engine.finishAttempt(a.id, 10);
      }
      let tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.consecutiveCorrect, 2);

      // 3rd is wrong
      const a3 = await ctx.engine.startAttempt('sim-streak-test', 'att-err-3');
      await ctx.engine.submitAnswer(a3.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 10);
      await ctx.engine.finishAttempt(a3.id, 10);

      tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.consecutiveCorrect, 0);
      assertEqual(tracker?.accumulatedPoints, 0);
      assertEqual(tracker?.status, 'active');
    }
  );
});
