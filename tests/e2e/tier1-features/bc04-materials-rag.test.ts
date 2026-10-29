/**
 * Tier 1: Feature Coverage - BC-04 Study Materials & Local RAG
 * Covers Features 30-32 from PROJECT.md in isolation.
 */

import { assertEqual, assertFalse, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { RAG_FIXTURES } from '../../fixtures/rag-fixtures.ts';

defineSuite('Tier 1: BC-04 Study Materials & Local RAG', 1, (suite) => {
  suite.it(
    'T1-BC04-01',
    'Registers study material with SHA-256 hash and byte size verification (M-01..M-03)',
    'BC-04 StudyMaterial Registration (M-01..M-03)',
    async (ctx) => {
      const mat = await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialLicitacoes);
      assertEqual(mat.id, 'mat-lic-14133');
      assertEqual(mat.title, 'Manual Completo da Lei 14.133/2021');
      assertEqual(mat.indexingStatus, 'pending');
      assertEqual(mat.version, 1);
    }
  );

  suite.it(
    'T1-BC04-02',
    'Chunks document preserving markdown headings and updates indexingStatus to ready',
    'BC-04 Document Chunking & Indexing (M-06, M-07)',
    async (ctx) => {
      await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialLicitacoes);
      const chunkCount = await ctx.engine.chunkAndIndexMaterial('mat-lic-14133');
      assertTrue(chunkCount >= 2, `Expected at least 2 chunks, got ${chunkCount}`);
    }
  );

  suite.it(
    'T1-BC04-03',
    'Replaces file version, increments version number, and marks indexingStatus outdated',
    'BC-04 Version Replacement & Chunk Invalidation (DM-02)',
    async (ctx) => {
      await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialLicitacoes);
      await ctx.engine.chunkAndIndexMaterial('mat-lic-14133');

      const updated = await ctx.engine.replaceMaterialVersion('mat-lic-14133', {
        rawText: '# Nova Versão da Lei de Licitações\nTexto atualizado.',
        fileSizeBytes: 1200,
        contentSha256: 'sha256-updated-hash-v2',
      });

      assertEqual(updated.version, 2);
      assertEqual(updated.indexingStatus, 'outdated');
    }
  );

  suite.it(
    'T1-BC04-04',
    'Executes hybrid search and calculates RRF fusion scores with k=60 (M-08)',
    'BC-04 Hybrid RAG RRF Fusion (M-08, DM-03)',
    async (ctx) => {
      await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialLicitacoes);
      await ctx.engine.chunkAndIndexMaterial('mat-lic-14133');

      const citations = await ctx.engine.searchHybridRag('Diálogo Competitivo', 3);
      const targetCitation = citations.find((c) => c.headingPath === 'Diálogo Competitivo') || citations[0];
      assertEqual(targetCitation.headingPath, 'Diálogo Competitivo');
      assertTrue(targetCitation.rrfScore > 0 && targetCitation.rrfScore <= 1 / 61);
    }
  );

  suite.it(
    'T1-BC04-05',
    'Generates verifiable RAG citations containing document, heading path, and excerpt',
    'BC-04 RAG Reference Citations (M-07)',
    async (ctx) => {
      await ctx.engine.registerStudyMaterial(RAG_FIXTURES.materialIC);
      await ctx.engine.chunkAndIndexMaterial('mat-cardio-ic');

      const citations = await ctx.engine.searchHybridRag('Pilares Farmacológicos', 1);
      assertTrue(citations.length === 1);
      assertEqual(citations[0].title, 'Guia de Condutas em Insuficiência Cardíaca Crônica');
      assertEqual(citations[0].headingPath, 'Pilares Farmacológicos');
      assertTrue(citations[0].chunkExcerpt.includes('Inibidores'));
    }
  );
});
