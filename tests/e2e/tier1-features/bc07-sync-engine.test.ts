/**
 * Tier 1: Feature Coverage - BC-07 Multi-Device Synchronization
 * Covers Features 40-43 from PROJECT.md in isolation.
 */

import { assertEqual, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { SYNC_FIXTURES } from '../../fixtures/sync-fixtures.ts';

defineSuite('Tier 1: BC-07 Multi-Device Synchronization', 1, (suite) => {
  suite.it(
    'T1-BC07-01',
    'Applies remote change under fast-forward merge condition',
    'BC-07 3-Way Merge Fast-Forward (Y-03, DY-03)',
    async (ctx) => {
      const outcome = await ctx.engine.evaluateSyncItem(SYNC_FIXTURES.syncItemFastForward);
      assertEqual(outcome.outcome, 'apply_remote');
    }
  );

  suite.it(
    'T1-BC07-02',
    'Detects conflict when both local and remote diverged from same base revision',
    'BC-07 Divergence & Conflict Isolation (Y-04..Y-06)',
    async (ctx) => {
      const outcome = await ctx.engine.evaluateSyncItem(SYNC_FIXTURES.syncItemDivergentConflict);
      assertEqual(outcome.outcome, 'conflict_detected');
    }
  );

  suite.it(
    'T1-BC07-03',
    'Returns no_op when local and remote revisions and hashes are identical',
    'BC-07 Idempotent Sync Evaluation',
    async (ctx) => {
      const outcome = await ctx.engine.evaluateSyncItem(SYNC_FIXTURES.syncItemIdenticalNoOp);
      assertEqual(outcome.outcome, 'no_op');
    }
  );

  suite.it(
    'T1-BC07-04',
    'Resolves sibling name collision with incremented _copy_n suffix without chaining (Y-07)',
    'BC-07 Deterministic Suffix Renaming (Y-07, DY-04)',
    async (ctx) => {
      const resolved = ctx.engine.resolveNameCollision(
        'Direito Tributário',
        SYNC_FIXTURES.siblingNamesCollision
      );
      assertEqual(resolved, 'Direito Tributário_copy_3');
    }
  );

  suite.it(
    'T1-BC07-05',
    'Strictly rejects synchronization of local derived tables (Y-10, Guardrail 3)',
    'BC-07 Derived Table Sync Barrier (Y-10, Guardrail 3)',
    async (ctx) => {
      assertThrowsInvariant(() => {
        ctx.engine.assertSyncableEntityType('derived_weak_points');
      }, 'Y-10');

      assertThrowsInvariant(() => {
        ctx.engine.assertSyncableEntityType('derived_rag_chunks');
      }, 'Y-10');

      assertThrowsInvariant(() => {
        ctx.engine.assertSyncableEntityType('derived_rag_chunks_fts');
      }, 'Y-10');
    }
  );
});
