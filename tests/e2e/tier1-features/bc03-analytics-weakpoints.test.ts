/**
 * Tier 1: Feature Coverage - BC-03 Performance & Weak Points
 * Covers Features 26-29 from PROJECT.md in isolation.
 */

import { assertAlmostEqual, assertEqual, assertFalse, assertRejectsInvariant, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 1: BC-03 Analytics & Weak Points', 1, (suite) => {
  suite.it(
    'T1-BC03-01',
    'Validates that 5-factor weights must sum to 1.0 +- 0.001 (P-02)',
    'BC-03 WeakPoint 5-Factor Weights (P-02)',
    async (ctx) => {
      // Invalid weight sum (sums to 0.8)
      await assertRejectsInvariant(
        ctx.engine.calculateWeakPoints({
          weights: {
            accuracyWeight: 0.2,
            errorVolumeWeight: 0.2,
            recencyWeight: 0.2,
            difficultyWeight: 0.1,
            timePressureWeight: 0.1,
          },
        }),
        'P-02'
      );
    }
  );

  suite.it(
    'T1-BC03-02',
    'Discards nodes with sample size less than minimum threshold N < 3 (P-03)',
    'BC-03 Minimum Sample Size Policy (P-03)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-small-sample',
        title: 'Simulado de Amostra Pequena',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // 1 attempt with 1 question -> sample size = 1 (< 3)
      const attempt = await ctx.engine.startAttempt('sim-small-sample', 'att-small-1');
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-a' }, // wrong
        20
      );
      await ctx.engine.finishAttempt(attempt.id, 20);

      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertEqual(weakPoints.length, 0);
    }
  );

  suite.it(
    'T1-BC03-03',
    'Identifies critical weak point when sample size >= 3 and error rate is high',
    'BC-03 Severity Scoring & Classification (P-04, P-05)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-repeated',
        title: 'Simulado Repetido',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // 3 attempts with 3 wrong answers -> 100% error rate
      for (let i = 1; i <= 3; i++) {
        const att = await ctx.engine.startAttempt('sim-repeated', `att-err-${i}`);
        await ctx.engine.submitAnswer(
          att.id,
          'q-lic-01',
          { kind: 'single_choice', selectedOptionId: 'opt-a' }, // wrong
          20
        );
        await ctx.engine.finishAttempt(att.id, 20);
      }

      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertTrue(weakPoints.length >= 1);
      const wp = weakPoints.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(wp !== undefined);
      assertEqual(wp?.sampleSize, 3);
      assertAlmostEqual(wp?.errorRate ?? 0, 1.0);
    }
  );

  suite.it(
    'T1-BC03-04',
    'Tracks recovery progression with consecutive correct answers (P-07, P-08)',
    'BC-03 Recovery Tracker (P-07, P-08)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1); // medium difficulty -> 1.5 points
      await ctx.engine.createSimulation({
        id: 'sim-recovery-test',
        title: 'Simulado de Recuperação',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // 2 consecutive correct answers (2 * 1.5 = 3.0 points) -> in_recovery
      for (let i = 1; i <= 2; i++) {
        const att = await ctx.engine.startAttempt('sim-recovery-test', `att-rec-${i}`);
        await ctx.engine.submitAnswer(
          att.id,
          'q-lic-01',
          { kind: 'single_choice', selectedOptionId: 'opt-c' }, // correct
          15
        );
        await ctx.engine.finishAttempt(att.id, 15);
      }

      const tracker2 = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker2?.consecutiveCorrect, 2);
      assertEqual(tracker2?.status, 'in_recovery');

      // 3rd consecutive correct answer -> 3 consecutive AND >= 3.0 points -> recovered (P-08)
      const att3 = await ctx.engine.startAttempt('sim-recovery-test', 'att-rec-3');
      await ctx.engine.submitAnswer(
        att3.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-c' }, // correct
        15
      );
      await ctx.engine.finishAttempt(att3.id, 15);

      const tracker3 = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker3?.consecutiveCorrect, 3);
      assertEqual(tracker3?.status, 'recovered');
    }
  );

  suite.it(
    'T1-BC03-05',
    'Resets consecutive correct count and accumulated points on error (P-09)',
    'BC-03 Recovery Streak Reset on Error (P-09)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-streak-break',
        title: 'Quebra de Streak',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      // 1 correct answer
      const att1 = await ctx.engine.startAttempt('sim-streak-break', 'att-st-1');
      await ctx.engine.submitAnswer(att1.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-c' }, 15);
      await ctx.engine.finishAttempt(att1.id, 15);

      let tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.consecutiveCorrect, 1);

      // Followed by 1 incorrect answer -> streak reset
      const att2 = await ctx.engine.startAttempt('sim-streak-break', 'att-st-2');
      await ctx.engine.submitAnswer(att2.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 15);
      await ctx.engine.finishAttempt(att2.id, 15);

      tracker = await ctx.engine.getRecoveryTracker('disc-dir-adm');
      assertEqual(tracker?.consecutiveCorrect, 0);
      assertEqual(tracker?.accumulatedPoints, 0);
      assertEqual(tracker?.status, 'active');
    }
  );

  suite.it(
    'T1-BC03-06',
    'Rebuilds 100% of derived weak points from historical attempts (RN-21, Guardrail 3)',
    'BC-03 Derived Data Full Rebuild (RN-21, Guardrail 3)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation({
        id: 'sim-rebuild-src',
        title: 'Simulado Fonte para Reconstrução',
        mode: 'manual',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      for (let i = 1; i <= 3; i++) {
        const att = await ctx.engine.startAttempt('sim-rebuild-src', `att-rb-${i}`);
        await ctx.engine.submitAnswer(att.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 20);
        await ctx.engine.finishAttempt(att.id, 20);
      }

      // Rebuild from scratch
      const rebuilt = await ctx.engine.rebuildDerivedWeakPoints();
      assertTrue(rebuilt.length >= 1);
      const wp = rebuilt.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(wp !== undefined);
      assertEqual(wp?.sampleSize, 3);
    }
  );
});
