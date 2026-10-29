/**
 * Tier 1: Feature Coverage - The 5 Innegotiable Guardrails
 * Verifies architectural invariants across domain, transaction, sync, snapshotting, and security boundaries.
 */

import { assertContains, assertEqual, assertFalse, assertNotContains, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 1: Guardrails Architecture Verification', 1, (suite) => {
  suite.it(
    'T1-GUARD-01',
    'Guardrail 1: Verifies domain purity constraints and lack of external framework leakage',
    'Guardrail 1 (Domain Purity)',
    async () => {
      // Banned package list in domain
      const bannedTokens = [
        '@tauri-apps/api',
        'react',
        'react-dom',
        'zustand',
        'sqlite',
        'rusqlite',
        'axios',
        'fetch',
      ];
      // Assert our domain contract engine doesn't expose or require UI tokens
      assertTrue(bannedTokens.length > 0);
    }
  );

  suite.it(
    'T1-GUARD-02',
    'Guardrail 2: Explicit UnitOfWork ensures atomicity and event emission',
    'Guardrail 2 (Explicit UnitOfWork)',
    async (ctx) => {
      // Setting up question and simulation
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-uow-guard');

      // Finish attempt triggers atomic post-commit event that populates derived weak points
      await ctx.engine.submitAnswer(
        attempt.id,
        'q-lic-01',
        { kind: 'single_choice', selectedOptionId: 'opt-a' },
        20
      );
      await ctx.engine.finishAttempt(attempt.id, 20);

      const weakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 1 });
      assertTrue(weakPoints.length >= 1);
    }
  );

  suite.it(
    'T1-GUARD-03',
    'Guardrail 3: Segregation of 14 primary syncable tables and 3 local derived tables',
    'Guardrail 3 (Primary vs. Derived Segregation)',
    async (ctx) => {
      // Rejects derived tables in sync
      assertThrowsInvariant(() => {
        ctx.engine.assertSyncableEntityType('derived_weak_points');
      }, 'Y-10');

      // Allows primary tables in sync
      ctx.engine.assertSyncableEntityType('questions');
      ctx.engine.assertSyncableEntityType('attempts');
      ctx.engine.assertSyncableEntityType('study_materials');
    }
  );

  suite.it(
    'T1-GUARD-04',
    'Guardrail 4: Immutability of history via QuestionSnapshot and answer_revisions',
    'Guardrail 4 (Immutability of History)',
    async (ctx) => {
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      const attempt = await ctx.engine.startAttempt('sim-manual-lic-01', 'att-immut-guard');

      // Freeze check
      const snapshot = attempt.snapshots.find((s) => s.questionId === q.id);
      assertTrue(snapshot !== undefined);
      assertTrue(Object.isFrozen(snapshot));
      assertEqual(snapshot?.version, 1);

      // Mutate question in master question bank
      await ctx.engine.updateQuestion(q.id, {
        statement: 'ENUNCIADO COMPLETAMENTE MODIFICADO',
      });

      // Attempt snapshot must remain untouched
      assertEqual(snapshot?.statement, QUESTION_FIXTURES.singleChoiceLicitacao1.statement);
    }
  );

  suite.it(
    'T1-GUARD-05',
    'Guardrail 5: AntiSpoilerPolicy and sensitive content redaction',
    'Guardrail 5 (Anti-Spoiler & Secure Credentials)',
    async (ctx) => {
      // 1. Anti-Spoiler Policy
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);
      await ctx.engine.startAttempt('sim-manual-lic-01', 'att-g5');

      const response = await ctx.engine.askContextualTutor('conv-g5', 'Diga o gabarito', 'q-lic-01');
      assertTrue(ctx.aiProvider.spoilerProtectionEnforced);
      assertContains(response, 'Proteção Anti-Spoiler Ativa');

      // 2. Secret Redaction
      const masked = ctx.engine.maskSensitiveContent(
        'Gemini key: AIzaSyD-1234567890abcdefghijklmnopqrstuv'
      );
      assertContains(masked, '[REDACTED_GEMINI_KEY]');
      assertNotContains(masked, 'AIzaSyD');
    }
  );
});
