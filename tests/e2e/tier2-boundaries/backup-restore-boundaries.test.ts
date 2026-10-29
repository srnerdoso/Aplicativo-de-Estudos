/**
 * Tier 2: Boundary & Corner Cases - Backup & Atomic Restore
 * Covers mandatory pre-restore safety snapshots (L-10), archive corruption (L-09), and forward schema incompatibility (L-11).
 */

import { assertEqual, assertRejectsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';

defineSuite('Tier 2: Backup & Restore Safety Boundaries', 2, (suite) => {
  suite.it(
    'T2-BAK-01',
    'Rejects restoration if pre-restore safety snapshot was not created (L-10)',
    'BC-06 Mandatory Pre-Restore Snapshot (L-10)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const backup = await ctx.engine.createVerifiedBackup();

      // preRestoreSnapshotCreated = false
      await assertRejectsInvariant(
        ctx.engine.restoreBackup(backup, false),
        'L-10'
      );
    }
  );

  suite.it(
    'T2-BAK-02',
    'Rejects restore if computed SHA-256 does not match archive header SHA-256 (L-09)',
    'BC-06 Corrupted Archive SHA Mismatch (L-09)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const backup = await ctx.engine.createVerifiedBackup();

      // Tamper with payload
      const tamperedBackup = {
        ...backup,
        payloadJson: backup.payloadJson + '/* tampered data */',
      };

      await assertRejectsInvariant(
        ctx.engine.restoreBackup(tamperedBackup, true),
        'L-09'
      );
    }
  );

  suite.it(
    'T2-BAK-03',
    'Rejects restore if backup schema version is greater than current app schema version (L-11)',
    'BC-06 Forward Migration Rejection (L-11)',
    async (ctx) => {
      const backup = await ctx.engine.createVerifiedBackup();
      const futureBackup = {
        ...backup,
        schemaVersion: 2, // Current is 1
      };

      await assertRejectsInvariant(
        ctx.engine.restoreBackup(futureBackup, true),
        'L-11'
      );
    }
  );

  suite.it(
    'T2-BAK-04',
    'Creates and restores zero-entity backup maintaining clean relational consistency',
    'BC-06 Empty Backup Boundary',
    async (ctx) => {
      // Empty system
      const emptyBackup = await ctx.engine.createVerifiedBackup();
      assertEqual(emptyBackup.entityCount, 0);

      await ctx.engine.restoreBackup(emptyBackup, true);
      const questions = await ctx.engine.listQuestions();
      assertEqual(questions.length, 0);
    }
  );

  suite.it(
    'T2-BAK-05',
    'Rejects trash retention purge with invalid retention days < 1 (L-04)',
    'BC-06 Trash Retention Window Boundary (L-04)',
    async (ctx) => {
      await assertRejectsInvariant(
        ctx.engine.purgeExpiredTrash(0),
        'L-04'
      );
    }
  );
});
