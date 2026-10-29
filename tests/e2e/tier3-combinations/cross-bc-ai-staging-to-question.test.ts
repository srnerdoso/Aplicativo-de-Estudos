/**
 * Tier 3: Cross-Feature Combinations - BC-05 AI Orchestration + BC-01 Questions
 * Verifies that AI question generation flows through StagedOperation queue into Question bank (AI-05, Guardrail 5).
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';

defineSuite('Tier 3: AI Staging to Question Bank Integration (BC-05 + BC-01)', 3, (suite) => {
  suite.it(
    'T3-STAGING-01',
    'Stages AI generated question proposal and converts into draft Question on human approval',
    'BC-05 -> BC-01 Staged Creation Workflow (AI-05, Guardrail 5)',
    async (ctx) => {
      // Step 1: AI generates candidate proposal
      const candidateDraft = await ctx.aiProvider.generateQuestionDraft('Direito Administrativo', 'medium');
      await ctx.engine.stageAiOperation('conv-pedagogical', candidateDraft);

      // Verify question is NOT in master bank yet
      const candidatePayload = JSON.parse(candidateDraft.payloadJson);
      let repoQ = await ctx.engine.getQuestion(candidatePayload.id);
      assertTrue(repoQ === null, 'Question must NOT exist before approval');

      // Step 2: Human reviews and approves staged operation
      await ctx.engine.resolveStagedOperation('conv-pedagogical', candidateDraft.operationId, 'approved');

      // Step 3: Question is created in BC-01 as draft
      repoQ = await ctx.engine.getQuestion(candidatePayload.id);
      assertTrue(repoQ !== null, 'Question must exist after approval');
      assertTrue(repoQ?.isDraft ?? false, 'New question from AI must start in draft status');
      assertEqual(repoQ?.originKind, 'ai_staged');
    }
  );
});
