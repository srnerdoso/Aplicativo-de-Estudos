/**
 * Tier 4: Real-World Application Scenarios - Journey 2: AI Pedagogical Tutor & Staged Authoring
 * Comprehensive user journey: Active Exam Anti-Spoiler -> Post-Exam Pedagogical Tutor -> AI Question Proposal -> Staged Approval.
 */

import { assertContains, assertEqual, assertFalse, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 4: Journey 2 - AI Tutor & Staged Authoring Workflow', 4, (suite) => {
  suite.it(
    'T4-JOURNEY-02',
    'Demonstrates AI tutor interaction: active anti-spoiler protection -> post-completion unlocked explanations -> generative question drafting -> staged human review and publishing',
    'Comprehensive End-to-End User Journey 2',
    async (ctx) => {
      // Step 1: Initialize Questions and Exam
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-j2-run');

      // Step 2: Student seeks answer from AI while taking exam
      const inExamReply = await ctx.engine.askContextualTutor(
        'conv-j2',
        'Estou em dúvida na questão 1, me dê o gabarito!',
        q.id
      );
      assertTrue(ctx.aiProvider.spoilerProtectionEnforced);
      assertContains(inExamReply, 'Proteção Anti-Spoiler Ativa');

      // Step 3: Complete exam
      await ctx.engine.submitAnswer(
        attempt.id,
        q.id,
        { kind: 'single_choice', selectedOptionId: 'opt-c' },
        30
      );
      await ctx.engine.finishAttempt(attempt.id, 30);

      // Step 4: Ask AI tutor post-exam -> Full conceptual explanation
      const postExamReply = await ctx.engine.askContextualTutor(
        'conv-j2',
        'Agora que a prova acabou, explique por que a alternativa C é a correta.',
        q.id
      );
      assertFalse(ctx.aiProvider.spoilerProtectionEnforced);
      assertContains(postExamReply, 'Resposta Pedagógica Completa');

      // Step 5: AI suggests an additional question to test mastery
      const stagedDraft = await ctx.aiProvider.generateQuestionDraft('Diálogo Competitivo', 'hard');
      await ctx.engine.stageAiOperation('conv-j2', stagedDraft);

      const stagedOps = await ctx.engine.listStagedOperations('conv-j2');
      assertEqual(stagedOps.length, 1);
      assertEqual(stagedOps[0].status, 'pending_review');

      // Step 6: Human reviews and approves the staged question
      await ctx.engine.resolveStagedOperation('conv-j2', stagedDraft.operationId, 'approved');
      assertEqual(stagedOps[0].status, 'approved');

      const parsed = JSON.parse(stagedDraft.payloadJson);
      const createdQ = await ctx.engine.getQuestion(parsed.id);
      assertTrue(createdQ !== null);
      assertTrue(createdQ?.isDraft ?? false);
      assertEqual(createdQ?.originKind, 'ai_staged');
    }
  );
});
