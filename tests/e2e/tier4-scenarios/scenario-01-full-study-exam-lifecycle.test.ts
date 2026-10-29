/**
 * Tier 4: Real-World Application Scenarios - Journey 1: Full Study & Exam Lifecycle
 * Comprehensive user journey: Knowledge -> Authoring -> Simulation -> Focus Attempt -> Submission -> Analytics -> Amendment.
 */

import { assertAlmostEqual, assertEqual, assertFalse, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 4: Journey 1 - Full Study & Exam Lifecycle', 4, (suite) => {
  suite.it(
    'T4-JOURNEY-01',
    'Executes end-to-end study workflow: setup knowledge DAG -> author questions -> assemble simulation -> take focus exam -> submit answers -> verify analytics & audit amendments',
    'Comprehensive End-to-End User Journey 1',
    async (ctx) => {
      // Step 1: Create Knowledge Hierarchy
      const disc = await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const subj = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);
      assertEqual(disc.id, 'disc-dir-adm');
      assertEqual(subj.disciplineId, 'disc-dir-adm');

      // Step 2: Author Questions
      const q1 = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      const q2 = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao2);
      assertEqual(q1.version, 1);
      assertEqual(q2.version, 1);

      // Step 3: Create Simulation Molde
      const sim = await ctx.engine.createSimulation({
        id: 'sim-j1',
        title: 'Simulado Integrado de Direito Administrativo',
        mode: 'manual',
        questionIds: [q1.id, q2.id],
        timeLimitSeconds: 1200,
      });
      assertEqual(sim.questionIds.length, 2);

      // Step 4: Start Focus Attempt (Guardrail 4: QuestionSnapshot frozen)
      const attempt = await ctx.engine.startAttempt(sim.id, 'att-j1-run');
      assertEqual(attempt.status, 'in_progress');
      assertEqual(attempt.snapshots.length, 2);

      // Step 5: Pause and Resume Exam
      await ctx.engine.pauseAttempt(attempt.id);
      assertEqual(attempt.status, 'paused');
      await ctx.engine.resumeAttempt(attempt.id);
      assertEqual(attempt.status, 'in_progress');

      // Step 6: Submit Answers (Question 1 correct, Question 2 wrong)
      await ctx.engine.submitAnswer(
        attempt.id,
        q1.id,
        { kind: 'single_choice', selectedOptionId: 'opt-c' }, // correct
        40
      );
      await ctx.engine.submitAnswer(
        attempt.id,
        q2.id,
        { kind: 'single_choice', selectedOptionId: 'opt-a' }, // incorrect (correct is opt-b)
        35
      );

      // Step 7: Finish Attempt and Verify Score
      const finished = await ctx.engine.finishAttempt(attempt.id, 75);
      assertEqual(finished.status, 'finished');
      assertEqual(finished.correctCount, 1);
      assertAlmostEqual(finished.scorePercentage, 50.0);

      // Step 8: Verify Reactive Analytics Projection (BC-03)
      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 1 });
      assertTrue(weakPoints.length >= 1);
      const wp = weakPoints.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(wp !== undefined);

      // Step 9: Post-completion Teacher Grade Amendment (Audit Trail)
      const amended = await ctx.engine.amendAnswerScore(
        finished.id,
        q2.id,
        true, // amend to correct
        1.0,
        'Recurso provido pela banca examinadora por dubiedade redacional.'
      );
      assertEqual(amended.revisions.length, 1);
      assertEqual(amended.revisions[0].previousIsCorrect, false);
      assertEqual(amended.revisions[0].amendedIsCorrect, true);
      assertAlmostEqual(amended.scorePercentage, 100.0);
    }
  );
});
