/**
 * Tier 2: Boundary & Corner Cases - Question Import Deduplication
 * Covers exact duplicates, 3-gram Jaccard threshold boundaries, and empty input handling (L-06, L-07).
 */

import { assertEqual, assertRejectsInvariant, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { QUESTION_FIXTURES } from '../../fixtures/question-fixtures.ts';

defineSuite('Tier 2: Import & Deduplication Boundaries', 2, (suite) => {
  suite.it(
    'T2-DEDUP-01',
    'Rejects empty candidate statement in duplicate inspector (L-06)',
    'BC-06 Empty Candidate Invariant (L-06)',
    async (ctx) => {
      await assertRejectsInvariant(
        ctx.engine.inspectImportCandidate('   '),
        'L-06'
      );
    }
  );

  suite.it(
    'T2-DEDUP-02',
    'Exact match handles surrounding whitespace and case differences with similarity 1.0',
    'BC-06 Normalized Exact Match',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      const check = await ctx.engine.inspectImportCandidate(
        `   ${QUESTION_FIXTURES.singleChoiceLicitacao1.statement.toUpperCase()}   `
      );
      assertEqual(check.status, 'exact_duplicate');
      assertEqual(check.similarity, 1.0);
    }
  );

  suite.it(
    'T2-DEDUP-03',
    'Classifies statement as near_duplicate when 3-gram Jaccard similarity is >= 0.85',
    'BC-06 Near Duplicate Threshold (>=0.85)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      // Minor alteration keeping Jaccard high
      const closeVariation =
        'Nos termos da Lei no 14.133/2021, a modalidade de licitação diálogo competitivo é cabível para:';

      const check = await ctx.engine.inspectImportCandidate(closeVariation);
      assertEqual(check.status, 'near_duplicate');
      assertTrue(check.similarity >= 0.85, `Expected >= 0.85, got ${check.similarity}`);
    }
  );

  suite.it(
    'T2-DEDUP-04',
    'Classifies statement as new when similarity is just below the 0.85 boundary',
    'BC-06 Sub-threshold Duplicate Boundary (<0.85)',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      // Substantially rephrased statement
      const distantVariation =
        'De acordo com as normas de compras públicas da Lei 14.133, quando cabe utilizar o diálogo competitivo?';

      const check = await ctx.engine.inspectImportCandidate(distantVariation);
      assertEqual(check.status, 'new');
      assertTrue(check.similarity < 0.85);
    }
  );

  suite.it(
    'T2-DEDUP-05',
    'Handles very short statements gracefully without crashing 3-gram tokenizer',
    'BC-06 Short Statement Tokenization Boundary',
    async (ctx) => {
      await ctx.engine.createQuestion(QUESTION_FIXTURES.singleChoiceLicitacao1);

      // 2 character string (cannot form a 3-gram)
      const shortCheck = await ctx.engine.inspectImportCandidate('OK');
      assertEqual(shortCheck.status, 'new');
      assertEqual(shortCheck.similarity, 0.0);
    }
  );
});
