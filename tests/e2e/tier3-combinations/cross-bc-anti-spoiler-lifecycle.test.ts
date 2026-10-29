/**
 * Tier 3: Cross-Feature Combinations - BC-02 Attempts + BC-05 AI Orchestration
 * Verifies dynamic AntiSpoilerPolicy lifecycle: strict redaction during exam, full unlock post-exam.
 */

import { assertContains, assertFalse, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 3: Anti-Spoiler Lifecycle Across Attempt States (BC-02 + BC-05)', 3, (suite) => {
  suite.it(
    'T3-SPOILER-01',
    'Enforces spoiler protection while attempt is active, then restores full tutor explanations immediately after attempt completion',
    'BC-02 <-> BC-05 Dynamic AntiSpoilerPolicy Lifecycle (AI-03, Guardrail 5)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      // Phase 1: Start Attempt -> Active
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-lifecycle-spoiler');

      const activeResponse = await ctx.engine.askContextualTutor(
        'conv-life',
        'Qual alternativa eu devo marcar na questão de diálogo competitivo?',
        'q-lic-01'
      );

      assertTrue(ctx.aiProvider.spoilerProtectionEnforced);
      assertContains(activeResponse, 'Proteção Anti-Spoiler Ativa');

      // Phase 2: Finish Attempt -> Status finished
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-c' },
        30
      );
      await ctx.engine.finishAttempt(attempt.id, 30);

      // Phase 3: Ask tutor again post-finish -> Spoiler protection lifted!
      const postFinishResponse = await ctx.engine.askContextualTutor(
        'conv-life',
        'Agora que terminei o simulado, por que a alternativa C é a correta?',
        'q-lic-01'
      );

      assertFalse(ctx.aiProvider.spoilerProtectionEnforced);
      assertContains(postFinishResponse, 'Resposta Pedagógica Completa');
    }
  );
});
