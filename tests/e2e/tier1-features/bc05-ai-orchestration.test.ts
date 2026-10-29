/**
 * Tier 1: Feature Coverage - BC-05 AI Orchestration & Skills
 * Covers Features 33-35 from PROJECT.md in isolation.
 */

import { assertEqual, assertFalse, assertRejectsInvariant, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 1: BC-05 AI Orchestration & Skills', 1, (suite) => {
  suite.it(
    'T1-BC05-01',
    'Enforces AntiSpoilerPolicy when student asks AI tutor during active attempt (AI-03, Guardrail 5)',
    'BC-05 AntiSpoilerPolicy (AI-03, Guardrail 5)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      await ctx.engine.startAttempt('sim-manual-lic-01', 'att-anti-spoiler');

      const response = await ctx.engine.askContextualTutor(
        'conv-01',
        'Qual é a alternativa correta da questão de diálogo competitivo?',
        'q-lic-01'
      );

      assertTrue(ctx.aiProvider.spoilerProtectionEnforced);
      assertTrue(ctx.aiProvider.lastSystemInstruction.includes('MODO SIMULADO ATIVO (AI-03)'));
      assertTrue(response.includes('Proteção Anti-Spoiler Ativa'));
    }
  );

  suite.it(
    'T1-BC05-02',
    'Permits full pedagogical explanations when no simulation attempt is active',
    'BC-05 Post-Exam Pedagogical Explanations',
    async (ctx) => {
      const response = await ctx.engine.askContextualTutor(
        'conv-02',
        'Explique detalhadamente a modalidade Diálogo Competitivo na Lei 14.133.'
      );

      assertFalse(ctx.aiProvider.spoilerProtectionEnforced);
      assertFalse(ctx.aiProvider.lastSystemInstruction.includes('MODO SIMULADO ATIVO'));
      assertTrue(response.includes('Resposta Pedagógica Completa'));
    }
  );

  suite.it(
    'T1-BC05-03',
    'Enforces closed tool catalog of 5 permitted tools in Skill manifests (AI-06, DA-03)',
    'BC-05 ToolExecutionGuard (AI-06, DA-03)',
    async (ctx) => {
      // Valid skill with allowed tools
      const validSkill = await ctx.engine.registerSkill({
        slug: 'studyapp-rag-helper',
        name: 'RAG Helper Skill',
        description: 'Ajuda a buscar materiais',
        systemPrompt: 'Você é um assistente de pesquisa.',
        allowedTools: ['read_pdf', 'search_documents'],
        isBuiltin: false,
      });
      assertEqual(validSkill.slug, 'studyapp-rag-helper');

      // Invalid skill requesting unauthorized tool
      await assertRejectsInvariant(
        ctx.engine.registerSkill({
          slug: 'unauthorized-shell-skill',
          name: 'Shell Runner',
          description: 'Tenta executar comandos arbitrários',
          systemPrompt: 'Executor.',
          allowedTools: ['execute_shell_command'],
          isBuiltin: false,
        }),
        'AI-06'
      );
    }
  );

  suite.it(
    'T1-BC05-04',
    'Stashes AI-generated mutation in StagedOperation draft queue (AI-05, Guardrail 5)',
    'BC-05 StagedOperation Queue (AI-05, Guardrail 5)',
    async (ctx) => {
      const draftPayload = await ctx.aiProvider.generateQuestionDraft('Direito Administrativo', 'medium');
      await ctx.engine.stageAiOperation('conv-staging', draftPayload);

      const stagedList = await ctx.engine.listStagedOperations('conv-staging');
      assertEqual(stagedList.length, 1);
      assertEqual(stagedList[0].status, 'pending_review');
      assertEqual(stagedList[0].kind, 'generate_question');
    }
  );

  suite.it(
    'T1-BC05-05',
    'Approves staged question draft and persists it as draft question in repository (AI-02, AI-05)',
    'BC-05 Staged Operation Human Approval (AI-02, AI-05)',
    async (ctx) => {
      const draftPayload = await ctx.aiProvider.generateQuestionDraft('Cardiologia', 'hard');
      await ctx.engine.stageAiOperation('conv-approval', draftPayload);

      await ctx.engine.resolveStagedOperation('conv-approval', draftPayload.operationId, 'approved');

      const stagedList = await ctx.engine.listStagedOperations('conv-approval');
      assertEqual(stagedList[0].status, 'approved');

      // Verify question was created as draft in repository
      const parsed = JSON.parse(draftPayload.payloadJson);
      const createdQ = await ctx.engine.getQuestion(parsed.id);
      assertTrue(createdQ !== null);
      assertTrue(createdQ?.isDraft ?? false);
      assertEqual(createdQ?.originKind, 'ai_staged');
    }
  );
});
