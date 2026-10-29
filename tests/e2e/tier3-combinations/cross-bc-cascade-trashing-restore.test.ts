/**
 * Tier 3: Cross-Feature Combinations - BC-01 Knowledge + BC-06 Lifecycle
 * Verifies atomic cascade deletion and restoration under a shared TrashBatchId (DL-01, L-01..L-03).
 */

import { assertEqual } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';

defineSuite('Tier 3: Cascade Trashing & Atomic Restoration (BC-01 + BC-06)', 3, (suite) => {
  suite.it(
    'T3-CASCADE-01',
    'Trashing a discipline cascades soft delete to all child subjects under single TrashBatchId and restores them atomically',
    'BC-01 <-> BC-06 Atomic Cascade Restoration (L-01..L-03)',
    async (ctx) => {
      const disc = await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const subj1 = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);
      const subj2 = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.contratosAdm);

      const batchId = 'batch-cascade-01';

      // Trashing discipline cascades to subjects
      await ctx.engine.moveToTrash('discipline', disc.id, batchId);
      assertEqual(disc.lifecycleStatus, 'trashed');
      assertEqual(subj1.lifecycleStatus, 'trashed');
      assertEqual(subj2.lifecycleStatus, 'trashed');

      // Atomic restore by batchId recovers all nodes
      await ctx.engine.restoreTrashBatch(batchId);
      assertEqual(disc.lifecycleStatus, 'active');
      assertEqual(subj1.lifecycleStatus, 'active');
      assertEqual(subj2.lifecycleStatus, 'active');
    }
  );
});
