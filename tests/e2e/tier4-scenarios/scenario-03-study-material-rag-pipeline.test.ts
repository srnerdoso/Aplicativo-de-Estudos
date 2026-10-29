/**
 * Tier 4: Real-World Application Scenarios - Journey 3: Study Material & Local RAG Pipeline
 * Comprehensive user journey: Material Ingestion -> Heading Chunking -> Hybrid Indexing -> RRF Querying -> Version Replacement.
 */

import { assertEqual, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { RAG_FIXTURES } from '../../fixtures/rag-fixtures.ts';

defineSuite('Tier 4: Journey 3 - Study Material & Local RAG Pipeline', 4, (suite) => {
  suite.it(
    'T4-JOURNEY-03',
    'Executes complete RAG lifecycle: ingest markdown study material -> chunk by heading hierarchy -> execute hybrid RRF search -> verify citations -> replace version with chunk invalidation',
    'Comprehensive End-to-End User Journey 3',
    async (ctx) => {
      // Step 1: Upload and Register Material
      const mat = await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialLicitacoes);
      assertEqual(mat.indexingStatus, 'pending');
      assertEqual(mat.version, 1);

      // Step 2: Chunk Document (preserving structural markdown headings)
      const chunkCount = await ctx.engine.chunkAndIndexMaterial(mat.id);
      assertTrue(chunkCount >= 2);
      assertEqual(mat.indexingStatus, 'ready');

      // Step 3: Execute Hybrid RAG Search
      const citations = await ctx.engine.searchHybridRag('Diálogo Competitivo', 5);
      const targetCitation = citations.find((c) => c.headingPath === 'Diálogo Competitivo') || citations[0];
      assertEqual(targetCitation.materialId, mat.id);
      assertEqual(targetCitation.headingPath, 'Diálogo Competitivo');
      assertTrue(targetCitation.rrfScore > 0);

      // Step 4: Author updates study material with new legislation edition (Version 2)
      const updatedMat = await ctx.engine.replaceMaterialVersion(mat.id, {
        rawText: '# Nova Lei 14.133 Atualizada\n## Diálogo Competitivo Avançado\nNovas regras regulamentares.',
        fileSizeBytes: 2048,
        contentSha256: 'sha256-v2-licitacoes-new',
      });
      assertEqual(updatedMat.version, 2);
      assertEqual(updatedMat.indexingStatus, 'outdated');

      // Step 5: Prior chunks are invalidated until reindexed
      const citationsPreReindex = await ctx.engine.searchHybridRag('Diálogo Competitivo', 5);
      assertEqual(citationsPreReindex.length, 0, 'Prior chunks must be invalidated after version replacement');

      // Step 6: Reindex Version 2
      const newChunkCount = await ctx.engine.chunkAndIndexMaterial(mat.id);
      assertTrue(newChunkCount >= 1);
      const citationsPostReindex = await ctx.engine.searchHybridRag('Diálogo Competitivo Avançado', 5);
      assertTrue(citationsPostReindex.length >= 1);
      assertEqual(citationsPostReindex[0].headingPath, 'Diálogo Competitivo Avançado');
    }
  );
});
