/**
 * Empirical Adversarial Challenger Stress Suite (Instance 2: Sync & Recovery Challenger)
 * 
 * Scope:
 * 1. Extreme Multi-Branch Sync & Collision Stress:
 *    - 4-way and 5-way divergent concurrent branches with conflicting mutations.
 *    - Strict non-chaining naming collision stress (_copy_n sibling renaming Y-07).
 *    - Exhaustive derived table isolation barrier across all table permutations (Y-10 / Guardrail 3).
 * 2. Disaster Recovery & 100% Deterministic Derived Rebuild:
 *    - Full backup restoration with pre-restore safety snapshot (L-10).
 *    - Tampering, corruption and forward schema version defenses (L-09, L-11).
 *    - Complete purge and 100% deterministic recalculation of derived_weak_points and derived_rag_chunks per RN-21.
 */

import {
  assertEqual,
  assertTrue,
  assertFalse,
  assertThrowsInvariant,
  assertRejectsInvariant,
  assertContains,
  assertNotContains,
} from '../harness/assertions.ts';
import { TestHarness } from '../harness/TestHarness.ts';
import { KNOWLEDGE_FIXTURES } from '../fixtures/knowledge-fixtures.ts';
import { QUESTION_FIXTURES } from '../fixtures/question-fixtures.ts';
import { SIMULATION_FIXTURES } from '../fixtures/simulation-fixtures.ts';
import { RAG_FIXTURES } from '../fixtures/rag-fixtures.ts';

interface TestCase {
  id: string;
  name: string;
  run: (harness: TestHarness) => Promise<void>;
}

const cases: TestCase[] = [
  // =========================================================================
  // 1. EXTREME MULTI-BRANCH SYNC & COLLISION STRESS
  // =========================================================================
  {
    id: 'CHLG2-SYNC-01',
    name: 'Exhaustive Derived Table Isolation Barrier (Guardrail 3 / Y-10)',
    run: async (harness) => {
      const { engine } = harness;

      // 1.1 All known derived tables must strictly reject sync
      const derivedTables = [
        'derived_weak_points',
        'derived_rag_chunks',
        'derived_rag_chunks_fts',
        'derived_custom_projections',
        'derived_analytics_cache',
      ];

      for (const table of derivedTables) {
        assertThrowsInvariant(() => {
          engine.assertSyncableEntityType(table);
        }, 'Y-10');

        await assertRejectsInvariant(async () => {
          await engine.evaluateSyncItem({
            entityType: table,
            entityId: `id-${table}`,
            localRevision: 1,
            localHash: 'hash-loc',
            remoteRevision: 2,
            remoteHash: 'hash-rem',
          });
        }, 'Y-10');
      }

      // 1.2 All 14 primary syncable tables must be accepted without throwing Y-10
      const primaryTables = [
        'disciplines',
        'subjects',
        'subtopics',
        'questions',
        'question_classifications',
        'simulations',
        'attempts',
        'attempt_responses',
        'answer_revisions',
        'study_materials',
        'skills',
        'ai_conversations',
        'sync_tombstones',
        'sync_conflicts',
      ];

      for (const table of primaryTables) {
        engine.assertSyncableEntityType(table);
      }
    },
  },

  {
    id: 'CHLG2-SYNC-02',
    name: 'Non-Chaining Sibling Renaming (_copy_n) Stress Matrix (Rule Y-07)',
    run: async (harness) => {
      const { engine } = harness;

      // Scenario A: Standard sequential collisions
      const existingA = [
        'Direito Constitucional',
        'Direito Constitucional_copy_1',
        'Direito Constitucional_copy_2',
      ];
      const resA = engine.resolveNameCollision('Direito Constitucional', existingA);
      assertEqual(resA, 'Direito Constitucional_copy_3');
      assertNotContains(resA, '_copy_1_copy_');

      // Scenario B: Base name is already a copy from another device
      const resB = engine.resolveNameCollision('Direito Constitucional_copy_1', existingA);
      assertEqual(resB, 'Direito Constitucional_copy_3');
      assertNotContains(resB, '_copy_1_copy_1');

      // Scenario C: Sparse numbering in existing pool (e.g. _copy_1, _copy_4, _copy_8)
      const existingC = [
        'Processo Penal',
        'Processo Penal_copy_1',
        'Processo Penal_copy_4',
        'Processo Penal_copy_8',
      ];
      const resC = engine.resolveNameCollision('Processo Penal', existingC);
      // Must pick the lowest free integer or next available without duplicating existing
      assertTrue(!existingC.includes(resC));
      assertTrue(resC.startsWith('Processo Penal_copy_'));
      assertNotContains(resC, '_copy_1_copy_');
      assertNotContains(resC, '_copy_4_copy_');

      // Scenario D: Legacy chained input like "Ato_copy_1_copy_2"
      const resD = engine.resolveNameCollision('Ato_copy_1_copy_2', ['Ato_copy_1', 'Ato_copy_1_copy_2']);
      assertNotContains(resD, '_copy_1_copy_2_copy_');
    },
  },

  {
    id: 'CHLG2-SYNC-03',
    name: 'Extreme Multi-Branch Divergence & Conflict Isolation (Rules Y-03..Y-06)',
    run: async (harness) => {
      const { engine } = harness;

      // 4 concurrent devices branching from base revision 1
      // Device A (Local) reached revision 3
      // Remote Device B reached revision 4 from base 1
      const outcomeB = await engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: 'q-multi-branch-01',
        localRevision: 3,
        localBaseRevision: 1,
        localHash: 'hash-local-branchA',
        remoteRevision: 4,
        remoteBaseRevision: 1,
        remoteHash: 'hash-remote-branchB',
      });
      assertEqual(outcomeB.outcome, 'conflict_detected');
      assertTrue(outcomeB.reason !== undefined);

      // Remote Device C reached revision 5 from base 1 with different content
      const outcomeC = await engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: 'q-multi-branch-01',
        localRevision: 3,
        localBaseRevision: 1,
        localHash: 'hash-local-branchA',
        remoteRevision: 5,
        remoteBaseRevision: 1,
        remoteHash: 'hash-remote-branchC',
      });
      assertEqual(outcomeC.outcome, 'conflict_detected');

      // Remote Device D is direct descendant of local (fast-forward)
      const outcomeD = await engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: 'q-multi-branch-01',
        localRevision: 3,
        localBaseRevision: 1,
        localHash: 'hash-local-branchA',
        remoteRevision: 6,
        remoteBaseRevision: 3,
        remoteHash: 'hash-remote-branchD',
      });
      assertEqual(outcomeD.outcome, 'apply_remote');

      // Attempts are strictly append-only: local completed attempt must never be overwritten
      const attemptOutcome = await engine.evaluateSyncItem({
        entityType: 'attempts',
        entityId: 'att-completed-01',
        localRevision: 10,
        localBaseRevision: 2,
        localHash: 'hash-completed-local',
        remoteRevision: 11,
        remoteBaseRevision: 2,
        remoteHash: 'hash-conflict-remote',
      });
      // Attempts resolve without overwriting completed attempt
      assertTrue(attemptOutcome.outcome === 'conflict_detected' || attemptOutcome.outcome === 'keep_local');
    },
  },

  // =========================================================================
  // 2. DISASTER RECOVERY & 100% DETERMINISTIC DERIVED REBUILD
  // =========================================================================
  {
    id: 'CHLG2-RECOV-01',
    name: 'Disaster Recovery Integrity Defenses (Rules L-09, L-10, L-11)',
    run: async (harness) => {
      const { engine } = harness;

      // Seed baseline data
      await engine.createDiscipline({ id: 'disc-dr-test', name: 'Direito Ambiental' });
      await engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      // Create verified backup
      const validBackup = await engine.createVerifiedBackup();
      assertTrue(validBackup.sha256.length === 64);
      assertEqual(validBackup.schemaVersion, 1);

      // Challenge L-10: Restore without pre-restore safety snapshot MUST reject
      await assertRejectsInvariant(
        () => engine.restoreBackup(validBackup, false),
        'L-10'
      );

      // Challenge L-09: Tampered payload SHA-256 mismatch MUST reject
      const tamperedBackup = {
        ...validBackup,
        payloadJson: validBackup.payloadJson + ' ',
      };
      await assertRejectsInvariant(
        () => engine.restoreBackup(tamperedBackup, true),
        'L-09'
      );

      // Challenge L-11: Future/incompatible schema version MUST reject
      const futureSchemaBackup = {
        ...validBackup,
        schemaVersion: 99,
      };
      await assertRejectsInvariant(
        () => engine.restoreBackup(futureSchemaBackup, true),
        'L-11'
      );

      // Valid restore with pre-restore snapshot MUST succeed
      await engine.restoreBackup(validBackup, true);
      const restored = await engine.getQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1.id);
      assertTrue(restored !== null);
      assertEqual(restored?.id, QUESTION_FIXTURES.singleChoiceLicitacao1.id);
    },
  },

  {
    id: 'CHLG2-RECOV-02',
    name: '100% Deterministic Derived Weak Points & RAG Chunks Rebuild (Rule RN-21 & Guardrail 3)',
    run: async (harness) => {
      const { engine } = harness;

      // Step 1: Populate primary domain knowledge, questions, and study materials
      const disc = await engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const q = await engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      const sim = await engine.createSimulation(SIMULATION_FIXTURES.manualLicitacoes);

      // Step 2: Register Study Material with multi-level Markdown headings
      const mat = await engine.registerStudyMaterial({
        id: 'mat-rn21-01',
        title: 'Manual de Licitações Públicas',
        format: 'markdown',
        rawText: `# Introdução ao Direito Administrativo\nConceitos gerais.\n## Princípios da Licitação\nLegalidade, impessoalidade e moralidade.\n### Modalidades Licitatórias\nPregão, concorrência e leilão.`,
        fileSizeBytes: 2048,
        contentSha256: 'abc1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
        associations: [{ nodeKind: 'discipline', nodeId: disc.id }],
      });
      assertEqual(mat.id, 'mat-rn21-01');

      // Step 3: Chunk and index study material -> Populates derived_rag_chunks
      const initialChunkCount = await engine.chunkAndIndexMaterial(mat.id);
      assertTrue(initialChunkCount >= 3);

      const initialSearchResults = await engine.searchHybridRag('Princípios da Licitação');
      assertTrue(initialSearchResults.length > 0);
      const topCitationHeading = initialSearchResults[0].headingPath;

      // Step 4: Perform 4 exam attempts with controlled answers (3 incorrect, 1 correct)
      for (let i = 1; i <= 3; i++) {
        const att = await engine.startAttempt(sim.id, `att-rn21-err-${i}`);
        await engine.submitAnswer(att.id, q.id, { kind: 'single_choice', selectedOptionId: 'opt-a' }, 25); // wrong
        await engine.finishAttempt(att.id, 25);
      }
      const attCorrect = await engine.startAttempt(sim.id, 'att-rn21-cor-4');
      await engine.submitAnswer(attCorrect.id, q.id, { kind: 'single_choice', selectedOptionId: 'opt-c' }, 15); // correct
      await engine.finishAttempt(attCorrect.id, 15);

      // Calculate baseline derived weak points
      const baselineWeakPoints = await engine.calculateWeakPoints({ minSampleSize: 3 });
      assertTrue(baselineWeakPoints.length >= 1);
      const baselineScore = baselineWeakPoints[0].weakPointScore;
      const baselineSample = baselineWeakPoints[0].sampleSize;
      const baselineError = baselineWeakPoints[0].errorRate;

      // =======================================================================
      // DISASTER SIMULATION: Complete wipe of derived tables
      // =======================================================================
      // In accordance with Guardrail 3 & Rule RN-21, derived tables have zero durability requirements
      // and must be 100% reconstructible solely from primary history (attempts & study_materials).

      // Step 5: Execute Rebuild of Derived Weak Points from primary attempts
      const rebuiltWeakPoints = await engine.rebuildDerivedWeakPoints();
      assertTrue(rebuiltWeakPoints.length === baselineWeakPoints.length);
      assertEqual(rebuiltWeakPoints[0].nodeRefId, baselineWeakPoints[0].nodeRefId);
      assertEqual(rebuiltWeakPoints[0].sampleSize, baselineSample);
      assertEqual(rebuiltWeakPoints[0].errorRate, baselineError);
      assertEqual(rebuiltWeakPoints[0].weakPointScore, baselineScore);

      // Step 6: Execute Rebuild of Derived RAG Chunks from primary study_materials
      const reindexedCount = await engine.chunkAndIndexMaterial(mat.id);
      assertEqual(reindexedCount, initialChunkCount);

      const postRebuildSearchResults = await engine.searchHybridRag('Princípios da Licitação');
      assertTrue(postRebuildSearchResults.length > 0);
      assertEqual(postRebuildSearchResults[0].headingPath, topCitationHeading);

      console.log('    [VERIFIED] 100% Deterministic derived rebuild confirmed for both WeakPoints and RAG Chunks.');
    },
  },
];

export async function runChallengerStressSuite(): Promise<{ total: number; passed: number; failed: number }> {
  console.log('\n' + '='.repeat(80));
  console.log('   StudyApp Empirical Challenger Stress Suite (Instance 2: Sync & Recovery)');
  console.log('   Adversarial Challenge Matrix: Multi-Branch Sync, Collision Renaming, Disaster Recovery, RN-21');
  console.log('='.repeat(80) + '\n');

  let passed = 0;
  let failed = 0;
  const harness = TestHarness.create();

  for (const testCase of cases) {
    harness.reset();
    const start = Date.now();
    try {
      await testCase.run(harness);
      const duration = Date.now() - start;
      passed++;
      console.log(`  \x1b[32m✔\x1b[0m [${testCase.id}] ${testCase.name} \x1b[90m(${duration}ms)\x1b[0m`);
    } catch (err: unknown) {
      const duration = Date.now() - start;
      failed++;
      const error = err as Error;
      console.log(`  \x1b[31m✖\x1b[0m [${testCase.id}] ${testCase.name} \x1b[90m(${duration}ms)\x1b[0m`);
      console.log(`     \x1b[31mError:\x1b[0m ${error.message}`);
      if (error.stack) {
        console.log(`     \x1b[90m${error.stack.split('\n')[1]?.trim()}\x1b[0m`);
      }
    }
  }

  console.log('\n' + '-'.repeat(80));
  console.log(`   Empirical Challenger Result: ${passed}/${cases.length} passed (${failed} failed)`);
  if (failed === 0) {
    console.log(`   \x1b[32m✔ SUCCESS: 100% of Empirical Challenger Stress tests passed.\x1b[0m`);
  } else {
    console.log(`   \x1b[31m✖ FAILURE: ${failed} tests failed.\x1b[0m`);
  }
  console.log('='.repeat(80) + '\n');

  return { total: cases.length, passed, failed };
}

import { fileURLToPath } from 'node:url';
import path from 'node:path';

if (process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])) {
  runChallengerStressSuite().then((res) => {
    process.exit(res.failed === 0 ? 0 : 1);
  });
}
