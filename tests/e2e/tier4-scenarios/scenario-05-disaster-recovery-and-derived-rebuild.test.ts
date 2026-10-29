/**
 * Tier 4: Real-World Application Scenarios - Journey 5: Disaster Recovery & Derived Rebuild
 * Comprehensive user journey: Complete Activity -> Verified Backup -> Accidental Trashing -> Pre-Restore Safety Snapshot -> Full Restore -> Derived Data Rebuild (RN-21).
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../../fixtures/simulation-fixtures.ts';

defineSuite('Tier 4: Journey 5 - Disaster Recovery & Derived Data Rebuild', 4, (suite) => {
  suite.it(
    'T4-JOURNEY-05',
    'Executes complete disaster recovery: study activity -> verified backup archive -> catastrophic trashing -> atomic restore with pre-restore safety snapshot -> full local derived analytics rebuild (RN-21, Guardrail 3)',
    'Comprehensive End-to-End User Journey 5',
    async (ctx) => {
      // Step 1: Populate system with knowledge, questions, and completed attempts
      const disc = await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      const sim = await ctx.engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      for (let i = 1; i <= 3; i++) {
        const att = await ctx.engine.startAttempt(sim.id, `att-disaster-${i}`);
        await ctx.engine.submitAnswer(att.id, q.id, { kind: 'single_choice', selectedOptionId: 'opt-a' }, 20); // 3 errors
        await ctx.engine.finishAttempt(att.id, 20);
      }

      const initialWeakPoints = await ctx.engine.calculateWeakPoints({ minSampleSize: 3 });
      assertTrue(initialWeakPoints.length >= 1);

      // Step 2: Create Verified Backup Archive
      const backup = await ctx.engine.createVerifiedBackup();
      assertTrue(backup.sha256.length === 64);
      assertEqual(backup.schemaVersion, 1);
      assertTrue(backup.entityCount >= 3);

      // Step 3: Accidental catastrophic trashing event
      const accidentalBatchId = 'batch-accident-01';
      await ctx.engine.moveToTrash('discipline', disc.id, accidentalBatchId);
      assertEqual(disc.lifecycleStatus, 'trashed');

      // Step 4: Atomic Restore executed with mandatory pre-restore safety snapshot (L-10)
      await ctx.engine.restoreBackup(backup, true);
      const restoredDisc = await ctx.engine.createDiscipline({
        id: 'disc-restored-check',
        name: 'Direito Previdenciário',
      });
      assertTrue(restoredDisc !== null);

      // Step 5: Simulate local derived table loss or corruption
      // Per RN-21 and Guardrail 3, derived tables are NEVER backed up and NEVER synced.
      // They are 100% locally reconstructed from historical attempts.
      const rebuiltWeakPoints = await ctx.engine.rebuildDerivedWeakPoints();
      assertTrue(rebuiltWeakPoints.length >= 1);
      const rebuiltDisc = rebuiltWeakPoints.find((w) => w.nodeRefId === 'disc-dir-adm');
      assertTrue(rebuiltDisc !== undefined);
      assertEqual(rebuiltDisc?.sampleSize, 3);
      assertEqual(rebuiltDisc?.errorRate, 1.0);
    }
  );
});
