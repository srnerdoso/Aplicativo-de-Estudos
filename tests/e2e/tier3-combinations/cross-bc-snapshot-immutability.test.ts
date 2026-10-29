/**
 * Tier 3: Cross-Feature Combinations - BC-01 Questions + BC-02 Simulations/Attempts
 * Verifies Interface Contract 3: QuestionSnapshot immutability across question lifecycle (Guardrail 4).
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 3: Question Snapshot Immutability (BC-01 + BC-02)', 3, (suite) => {
  suite.it(
    'T3-IMMUT-01',
    'Preserves attempt snapshot statement when master question is edited in BC-01',
    'BC-01 <-> BC-02 QuestionSnapshot Immutability',
    async (ctx) => {
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-cross-1');
      const snapshotBefore = attempt.snapshots.find((s) => s.questionId === q.id);
      assertTrue(snapshotBefore !== undefined);
      assertEqual(snapshotBefore?.version, 1);
      const originalText = snapshotBefore?.statement;

      // Update question in BC-01 to version 2 with completely different text
      await ctx.engine.updateQuestion(q.id, {
        statement: 'Texto completamente modificado da questão para a versão 2.',
      });

      // Ongoing attempt snapshot must still contain original version 1 text
      const snapshotAfter = attempt.snapshots.find((s) => s.questionId === q.id);
      assertEqual(snapshotAfter?.statement, originalText);
      assertEqual(snapshotAfter?.version, 1);
    }
  );

  suite.it(
    'T3-IMMUT-02',
    'Historical finished attempt retains version 1 snapshot even after question version 3 is released',
    'BC-01 <-> BC-02 Historical Attempt Protection',
    async (ctx) => {
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-cross-finished');
      await ctx.engine.submitAnswer(attempt.id, q.id, { kind: 'single_choice', selectedOptionId: 'opt-c' }, 30);
      await ctx.engine.finishAttempt(attempt.id, 30);

      // Mutate question twice in BC-01
      await ctx.engine.updateQuestion(q.id, { statement: 'Versão 2 do enunciado' });
      await ctx.engine.updateQuestion(q.id, { statement: 'Versão 3 do enunciado' });

      const reloadedAttempt = await ctx.engine.getAttempt('att-cross-finished');
      const snap = reloadedAttempt?.snapshots.find((s) => s.questionId === q.id);
      assertEqual(snap?.version, 1);
      assertEqual(snap?.statement, QUESTION_FIXTURES.singleChoiceLicitacao1.statement);
    }
  );
});
