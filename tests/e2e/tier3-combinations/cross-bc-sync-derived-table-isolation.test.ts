/**
 * Tier 3: Cross-Feature Combinations - BC-03 Analytics + BC-07 Multi-Device Sync
 * Verifies strict barrier preventing derived analytics tables from participating in sync (Y-10, Guardrail 3).
 */

import { assertEqual, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';

defineSuite('Tier 3: Derived Table Isolation Barrier (BC-03 + BC-07)', 3, (suite) => {
  suite.it(
    'T3-ISOLATION-01',
    'Sync engine accepts primary attempt table while strictly throwing Y-10 on derived weak points table',
    'BC-03 <-> BC-07 Derived Table Isolation (Y-10, Guardrail 3)',
    async (ctx) => {
      // 1. Primary table sync evaluation succeeds
      const primaryOutcome = await ctx.engine.evaluateSyncItem({
        entityType: 'attempts',
        entityId: 'att-sync-01',
        localRevision: 5,
        localBaseRevision: 4,
        localHash: 'hash-loc-att',
        remoteRevision: 6,
        remoteBaseRevision: 5,
        remoteHash: 'hash-rem-att',
      });
      assertEqual(primaryOutcome.outcome, 'apply_remote');

      // 2. Derived table sync evaluation throws Y-10
      assertThrowsInvariant(() => {
        ctx.engine.assertSyncableEntityType('derived_weak_points');
      }, 'Y-10');
    }
  );
});
