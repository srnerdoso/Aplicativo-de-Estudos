import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../domain/shared/DomainException';
import { HybridLogicalClock } from '../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../domain/shared/KnowledgeNodeRef';
import {
  SemanticChunkingPolicy,
} from '../domain/rag/StudyMaterialModels';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../infrastructure/repositories/rag/InMemoryRagRepositories';
import { RagApplicationService } from '../application/rag/RagUseCases';
import {
  AntiSpoilerPolicy,
  ToolExecutionGuard,
} from '../domain/ai/AiDomainModels';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';

describe('CHALLENGER M4 ITERATION 2: Empirical Stress Harness for BC-04 & BC-05', () => {
  const clock = new HybridLogicalClock('adv-deep-node-1');

  describe('BC-04 Windows CRLF Chunking Deep Stress', () => {
    it('CRLF-01: Multiple CRLF headings and paragraphs split without paragraph collapse or heading swallowing', () => {
      const crlfText =
        '# Seção 1\r\n\r\nParágrafo 1.1 da seção 1.\r\n\r\nParágrafo 1.2 da seção 1.\r\n\r\n# Seção 2\r\n\r\nParágrafo 2.1 da seção 2.\r\n\r\n## Subseção 2.1\r\n\r\nParágrafo 2.1.1 da subseção.';

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-crlf-deep',
        materialVersion: 1,
        rawText: crlfText,
        maxCharsPerChunk: 100, // force flushing between paragraphs
      });

      // Verify headings are properly attributed and not swallowed
      const section1Chunks = chunks.filter((c) => c.headingPath === 'Seção 1');
      const section2Chunks = chunks.filter((c) => c.headingPath === 'Seção 2');
      const subsectionChunks = chunks.filter((c) => c.headingPath === 'Subseção 2.1');

      expect(section1Chunks.length).toBeGreaterThanOrEqual(1);
      expect(section2Chunks.length).toBeGreaterThanOrEqual(1);
      expect(subsectionChunks.length).toBeGreaterThanOrEqual(1);

      // Verify no CRLF artifacts in content
      for (const chunk of chunks) {
        expect(chunk.contentText).not.toContain('\r');
        expect(chunk.headingPath).not.toContain('\r');
      }
    });

    it('CRLF-02: Mixed CRLF and LF in the same document with page markers', () => {
      const mixedText =
        '--- [Page 1] ---\r\n\r\nTexto página 1 CRLF.\n\n--- [Page 2] ---\n\nTexto página 2 LF.\r\n\r\nTexto extra página 2.';

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-mixed',
        materialVersion: 1,
        rawText: mixedText,
      });

      expect(chunks).toHaveLength(2);
      expect(chunks[0].pageNumber).toBe(1);
      expect(chunks[0].contentText).toContain('Texto página 1 CRLF.');
      expect(chunks[1].pageNumber).toBe(2);
      expect(chunks[1].contentText).toContain('Texto página 2 LF.');
      expect(chunks[1].contentText).toContain('Texto extra página 2.');
    });

    it('CRLF-03: Triple and quadruple CRLF newlines do not produce empty blocks or crash', () => {
      const multiBreakText = 'Bloco A\r\n\r\n\r\n\r\nBloco B\r\n\r\n\r\n\r\n\r\nBloco C';

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-multibreak',
        materialVersion: 1,
        rawText: multiBreakText,
        maxCharsPerChunk: 10,
      });

      expect(chunks).toHaveLength(3);
      expect(chunks[0].contentText).toBe('Bloco A');
      expect(chunks[1].contentText).toBe('Bloco B');
      expect(chunks[2].contentText).toBe('Bloco C');
    });
  });

  describe('BC-04 replaceFileVersion Lifecycle & Invariant Stress (M-06 / RN-10)', () => {
    it('REP-01: replaceFileVersion fails on trashed material, succeeds on restored material', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      await ragApp.registerAndIndexMaterial({
        id: 'mat-lifecycle-stress',
        title: 'Original Title',
        format: 'md',
        filePath: 'docs/mat.md',
        contentSha256: 'sha-orig',
        fileSizeBytes: 100,
        associations: [],
        extractedText: '# Content\r\n\r\nOriginal text content.',
      });

      expect(await indexRepo.listChunksForMaterial('mat-lifecycle-stress')).toHaveLength(1);

      // Trash material
      await ragApp.trashMaterial('mat-lifecycle-stress', 'batch-1');
      expect(await indexRepo.listChunksForMaterial('mat-lifecycle-stress')).toHaveLength(0);

      // Attempt replace on trashed material: must throw M-06
      await expect(
        ragApp.replaceFileVersion({
          materialId: 'mat-lifecycle-stress',
          newFilePath: 'docs/mat_v2.md',
          newContentSha256: 'sha-v2',
          newFileSizeBytes: 200,
          newExtractedText: '# Content V2\r\n\r\nNew content.',
        }),
      ).rejects.toThrow(/M-06/);

      // Verify indexRepo is STILL empty
      expect(await indexRepo.listChunksForMaterial('mat-lifecycle-stress')).toHaveLength(0);

      // Restore material from trash
      await uow.execute(async (txId) => {
        const mat = await matRepo.findById('mat-lifecycle-stress', txId);
        mat!.restore();
        await matRepo.save(mat!, txId);
      });

      // Now replaceFileVersion must SUCCEED
      const updated = await ragApp.replaceFileVersion({
        materialId: 'mat-lifecycle-stress',
        newFilePath: 'docs/mat_v2.md',
        newContentSha256: 'sha-v2',
        newFileSizeBytes: 200,
        newExtractedText: '# Content V2\r\n\r\nNew restored content.',
      });

      expect(updated.versionNumber).toBe(2);
      expect(await indexRepo.listChunksForMaterial('mat-lifecycle-stress')).toHaveLength(1);
    });

    it('REP-02: replaceFileVersion validation edge cases (empty SHA, negative size, non-existent ID)', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      await ragApp.registerAndIndexMaterial({
        id: 'mat-val',
        title: 'Validation Mat',
        format: 'pdf',
        filePath: 'docs/val.pdf',
        contentSha256: 'sha-val',
        fileSizeBytes: 500,
        associations: [],
        extractedText: 'Content',
      });

      // Non-existent ID -> M-01
      await expect(
        ragApp.replaceFileVersion({
          materialId: 'mat-ghost',
          newFilePath: 'docs/ghost.pdf',
          newContentSha256: 'sha-ghost',
          newFileSizeBytes: 100,
          newExtractedText: 'Ghost',
        }),
      ).rejects.toThrow(/M-01/);

      // Empty SHA -> throws Y-02 or M-02
      await expect(
        ragApp.replaceFileVersion({
          materialId: 'mat-val',
          newFilePath: 'docs/val_v2.pdf',
          newContentSha256: '   ',
          newFileSizeBytes: 100,
          newExtractedText: 'New',
        }),
      ).rejects.toThrow(/M-02|Y-02/);

      // Negative/zero size -> M-03
      await expect(
        ragApp.replaceFileVersion({
          materialId: 'mat-val',
          newFilePath: 'docs/val_v2.pdf',
          newContentSha256: 'sha-v2',
          newFileSizeBytes: -50,
          newExtractedText: 'New',
        }),
      ).rejects.toThrow(/M-03/);
    });
  });

  describe('BC-05 AntiSpoilerPolicy & ToolExecutionGuard Boundary Stress', () => {
    it('SPOILER-01: Attempt with empty questions array or null requestedQuestionId never activates spoiler shield', () => {
      const res1 = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: [],
        requestedQuestionId: 'q-1',
        statement: 'Statement 1',
        officialAnswerExplanation: 'Answer 1',
      });
      expect(res1.spoilerProtectionActive).toBe(false);
      expect(res1.includedExplanation).toBe('Answer 1');

      const res2 = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-1', 'q-2'],
        requestedQuestionId: null,
        statement: 'Statement 2',
        officialAnswerExplanation: 'Answer 2',
      });
      expect(res2.spoilerProtectionActive).toBe(false);
      expect(res2.includedExplanation).toBe('Answer 2');
    });

    it('GUARD-01: ToolExecutionGuard rejects empty list, empty string, and whitespace elements', () => {
      // Empty array is valid (no tools required)
      expect(() => ToolExecutionGuard.assertAllowedTools([])).not.toThrow();

      // Empty string tool is invalid
      expect(() => ToolExecutionGuard.assertAllowedTools([''])).toThrow(/AI-06/);

      // Whitespace tool is invalid
      expect(() => ToolExecutionGuard.assertAllowedTools(['   '])).toThrow(/AI-06/);

      // One valid and one invalid
      expect(() => ToolExecutionGuard.assertAllowedTools(['read_pdf', 'delete_all'])).toThrow(/AI-06/);
    });

    it('GUARD-02: ALLOWED_TOOLS list contains exactly the 5 specified tools', () => {
      const expected = [
        'read_pdf',
        'search_documents',
        'get_question',
        'search_questions',
        'get_performance',
      ];
      expect([...ToolExecutionGuard.ALLOWED_TOOLS]).toEqual(expected);
      expect(ToolExecutionGuard.ALLOWED_TOOLS).toHaveLength(5);
    });
  });
});
