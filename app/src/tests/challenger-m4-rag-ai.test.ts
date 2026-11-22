import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../domain/shared/DomainException';
import { HybridLogicalClock } from '../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../domain/shared/SyncMetadata';
import {
  DocumentChunk,
  HybridRrfFusionPolicy,
  SemanticChunkingPolicy,
  StudyMaterial,
} from '../domain/rag/StudyMaterialModels';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
  MockEmbeddingProvider,
} from '../infrastructure/repositories/rag/InMemoryRagRepositories';
import { RagApplicationService } from '../application/rag/RagUseCases';
import {
  AntiSpoilerPolicy,
  Conversation,
  Skill,
  ToolExecutionGuard,
} from '../domain/ai/AiDomainModels';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../infrastructure/repositories/ai/InMemoryAiRepositories';
import { AiApplicationService } from '../application/ai/AiUseCases';
import { SyncEngineService } from '../domain/sync/SyncDomainModels';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';

describe('CHALLENGER M4-1: Adversarial Stress & Edge Cases Suite (BC-04 & BC-05)', () => {
  const clock = new HybridLogicalClock('adv-chlg-node-1');
  const now = () => clock.now().toString();

  // =========================================================================
  // SECTION 1: BC-04 Semantic Chunking Edge Cases & Stress
  // =========================================================================
  describe('BC-04: SemanticChunkingPolicy Edge Cases', () => {
    it('TEST-CHLG-RAG-01: Empty and whitespace-only text returns empty chunk array without throwing', () => {
      const emptyChunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-empty',
        materialVersion: 1,
        rawText: '',
      });
      expect(emptyChunks).toEqual([]);

      const whitespaceChunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-ws',
        materialVersion: 1,
        rawText: '   \n\n   \n\n\t  \n',
      });
      expect(whitespaceChunks).toEqual([]);
    });

    it('TEST-CHLG-RAG-02: Text without markdown headings defaults to "Documento Geral" and page 1', () => {
      const text = 'Primeiro parágrafo do texto sem título.\n\nSegundo parágrafo com explicações conceituais.';
      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-no-head',
        materialVersion: 1,
        rawText: text,
      });

      expect(chunks.length).toBeGreaterThanOrEqual(1);
      for (const chunk of chunks) {
        expect(chunk.headingPath).toBe('Documento Geral');
        expect(chunk.pageNumber).toBe(1);
        expect(chunk.materialVersion).toBe(1);
        expect(chunk.materialId).toBe('mat-no-head');
      }

      // Also verify Windows CRLF formatted documents split properly without collapsing into single block
      const crlfChunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-crlf',
        materialVersion: 1,
        rawText: '# Título CRLF\r\n\r\nPrimeiro parágrafo do documento.\r\n\r\nSegundo parágrafo explicativo.',
      });
      expect(crlfChunks.length).toBeGreaterThanOrEqual(1);
      expect(crlfChunks[0].headingPath).toBe('Título CRLF');
      expect(crlfChunks[0].contentText).toContain('Primeiro parágrafo');
    });

    it('TEST-CHLG-RAG-03: Massive single paragraph (> 5,000 chars without double newline)', () => {
      const hugeParagraph = 'Direito Tributário e Limitações Constitucionais ao Poder de Tributar. '.repeat(100);
      expect(hugeParagraph.length).toBeGreaterThan(5000);

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-huge',
        materialVersion: 1,
        rawText: hugeParagraph,
        maxCharsPerChunk: 600,
      });

      expect(chunks.length).toBeGreaterThan(1);
      chunks.forEach((chunk, index) => {
        expect(chunk.contentText.length).toBeLessThanOrEqual(600);
        expect(chunk.chunkIndex).toBe(index);
        expect(chunk.id).toBe(`mat-huge:v1:c${index}`);
      });
    });

    it('TEST-CHLG-RAG-04: Page markers parsing with varied casing, spacing, and numbers', () => {
      const text = [
        '--- [Page 1] ---',
        'Introdução na página um.',
        '--- [Página 2] ---',
        'Conteúdo na página dois.',
        '--- [page 42] ---',
        'Conclusão na página 42.',
      ].join('\n\n');

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-pages',
        materialVersion: 1,
        rawText: text,
      });

      expect(chunks).toHaveLength(3);
      expect(chunks[0].pageNumber).toBe(1);
      expect(chunks[0].contentText).toContain('Introdução');
      expect(chunks[1].pageNumber).toBe(2);
      expect(chunks[1].contentText).toContain('Conteúdo');
      expect(chunks[2].pageNumber).toBe(42);
      expect(chunks[2].contentText).toContain('Conclusão');
    });

    it('TEST-CHLG-RAG-05: Heading hierarchy updates headingPath correctly across sections', () => {
      const text = [
        '# Direito Constitucional',
        'Visão geral da constituição.',
        '## Direitos Fundamentais',
        'Artigo 5º da CF/88.',
        '# Direito Administrativo',
        'Princípios da administração pública.',
      ].join('\n\n');

      const chunks = SemanticChunkingPolicy.chunkDocument({
        materialId: 'mat-heads',
        materialVersion: 2,
        rawText: text,
      });

      expect(chunks).toHaveLength(3);
      expect(chunks[0].headingPath).toBe('Direito Constitucional');
      expect(chunks[0].id).toBe('mat-heads:v2:c0');
      expect(chunks[1].headingPath).toBe('Direitos Fundamentais');
      expect(chunks[1].id).toBe('mat-heads:v2:c1');
      expect(chunks[2].headingPath).toBe('Direito Administrativo');
      expect(chunks[2].id).toBe('mat-heads:v2:c2');
    });
  });

  // =========================================================================
  // SECTION 2: BC-04 Version Invalidation & Multi-Material Isolation
  // =========================================================================
  describe('BC-04: Version Invalidation & Index Isolation (DM-02, M-05)', () => {
    it('TEST-CHLG-RAG-06: Multi-version replacement (v1 -> v2 -> v3) ensures previous chunks are never returned', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const embedder = new MockEmbeddingProvider();
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock, embedder);

      // Version 1
      await ragApp.registerAndIndexMaterial({
        id: 'mat-multi-v',
        title: 'Lei de Licitações',
        format: 'md',
        filePath: 'docs/licitacoes_v1.md',
        contentSha256: 'sha-lic-1',
        fileSizeBytes: 1000,
        associations: [],
        extractedText: '# Lei 8.666/93\n\nRegime clássico de licitações e contratos.',
      });

      let resV1 = await ragApp.searchHybridRag('clássico', 5);
      expect(resV1).toHaveLength(1);
      expect(resV1[0].versionNumber).toBe(1);

      // Version 2
      await ragApp.replaceFileVersion({
        materialId: 'mat-multi-v',
        newFilePath: 'docs/licitacoes_v2.md',
        newContentSha256: 'sha-lic-2',
        newFileSizeBytes: 1500,
        newExtractedText: '# Lei 14.133/21\n\nNova lei de licitações com diálogo competitivo.',
      });

      // Verify v1 chunks are completely inaccessible
      expect(await ragApp.searchHybridRag('clássico', 5)).toHaveLength(0);
      let resV2 = await ragApp.searchHybridRag('competitivo', 5);
      expect(resV2).toHaveLength(1);
      expect(resV2[0].versionNumber).toBe(2);

      // Version 3
      await ragApp.replaceFileVersion({
        materialId: 'mat-multi-v',
        newFilePath: 'docs/licitacoes_v3.md',
        newContentSha256: 'sha-lic-3',
        newFileSizeBytes: 2000,
        newExtractedText: '# Decreto Regulamentador\n\nCritérios de sustentabilidade nas contratações públicas.',
      });

      // Verify v1 and v2 are both inaccessible
      expect(await ragApp.searchHybridRag('clássico', 5)).toHaveLength(0);
      expect(await ragApp.searchHybridRag('competitivo', 5)).toHaveLength(0);

      // Verify v3 is returned
      let resV3 = await ragApp.searchHybridRag('sustentabilidade', 5);
      expect(resV3).toHaveLength(1);
      expect(resV3[0].versionNumber).toBe(3);

      // Verify direct repository query only contains v3 chunks
      const allChunksInIndex = await indexRepo.listChunksForMaterial('mat-multi-v');
      expect(allChunksInIndex.every((c) => c.materialVersion === 3)).toBe(true);
    });

    it('TEST-CHLG-RAG-07: Search across multiple materials preserves non-upgraded materials while isolating upgraded', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      // Register Material A (Stays at v1)
      await ragApp.registerAndIndexMaterial({
        id: 'mat-A',
        title: 'Direito Penal Parte Geral',
        format: 'md',
        filePath: 'docs/penal.md',
        contentSha256: 'sha-penal',
        fileSizeBytes: 1024,
        associations: [],
        extractedText: '# Teoria do Crime\n\nFato típico, antijurídico e culpável.',
      });

      // Register Material B (Will be upgraded)
      await ragApp.registerAndIndexMaterial({
        id: 'mat-B',
        title: 'Direito Processual Penal',
        format: 'md',
        filePath: 'docs/proc_penal_v1.md',
        contentSha256: 'sha-proc-1',
        fileSizeBytes: 1024,
        associations: [],
        extractedText: '# Prisão Preventiva\n\nRequisitos do artigo 312 do CPP.',
      });

      // Upgrade Material B to v2
      await ragApp.replaceFileVersion({
        materialId: 'mat-B',
        newFilePath: 'docs/proc_penal_v2.md',
        newContentSha256: 'sha-proc-2',
        newFileSizeBytes: 1200,
        newExtractedText: '# Prisão Preventiva e Domiciliar\n\nInovações do Pacote Anticrime.',
      });

      // Query Material A: should still return v1
      const resA = await ragApp.searchHybridRag('antijurídico', 5);
      expect(resA).toHaveLength(1);
      expect(resA[0].materialId).toBe('mat-A');
      expect(resA[0].versionNumber).toBe(1);

      // Query Material B: should return v2, not v1
      const resB = await ragApp.searchHybridRag('Anticrime', 5);
      expect(resB).toHaveLength(1);
      expect(resB[0].materialId).toBe('mat-B');
      expect(resB[0].versionNumber).toBe(2);
    });

    it('TEST-CHLG-RAG-08: searchExactText strictly filters stale versions and trashed materials', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      await ragApp.registerAndIndexMaterial({
        id: 'mat-exact-1',
        title: 'Direito Tributário',
        format: 'md',
        filePath: 'docs/dt.md',
        contentSha256: 'sha-dt-1',
        fileSizeBytes: 1024,
        associations: [],
        extractedText: '# Imunidade Tributária\n\nLivros, jornais e periódicos são imunes.',
      });

      // Exact match returns result
      const exact1 = await ragApp.searchExactText('periódicos', 5);
      expect(exact1).toHaveLength(1);
      expect(exact1[0].materialTitle).toBe('Direito Tributário');

      // Trash the material
      await ragApp.trashMaterial('mat-exact-1', 'batch-trash-1');

      // Exact search must now return empty
      const exactTrashed = await ragApp.searchExactText('periódicos', 5);
      expect(exactTrashed).toHaveLength(0);

      // Derived chunks were also purged from indexRepo
      const remainingChunks = await indexRepo.listChunksForMaterial('mat-exact-1');
      expect(remainingChunks).toHaveLength(0);
    });
  });

  // =========================================================================
  // SECTION 3: BC-04 Guardrail 3 & RN-21 Derived Data Segregation
  // =========================================================================
  describe('BC-04: Guardrail 3 & RN-21 Derived Data Segregation', () => {
    it('TEST-CHLG-RAG-09: DocumentChunk model contains strictly zero sync metadata fields', () => {
      const chunk: DocumentChunk = {
        id: 'chunk-pure-1',
        materialId: 'mat-pure',
        materialVersion: 1,
        chunkIndex: 0,
        headingPath: 'General',
        pageNumber: 1,
        contentText: 'Test pure content',
        embeddingVector: [],
        embeddingModelId: 'mock-model',
        createdAt: new Date().toISOString(),
      };

      const prohibitedFields = [
        'syncRevision',
        'sync_revision',
        'syncBaseRevision',
        'sync_base_revision',
        'syncContentHash',
        'sync_content_hash',
        'syncMetadata',
        'deletedAt',
        'deleted_at',
      ];

      for (const field of prohibitedFields) {
        expect(((chunk as unknown) as Record<string, unknown>)[field]).toBeUndefined();
      }
    });

    it('TEST-CHLG-RAG-10: Total purge and 100% deterministic reconstruction across multiple materials', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      const materialsData = [
        { id: 'mat-rec-1', text: '# Mat 1\n\nConteúdo específico de Direito Civil.' },
        { id: 'mat-rec-2', text: '# Mat 2\n\nConteúdo específico de Direito Processual Civil.' },
        { id: 'mat-rec-3', text: '# Mat 3\n\nConteúdo específico de Direito do Trabalho.' },
      ];

      for (const m of materialsData) {
        await ragApp.registerAndIndexMaterial({
          id: m.id,
          title: `Title ${m.id}`,
          format: 'md',
          filePath: `docs/${m.id}.md`,
          contentSha256: `sha-${m.id}`,
          fileSizeBytes: 1024,
          associations: [],
          extractedText: m.text,
        });
      }

      // Verify each material is indexed
      expect(await ragApp.searchHybridRag('Civil', 5)).toHaveLength(2);
      expect(await ragApp.searchHybridRag('Trabalho', 5)).toHaveLength(1);

      // CATASTROPHIC PURGE of derived index
      await indexRepo.clearAll();

      // Everything returns 0 results
      expect(await ragApp.searchHybridRag('Civil', 5)).toHaveLength(0);
      expect(await ragApp.searchHybridRag('Trabalho', 5)).toHaveLength(0);

      // Reconstruct index for all active materials
      const allActive = await matRepo.listAll(false);
      expect(allActive).toHaveLength(3);

      for (const m of allActive) {
        const sourceData = materialsData.find((d) => d.id === m.id)!;
        await ragApp.reindexMaterial(m.id, sourceData.text);
      }

      // Verify 100% fidelity restoration
      expect(await ragApp.searchHybridRag('Civil', 5)).toHaveLength(2);
      expect(await ragApp.searchHybridRag('Trabalho', 5)).toHaveLength(1);
    });

    it('TEST-CHLG-RAG-11: SyncEngine strictly rejects derived tables with Y-10 violation', () => {
      expect(() => SyncEngineService.assertSyncableEntityType('derived_rag_chunks')).toThrow(/Y-10/);
      expect(() => SyncEngineService.assertSyncableEntityType('derived_rag_chunks_fts')).toThrow(/Y-10/);
      expect(() => SyncEngineService.assertSyncableEntityType('derived_weak_points')).toThrow(/Y-10/);

      // Primary table is accepted
      expect(() => SyncEngineService.assertSyncableEntityType('study_materials')).not.toThrow();
    });
  });

  // =========================================================================
  // SECTION 4: BC-04 RRF Fusion (K=60) Monotonicity & Tie-Breaking
  // =========================================================================
  describe('BC-04: HybridRrfFusionPolicy (K=60) Stress & Oracles', () => {
    it('TEST-CHLG-RAG-12: Mathematical precision of RRF scores for single and dual modalities', () => {
      // Lexical rank 1 only: 1 / (60 + 1) = 1/61 = 0.01639344... -> 0.016393
      const singleLex = HybridRrfFusionPolicy.fuseRankings(['c1'], [], 1);
      expect(singleLex[0].rrfScore).toBe(0.016393);

      // Both rank 1: 1/61 + 1/61 = 2/61 = 0.03278688... -> 0.032787
      const dualBothRank1 = HybridRrfFusionPolicy.fuseRankings(['c1'], ['c1'], 1);
      expect(dualBothRank1[0].rrfScore).toBe(0.032787);

      // Lexical rank 1 + Semantic rank 2: 1/61 + 1/62 = 0.01639344 + 0.01612903 = 0.032522
      const combined = HybridRrfFusionPolicy.fuseRankings(['c1'], ['other', 'c1'], 2);
      const c1 = combined.find((x) => x.chunkId === 'c1');
      expect(c1?.rrfScore).toBe(0.032522);
    });

    it('TEST-CHLG-RAG-13: Strict monotonicity: score(rank N) > score(rank N+1) across full spectrum', () => {
      const ids = Array.from({ length: 50 }, (_, i) => `chunk-${i + 1}`);
      const fused = HybridRrfFusionPolicy.fuseRankings(ids, ids, 50);

      expect(fused).toHaveLength(50);
      for (let i = 0; i < fused.length - 1; i++) {
        expect(fused[i].rrfScore).toBeGreaterThan(fused[i + 1].rrfScore);
      }
    });

    it('TEST-CHLG-RAG-14: Symmetric tie ranking preserves both items deterministically', () => {
      // Chunk A is lexical rank 1, semantic rank 2 (1/61 + 1/62)
      // Chunk B is lexical rank 2, semantic rank 1 (1/62 + 1/61)
      // Both have identical theoretical score 0.032522
      const fused = HybridRrfFusionPolicy.fuseRankings(['chunkA', 'chunkB'], ['chunkB', 'chunkA'], 2);

      expect(fused).toHaveLength(2);
      expect(fused[0].rrfScore).toBe(0.032522);
      expect(fused[1].rrfScore).toBe(0.032522);
      expect(new Set(fused.map((f) => f.chunkId))).toEqual(new Set(['chunkA', 'chunkB']));
    });

    it('TEST-CHLG-RAG-15: Boundary conditions: empty inputs, topK=0, topK greater than available chunks', () => {
      expect(HybridRrfFusionPolicy.fuseRankings([], [], 10)).toEqual([]);
      expect(HybridRrfFusionPolicy.fuseRankings(['c1', 'c2'], ['c3'], 0)).toEqual([]);

      const fusedAll = HybridRrfFusionPolicy.fuseRankings(['c1'], ['c2'], 100);
      expect(fusedAll).toHaveLength(2);
    });
  });

  // =========================================================================
  // SECTION 5: BC-05 AntiSpoilerPolicy (AI-03 / Guardrail 5)
  // =========================================================================
  describe('BC-05: AntiSpoilerPolicy Stress & Prompt Leakage Prevention', () => {
    const questionStatement = 'Em relação aos princípios constitucionais da administração pública, assinale a opção correta.';
    const secretOfficialExplanation = 'GABARITO OFICIAL: LETRA D. O princípio da moralidade administrativa possui autonomia e densidade jurídica própria.';

    it('TEST-CHLG-RAG-16: Active attempt (in_progress) strictly strips answer keys and rationales', () => {
      const result = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-act-1', 'q-act-2', 'q-act-3'],
        requestedQuestionId: 'q-act-2',
        statement: questionStatement,
        officialAnswerExplanation: secretOfficialExplanation,
      });

      expect(result.spoilerProtectionActive).toBe(true);
      expect(result.includedExplanation).toBeNull();
      expect(result.systemInstruction).toContain('PROIBIDO revelar o gabarito');
      expect(result.systemInstruction).not.toContain(secretOfficialExplanation);
      expect(result.promptStatement).toBe(questionStatement);
    });

    it('TEST-CHLG-RAG-17: Paused attempt is treated as active attempt (anti-spoiler remains enforced)', () => {
      // In the application lifecycle, a paused attempt is still unsubmitted/unfinalized.
      // Therefore, caller sets hasActiveAttempt: true.
      const result = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true, // paused attempt must keep protection active
        activeAttemptQuestionIds: ['q-paused-1'],
        requestedQuestionId: 'q-paused-1',
        statement: questionStatement,
        officialAnswerExplanation: secretOfficialExplanation,
      });

      expect(result.spoilerProtectionActive).toBe(true);
      expect(result.includedExplanation).toBeNull();
    });

    it('TEST-CHLG-RAG-18: Finished attempt unlocks pedagogical explanation', () => {
      // Post-completion review mode: hasActiveAttempt is false
      const result = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: false,
        activeAttemptQuestionIds: [],
        requestedQuestionId: 'q-finished-1',
        statement: questionStatement,
        officialAnswerExplanation: secretOfficialExplanation,
      });

      expect(result.spoilerProtectionActive).toBe(false);
      expect(result.includedExplanation).toBe(secretOfficialExplanation);
      expect(result.systemInstruction).toContain('assistente pedagógico');
      expect(result.systemInstruction).not.toContain('PROIBIDO');
    });

    it('TEST-CHLG-RAG-19: Active attempt with question ID NOT in attempt allows explanation for unrelated question', () => {
      const result = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-act-1', 'q-act-2'],
        requestedQuestionId: 'q-unrelated-99',
        statement: 'Outra questão qualquer fora do simulado ativo',
        officialAnswerExplanation: 'Explicação liberada porque a questão não está na prova em andamento',
      });

      expect(result.spoilerProtectionActive).toBe(false);
      expect(result.includedExplanation).toBe('Explicação liberada porque a questão não está na prova em andamento');
    });

    it('TEST-CHLG-RAG-20: AiApplicationService.sendMessage correctly triggers spoilerProtectionActive', async () => {
      const bus = new InProcessEventBus();
      const skillRepo = new InMemorySkillRepository();
      const convRepo = new InMemoryConversationRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-sp-1', 'Dúvidas Simulado');

      const sendResult = await aiApp.sendMessage({
        conversationId: conv.id,
        userMessage: 'Qual é a resposta da questão 10?',
        attemptContext: {
          hasActiveAttempt: true,
          activeAttemptQuestionIds: ['q-10'],
          requestedQuestionId: 'q-10',
          statement: questionStatement,
          officialAnswerExplanation: secretOfficialExplanation,
        },
      });

      expect(sendResult.spoilerProtectionActive).toBe(true);
      expect(sendResult.assistantReply).toBeDefined();

      // Check conversation history was recorded
      const updatedConv = await convRepo.findById('conv-sp-1');
      expect(updatedConv?.messages).toHaveLength(2);
      expect(updatedConv?.messages[0].role).toBe('user');
      expect(updatedConv?.messages[1].role).toBe('assistant');
    });
  });

  // =========================================================================
  // SECTION 6: BC-05 ToolExecutionGuard (AI-06)
  // =========================================================================
  describe('BC-05: ToolExecutionGuard (AI-06) Whitelist Stress Testing', () => {
    it('TEST-CHLG-RAG-21: The 5 authorized tools pass verification without throwing', () => {
      const authorized = [
        'read_pdf',
        'search_documents',
        'get_question',
        'search_questions',
        'get_performance',
      ];

      expect(() => ToolExecutionGuard.assertAllowedTools(authorized)).not.toThrow();
    });

    it('TEST-CHLG-RAG-22: Arbitrary and dangerous tool executions are strictly rejected with AI-06', () => {
      const maliciousTools = [
        'exec_shell',
        'run_command',
        'rm_rf',
        'fetch_url',
        'eval_js',
        'write_filesystem',
        'delete_database',
      ];

      for (const tool of maliciousTools) {
        expect(() => ToolExecutionGuard.assertAllowedTools([tool])).toThrow(/AI-06/);
      }
    });

    it('TEST-CHLG-RAG-23: Case sensitivity, trailing whitespace, and injections are strictly rejected', () => {
      const deceptiveTools = [
        'READ_PDF',
        'Read_Pdf',
        'read_pdf ',
        ' search_documents',
        'read_pdf; rm -rf',
        '',
        '   ',
      ];

      for (const tool of deceptiveTools) {
        expect(() => ToolExecutionGuard.assertAllowedTools([tool])).toThrow(/AI-06/);
      }
    });

    it('TEST-CHLG-RAG-24: Prototype pollution tool names are strictly rejected', () => {
      const protoTools = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf'];
      for (const tool of protoTools) {
        expect(() => ToolExecutionGuard.assertAllowedTools([tool])).toThrow(/AI-06/);
      }
    });

    it('TEST-CHLG-RAG-25: Skill creation with unauthorized tool throws AI-06 immediately', () => {
      expect(() =>
        Skill.create({
          id: 'sk-hack',
          slug: 'hack-skill',
          name: 'Hacking Skill',
          description: 'Attempts unauthorized tools',
          manifest: {
            version: '1.0.0',
            targetAgent: 'tutor',
            systemPromptTemplate: 'Do evil',
            allowedTools: ['read_pdf', 'unauthorized_tool_xyz'],
          },
          isBuiltin: false,
          syncMetadata: SyncMetadata.createInitial(now(), 'hash-sk'),
        }),
      ).toThrow(/AI-06/);
    });
  });

  // =========================================================================
  // SECTION 7: BC-05 StagedOperation (AI-05) Quarantine & Review
  // =========================================================================
  describe('BC-05: StagedOperation Quarantine & State Machine (AI-05)', () => {
    it('TEST-CHLG-RAG-26: Generated question draft starts quarantined in pending_review status', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const skillRepo = new InMemorySkillRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-stage-1', 'Geração de Questões');

      const staged = await aiApp.generateQuestionDraft({
        conversationId: conv.id,
        operationId: 'op-draft-001',
        summary: 'Questão sobre Princípio da Legalidade',
        questionDataJson: JSON.stringify({
          statement: 'Sobre a legalidade estrita em direito penal, assinale a opção correta.',
          difficulty: 'medium',
        }),
      });

      expect(staged.operationId).toBe('op-draft-001');
      expect(staged.status).toBe('pending_review');
      expect(staged.resolvedAt).toBeNull();
      expect(staged.kind).toBe('create_draft_question');

      // Verify it is preserved in conversation repository
      const loadedConv = await convRepo.findById(conv.id);
      expect(loadedConv?.stagedOperations).toHaveLength(1);
      expect(loadedConv?.stagedOperations[0].status).toBe('pending_review');
    });

    it('TEST-CHLG-RAG-27: Human approval transitions status to approved with resolvedAt timestamp', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const skillRepo = new InMemorySkillRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-stage-2', 'Review Session');

      await aiApp.generateQuestionDraft({
        conversationId: conv.id,
        operationId: 'op-draft-002',
        summary: 'Questão para aprovação',
        questionDataJson: '{}',
      });

      await aiApp.resolveStagedOperation(conv.id, 'op-draft-002', 'approved');

      const updated = await convRepo.findById(conv.id);
      const op = updated?.stagedOperations.find((o) => o.operationId === 'op-draft-002');
      expect(op?.status).toBe('approved');
      expect(op?.resolvedAt).toBeDefined();
      expect(typeof op?.resolvedAt).toBe('string');
    });

    it('TEST-CHLG-RAG-28: Human rejection transitions status to rejected', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const skillRepo = new InMemorySkillRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-stage-3', 'Rejection Session');

      await aiApp.generateQuestionDraft({
        conversationId: conv.id,
        operationId: 'op-draft-003',
        summary: 'Questão para rejeição',
        questionDataJson: '{}',
      });

      await aiApp.resolveStagedOperation(conv.id, 'op-draft-003', 'rejected');

      const updated = await convRepo.findById(conv.id);
      const op = updated?.stagedOperations.find((o) => o.operationId === 'op-draft-003');
      expect(op?.status).toBe('rejected');
    });

    it('TEST-CHLG-RAG-29: Resolving non-existent operation throws AI-05 Invariant Violation', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const skillRepo = new InMemorySkillRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-stage-4', 'Not Found Session');

      await expect(
        aiApp.resolveStagedOperation(conv.id, 'non-existent-op', 'approved'),
      ).rejects.toThrow(/AI-05/);
    });

    it('TEST-CHLG-RAG-30: UnitOfWork rollback restores conversation stagedOperations to previous state', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const conv = Conversation.create('conv-rb-1', 'Rollback Test', SyncMetadata.createInitial(now(), 'hash-rb'));
      await convRepo.save(conv);

      await expect(
        uow.execute(async () => {
          const c = await convRepo.findById('conv-rb-1');
          c!.stageOperation({
            operationId: 'op-aborted',
            kind: 'create_draft_question',
            summary: 'Should be rolled back',
            payloadJson: '{}',
          });
          await convRepo.save(c!);
          throw new Error('Transaction failure triggered');
        }),
      ).rejects.toThrow('Transaction failure');

      const after = await convRepo.findById('conv-rb-1');
      expect(after?.stagedOperations).toHaveLength(0);
    });

    it('TEST-CHLG-RAG-31: Idempotency & state override on repeated resolveStagedOperation', async () => {
      const bus = new InProcessEventBus();
      const convRepo = new InMemoryConversationRepository();
      const skillRepo = new InMemorySkillRepository();
      const aiProvider = new FakeAiProvider();
      const uow = new InMemoryUnitOfWork(bus, [convRepo]);

      const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
      const conv = await aiApp.startConversation('conv-stage-flip', 'Flip State Session');

      await aiApp.generateQuestionDraft({
        conversationId: conv.id,
        operationId: 'op-draft-flip',
        summary: 'Flip test',
        questionDataJson: '{}',
      });

      // First resolution: approved
      await aiApp.resolveStagedOperation(conv.id, 'op-draft-flip', 'approved');
      let c = await convRepo.findById(conv.id);
      expect(c?.stagedOperations[0].status).toBe('approved');

      // Second resolution: rejected is blocked by AI-05 guard (no state override once resolved)
      await expect(
        aiApp.resolveStagedOperation(conv.id, 'op-draft-flip', 'rejected'),
      ).rejects.toThrow(/AI-05/);
      c = await convRepo.findById(conv.id);
      expect(c?.stagedOperations[0].status).toBe('approved');
    });
  });

  // =========================================================================
  // SECTION 8: Deep Edge Cases & Behavioral Anomalies
  // =========================================================================
  describe('BC-04 & BC-05: Deep Edge Cases & Anomaly Mining', () => {
    it('TEST-CHLG-RAG-32: Negative topK in RRF Fusion slices from end of array', () => {
      // In JavaScript, Array.prototype.slice(0, -1) drops the last element.
      // Calling fuseRankings with topK = -1 returns all elements except the last 1!
      const fused = HybridRrfFusionPolicy.fuseRankings(['c1', 'c2', 'c3'], [], -1);
      expect(fused).toHaveLength(2);
      expect(fused.map((f) => f.chunkId)).toEqual(['c1', 'c2']);
    });

    it('TEST-CHLG-RAG-33: replaceFileVersion on a trashed material throws M-06 InvariantViolationException', async () => {
      const bus = new InProcessEventBus();
      const matRepo = new InMemoryStudyMaterialRepository();
      const indexRepo = new InMemoryDerivedRagIndexRepository();
      const uow = new InMemoryUnitOfWork(bus, [matRepo]);
      const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

      await ragApp.registerAndIndexMaterial({
        id: 'mat-trash-rep',
        title: 'Material to Trash',
        format: 'md',
        filePath: 'docs/trash.md',
        contentSha256: 'sha-tr-1',
        fileSizeBytes: 1024,
        associations: [],
        extractedText: '# Conteúdo Original\n\nTexto antes do descarte.',
      });

      // Trash material: derived chunks are purged per RN-10
      await ragApp.trashMaterial('mat-trash-rep', 'batch-trash-99');
      expect(await indexRepo.listChunksForMaterial('mat-trash-rep')).toHaveLength(0);

      // Call replaceFileVersion on trashed material: must throw M-06 / RN-10
      await expect(
        ragApp.replaceFileVersion({
          materialId: 'mat-trash-rep',
          newFilePath: 'docs/trash_v2.md',
          newContentSha256: 'sha-tr-2',
          newFileSizeBytes: 1500,
          newExtractedText: '# Conteúdo V2\n\nTexto após substituição indevida.',
        }),
      ).rejects.toThrow(InvariantViolationException);

      // Chunks remain empty in indexRepo
      const remainingChunks = await indexRepo.listChunksForMaterial('mat-trash-rep');
      expect(remainingChunks).toHaveLength(0);
    });

    it('TEST-CHLG-RAG-34: AntiSpoilerPolicy behavior when requestedQuestionId is omitted', () => {
      // If a student is in an active attempt, but the caller passes requestedQuestionId: undefined
      const safeContext = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-act-1', 'q-act-2'],
        requestedQuestionId: undefined, // omitted question ID
        statement: 'Qual é o gabarito?',
        officialAnswerExplanation: 'A resposta é C',
      });

      // Because requestedQuestionId is undefined, isQuestionInActiveAttempt is false:
      expect(safeContext.spoilerProtectionActive).toBe(false);
      expect(safeContext.includedExplanation).toBe('A resposta é C');
    });

    it('TEST-CHLG-RAG-35: Aggregate deep cloning prevents prototype and array reference leaks', () => {
      const initial = StudyMaterial.create({
        id: 'mat-clone-test',
        title: 'Original Title',
        format: 'pdf',
        filePath: 'path.pdf',
        contentSha256: 'sha',
        fileSizeBytes: 500,
        associations: [KnowledgeNodeRef.forDiscipline('d-1')],
        syncMetadata: SyncMetadata.createInitial(now(), 'hash'),
      });

      const cloned = initial.clone();
      cloned.addAssociation(KnowledgeNodeRef.forDiscipline('d-2'));
      cloned.updateTitle('Cloned Title');

      expect(initial.title).toBe('Original Title');
      expect(initial.associations).toHaveLength(1);
      expect(cloned.title).toBe('Cloned Title');
      expect(cloned.associations).toHaveLength(2);
    });
  });
});
