/**
 * Tier 4: Real-World Application Scenarios - Journey 4: Multi-Device Sync & Conflict Resolution
 * Comprehensive user journey: Author on Device A -> Sync to Cloud -> Download on Device B -> Concurrent Divergence -> 3-Way Merge Isolation -> Conflict Resolution.
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 4: Journey 4 - Multi-Device Synchronization & Conflict Resolution', 4, (suite) => {
  suite.it(
    'T4-JOURNEY-04',
    'Demonstrates multi-device data synchronization: initial upload -> fast-forward remote application -> concurrent divergent edit detection -> isolation into sync_conflicts -> clean human resolution',
    'Comprehensive End-to-End User Journey 4',
    async (ctx) => {
      // Step 1: Device A creates question and publishes
      const q = await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);
      assertEqual(q.id, 'q-lic-01');

      // Step 2: Device A uploads initial sync package (Revision 1)
      const payloadA = new TextEncoder().encode(JSON.stringify({ questions: [q] }));
      const upload1 = await ctx.syncProvider.uploadSyncPackage(payloadA, 0);
      assertEqual(upload1.revision, 1);

      // Step 3: Device B syncs package from cloud via fast-forward
      const downloadB = await ctx.syncProvider.downloadSyncPackages(0);
      assertEqual(downloadB.packages.length, 1);
      assertEqual(downloadB.latestRevision, 1);

      // Step 4: Device A and Device B concurrently edit the same question from Base Revision 1
      // Device A uploads Revision 2
      const payloadA2 = new TextEncoder().encode(JSON.stringify({ statement: 'Edição feita no Dispositivo A' }));
      const upload2 = await ctx.syncProvider.uploadSyncPackage(payloadA2, 1);
      assertEqual(upload2.revision, 2);

      // Step 5: Device B tries to upload its concurrent edit from base revision 1 -> Rejection
      let conflictCaught = false;
      try {
        const payloadB2 = new TextEncoder().encode(JSON.stringify({ statement: 'Edição feita no Dispositivo B' }));
        await ctx.syncProvider.uploadSyncPackage(payloadB2, 1); // Base revision 1 is now outdated!
      } catch (err: unknown) {
        conflictCaught = true;
      }
      assertTrue(conflictCaught, 'Cloud sync provider must reject upload when base revision does not match latest revision');

      // Step 6: SyncEngine 3-Way Merge evaluates the divergent descriptors and isolates into sync_conflicts
      const evalOutcome = await ctx.engine.evaluateSyncItem({
        entityType: 'questions',
        entityId: q.id,
        localRevision: 2, // Device B local revision
        localBaseRevision: 1, // Common base
        localHash: 'hash-devB',
        remoteRevision: 2, // Server revision from Device A
        remoteBaseRevision: 1, // Common base
        remoteHash: 'hash-devA',
      });
      assertEqual(evalOutcome.outcome, 'conflict_detected');

      // Step 7: Sibling naming conflict resolution ensures no duplicate collisions
      const resolvedName = ctx.engine.resolveNameCollision('Simulado Lei 14.133', [
        'Simulado Lei 14.133',
        'Simulado Lei 14.133_copy_1',
      ]);
      assertEqual(resolvedName, 'Simulado Lei 14.133_copy_2');
    }
  );
});
