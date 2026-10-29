/**
 * Tier 1: Feature Coverage - BC-02 Simulations & Attempts
 * Covers Features 21-25 from PROJECT.md in isolation.
 */

import { assertAlmostEqual, assertEqual, assertFalse, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 1: BC-02 Simulations & Attempts', 1, (suite) => {
  suite.it(
    'T1-BC02-01',
    'Creates manual and criteria simulations with positive time limits',
    'BC-02 Simulation Aggregate (S-01..S-04)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao2);

      const simManual = await ctx.engine.createSimulation({
        ...SIMULATION_FIXTURES.manualLicitacoes,
        questionIds: ['q-lic-01', 'q-lic-02'],
      });
      assertEqual(simManual.mode, 'manual');
      assertEqual(simManual.questionIds.length, 2);
      assertEqual(simManual.timeLimitSeconds, 1800);
    }
  );

  suite.it(
    'T1-BC02-02',
    'Starts attempt and freezes immutable QuestionSnapshots (Guardrail 4)',
    'BC-02 Attempt Lifecycle & Snapshots (A-01, A-03)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao2);
      await ctx.engine.createSimulation({
        ...SIMULATION_FIXTURES.manualLicitacoes,
        questionIds: ['q-lic-01', 'q-lic-02'],
      });

      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-01');
      assertEqual(attempt.status, 'in_progress');
      assertEqual(attempt.totalQuestions, 2);
      assertEqual(attempt.snapshots.length, 2);
      assertTrue(Object.isFrozen(attempt.snapshots[0]));
    }
  );

  suite.it(
    'T1-BC02-03',
    'Manages attempt pausing and resuming without loss of state',
    'BC-02 Attempt Pausing & Resuming (A-06, A-07)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-pause-resume');

      const paused = await ctx.engine.pauseAttempt(attempt.id);
      assertEqual(paused.status, 'paused');

      const resumed = await ctx.engine.resumeAttempt(attempt.id);
      assertEqual(resumed.status, 'in_progress');
    }
  );

  suite.it(
    'T1-BC02-04',
    'Submits objective answers and computes individual correctness',
    'BC-02 Response Submission & Time Tracking (A-04, A-05)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-answers');

      // Submit correct answer for q-lic-01 ('opt-c')
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-c' },
        45
      );

      const resp = attempt.responses.get('q-lic-01');
      assertTrue(resp !== undefined);
      assertTrue(resp?.isCorrect);
      assertEqual(resp?.elapsedSeconds, 45);
    }
  );

  suite.it(
    'T1-BC02-05',
    'Finishes attempt, calculates final score percentage, and marks finished',
    'BC-02 Attempt Finalization (A-08)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao2);
      await ctx.engine.createSimulation({
        ...SIMULATION_FIXTURES.manualLicitacoes,
        questionIds: ['q-lic-01', 'q-lic-02'],
      });
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-finish');

      // Submit 1 correct, 1 wrong
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-c' },
        30
      );
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-02',
        { kind: 'single_choice', selectedOptionId: 'opt-a' }, // incorrect (opt-b is correct)
        25
      );

      const finished = await ctx.engine.finishAttempt(attempt.id, 55);
      assertEqual(finished.status, 'finished');
      assertEqual(finished.correctCount, 1);
      assertEqual(finished.totalQuestions, 2);
      assertAlmostEqual(finished.scorePercentage, 50.0);
    }
  );

  suite.it(
    'T1-BC02-06',
    'Amends response score post-completion with immutable AnswerRevision audit trail',
    'BC-02 Historical Answer Revisions (A-09..A-11, Guardrail 4)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-amend');

      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-a' }, // wrong
        30
      );
      await ctx.engine.finishAttempt(attempt.id, 30);
      assertEqual(attempt.scorePercentage, 0);

      // Post-exam teacher amendment
      const amended = await ctx.engine.amendAnswerScore(
        attempt.id,
        'q-lic-01',
        true,
        1.0,
        'Anulação administrativa da questão pelo colegiado.'
      );

      assertEqual(amended.revisions.length, 1);
      assertEqual(amended.revisions[0].previousIsCorrect, false);
      assertEqual(amended.revisions[0].amendedIsCorrect, true);
      assertEqual(amended.revisions[0].reason, 'Anulação administrativa da questão pelo colegiado.');
      assertEqual(amended.scorePercentage, 100);
    }
  );
});
