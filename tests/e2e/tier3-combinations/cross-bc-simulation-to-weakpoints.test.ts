/**
 * Tier 3: Cross-Feature Combinations - BC-02 Simulations/Attempts + BC-03 Analytics
 * Verifies reactive event-driven projection from finished attempts to derived weak points.
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 3: Simulation to Analytics Reactive Projection (BC-02 + BC-03)', 3, (suite) => {
  suite.it(
    'T3-PROJ-01',
    'Finishing attempt with errors automatically projects into derived weak points via event pipeline',
    'BC-02 -> BC-03 AttemptFinishedEvent Reactive Projection',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      for (let i = 1; i <= 3; i++) {
        const att = await ctx.engine.startAttempt('sim-manual-lic-01', `att-proj-${i}`);
        await ctx.engine.submitAnswer(att.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 15);
        await ctx.engine.finishAttempt(att.id, 15);
      }

      // Check derived weak points automatically populated
      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertTrue(weakPoints.length >= 1);
      const wp = weakPoints.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(wp !== undefined);
      assertTrue((wp?.severityScore ?? 0) > 0);
      assertEqual(wp?.dominantFactor, 'accuracy');
      assertEqual(wp?.sampleSize, 3);
      assertEqual(wp?.errorRate, 1.0);
    }
  );

  suite.it(
    'T3-PROJ-02',
    'Recovery simulation creation targets identified weak point nodes for focused remediation',
    'BC-03 -> BC-02 Recovery Simulation Closed Loop',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      for (let i = 1; i <= 3; i++) {
        const att = await ctx.engine.startAttempt('sim-manual-lic-01', `att-loop-${i}`);
        await ctx.engine.submitAnswer(att.id, 'q-lic-01', { kind: 'single_choice', selectedOptionId: 'opt-a' }, 15);
        await ctx.engine.finishAttempt(att.id, 15);
      }

      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      const targetNode = weakPoints[0].nodeRefId;

      // Create recovery simulation targeting the identified weak node
      const recoverySim = await ctx.engine.createSimulation({
        id: 'sim-recovery-remediation',
        title: `Simulado de Recuperação: ${targetNode}`,
        mode: 'recovery',
        questionIds: ['q-lic-01'],
        timeLimitSeconds: 600,
      });

      assertEqual(recoverySim.mode, 'recovery');
      assertEqual(recoverySim.questionIds.length, 1);
    }
  );
});
