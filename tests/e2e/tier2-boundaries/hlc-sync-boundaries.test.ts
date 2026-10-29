/**
 * Tier 2: Boundary & Corner Cases - HLC & Sync Engine
 * Covers derived table barrier (Y-10), renaming collisions, non-linear history, and large gaps.
 */

import { assertEqual, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';

defineSuite('Tier 2: HLC & Sync Engine Boundaries', 2, (suite) => {
  suite.it(
    'T2-SYNC-01',
    'Rejects synchronization of any derived table prefix or virtual table (Y-10, Guardrail 3)',
    'BC-07 Derived Table Rejection (Y-10)',
    async (ctx) => {
      const derivedNames = [
        'derived_weak_points',
        'derived_rag_chunks',
        'derived_rag_chunks_fts',
        'derived_analytics_summary',
      ];

      for (const name of derivedNames) {
        assertThrowsInvariant(() => {
          ctx.engine.assertSyncableEntityType(name);
        }, 'Y-10');
      }
    }
  );

  suite.it(
    'T2-SYNC-02',
    'Permits synchronization of all 14 primary syncable tables',
    'BC-07 Primary Table Acceptance',
    async (ctx) => {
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

      for (const t of primaryTables) {
        ctx.engine.assertSyncableEntityType(t);
      }
    }
  );

  suite.it(
    'T2-SYNC-03',
    'Handles name collision when base name already ends with _copy_1, producing _copy_2 without chaining (Y-07)',
    'BC-07 Suffix Clean Renaming (Y-07)',
    async (ctx) => {
      const existing = ['Direito Penal', 'Direito Penal_copy_1'];
      const resolved = ctx.engine.resolveNameCollision('Direito Penal_copy_1', existing);
      assertEqual(resolved, 'Direito Penal_copy_2');
    }
  );

  suite.it(
    'T2-SYNC-04',
    'Correctly identifies fast-forward across a large revision jump (e.g. revision 1 to 100)',
    'BC-07 Large Revision Gap Fast-Forward',
    async (ctx) => {
      const outcome = await ctx.engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: 'q-gap-1',
        localRevision: 1,
        localBaseRevision: 0,
        localHash: 'hash-1',
        remoteRevision: 100,
        remoteBaseRevision: 1,
        remoteHash: 'hash-100',
      });
      assertEqual(outcome.outcome, 'apply_remote');
    }
  );

  suite.it(
    'T2-SYNC-05',
    'Detects conflict when local and remote both advanced non-linearly from different bases',
    'BC-07 Non-linear History Conflict Isolation',
    async (ctx) => {
      const outcome = await ctx.engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: 'q-conflict-deep',
        localRevision: 50,
        localBaseRevision: 40,
        localHash: 'hash-loc-50',
        remoteRevision: 48,
        remoteBaseRevision: 35, // different base
        remoteHash: 'hash-rem-48',
      });
      assertEqual(outcome.outcome, 'conflict_detected');
    }
  );
});
