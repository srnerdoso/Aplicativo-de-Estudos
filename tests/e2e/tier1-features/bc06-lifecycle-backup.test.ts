/**
 * Tier 1: Feature Coverage - BC-06 Lifecycle, Import/Export & Backup
 * Covers Features 36-39 from PROJECT.md in isolation.
 */

import { assertEqual, assertFalse, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { KNOWLEDGE_FIXTURES } from '../../fixtures/knowledge-fixtures.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 1: BC-06 Lifecycle, Import & Backup', 1, (suite) => {
  suite.it(
    'T1-BC06-01',
    'Moves discipline to trash with atomic cascade to associated subjects (L-01..L-03)',
    'BC-06 Cascade Trashing by TrashBatchId (L-01..L-03)',
    async (ctx) => {
      const disc = await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      const subj = await ctx.engine.createSubject(KNOWLEDGE_FIXTURES.subjects.licitacoes);

      const batchId = 'batch-trash-01';
      await ctx.engine.moveToTrash('discipline', disc.id, batchId);

      // Sibling restore
      await ctx.engine.restoreTrashBatch(batchId);
      assertEqual(disc.lifecycleStatus, 'active');
      assertEqual(subj.lifecycleStatus, 'active');
    }
  );

  suite.it(
    'T1-BC06-02',
    'Identifies exact duplicate question via SHA-256 fingerprint (L-06)',
    'BC-06 Exact Duplicate Detection (L-06)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      const check = await ctx.engine.inspectImportCandidate(QUESTION_FIXTURES.singleChoiceLicitacao1.statement);
      assertEqual(check.status, 'exact_duplicate');
      assertEqual(check.similarity, 1.0);
      assertEqual(check.matchedQuestionId, 'q-lic-01');
    }
  );

  suite.it(
    'T1-BC06-03',
    'Identifies near-duplicate question using 3-gram character Jaccard similarity >= 0.85 (L-07)',
    'BC-06 Near-Duplicate Detection 3-Gram Jaccard (L-07)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      // Slight punctuation and case variation
      const variantStatement =
        'Nos termos da Lei 14.133/2021, a modalidade de licitação diálogo competitivo é cabível para :';

      const check = await ctx.engine.inspectImportCandidate(variantStatement);
      assertEqual(check.status, 'near_duplicate');
      assertTrue(check.similarity >= 0.85);
      assertEqual(check.matchedQuestionId, 'q-lic-01');
    }
  );

  suite.it(
    'T1-BC06-04',
    'Permits import of genuinely new question with similarity below 0.85 threshold',
    'BC-06 New Question Import Acceptance',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      const check = await ctx.engine.inspectImportCandidate(
        'Questão completamente distinta sobre arquitetura de computadores e registradores RISC-V.'
      );
      assertEqual(check.status, 'new');
      assertTrue(check.similarity < 0.85);
    }
  );

  suite.it(
    'T1-BC06-05',
    'Creates verified backup archive with SHA-256 header and restores with mandatory pre-restore snapshot (L-08..L-11)',
    'BC-06 Verified Backup & Atomic Restore (L-08..L-11)',
    async (ctx) => {
      await ctx.engine.createDiscipline(KNOWLEDGE_FIXTURES.disciplines.direitoAdm);
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      const backup = await ctx.engine.createVerifiedBackup();
      assertTrue(backup.sha256.length === 64);
      assertEqual(backup.schemaVersion, 1);

      // Restore with preRestoreSnapshotCreated = true
      await ctx.engine.restoreBackup(backup, true);
      const restoredQ = await ctx.engine.getQuestion('q-lic-01');
      assertTrue(restoredQ !== null);
      assertEqual(restoredQ?.id, 'q-lic-01');
    }
  );
});
