import { describe, expect, it } from 'vitest';
import { KnowledgeNodeRef } from '../../shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../shared/SyncMetadata';
import {
  HybridRrfFusionPolicy,
  SemanticChunkingPolicy,
  StudyMaterial,
} from '../StudyMaterialModels';

const meta = (rev = '01700000000000-0000-dev1') =>
  SyncMetadata.createInitial(rev, 'hash-mat', '2026-10-29T10:00:00.000Z');

describe('BC-04 StudyMaterial, Chunking & Hybrid RRF Fusion (M-01..M-10)', () => {
  it('enforces M-01..M-05: validates material metadata and marks index outdated on new file version', () => {
    const mat = StudyMaterial.create({
      id: 'mat-1',
      title: 'Resumo de Direito Tributário',
      format: 'pdf',
      filePath: 'materials/tributario.pdf',
      contentSha256: 'sha256-v1',
      fileSizeBytes: 102400,
      associations: [KnowledgeNodeRef.create('discipline', 'd-trib')],
      syncMetadata: meta(),
    });

    expect(mat.versionNumber).toBe(1);
    expect(mat.indexingStatus).toBe('pending');

    mat.markIndexingReady();
    expect(mat.indexingStatus).toBe('ready');

    mat.replaceFileVersion(
      'materials/tributario-v2.pdf',
      'sha256-v2',
      204800,
      meta('01700000001000-0000-dev1'),
    );
    expect(mat.versionNumber).toBe(2);
    expect(mat.indexingStatus).toBe('outdated');
  });

  it('splits structured markdown/text into chunks preserving headingPath and pageNumber (M-06)', () => {
    const rawText = [
      '# Capítulo 1: Princípios Tributários',
      'O princípio da legalidade exige lei estrita para instituir ou majorar tributos.',
      '## 1.1 Anterioridade Anual e Nonagesimal',
      'A anterioridade protege o contribuinte contra a surpresa fiscal no exercício financeiro.',
    ].join('\n\n');

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-1',
      materialVersion: 1,
      rawText,
      maxCharsPerChunk: 120,
      embeddingModelId: 'all-MiniLM-L6-v2-int8',
      createdAt: '2026-10-29T12:00:00.000Z',
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].headingPath).toContain('Capítulo 1');
  });

  it('splits oversized single paragraph without double newlines into chunks <= maxCharsPerChunk preserving words and order', () => {
    const words = Array.from({ length: 260 }, (_, i) => `palavra${i}`);
    const oversizedParagraph = words.join(' ');
    expect(oversizedParagraph.length).toBeGreaterThan(2000);

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-oversized',
      materialVersion: 1,
      rawText: oversizedParagraph,
      maxCharsPerChunk: 600,
      overlapRatio: 0,
      createdAt: '2026-11-21T12:00:00.000Z',
    });

    expect(chunks.length).toBeGreaterThan(3);
    chunks.forEach((chunk, index) => {
      expect(chunk.chunkIndex).toBe(index);
      expect(chunk.contentText.length).toBeLessThanOrEqual(600);
      expect(chunk.contentText.length).toBeGreaterThan(0);
    });
    const reconstructedWords = chunks
      .map((c) => c.contentText)
      .join(' ')
      .split(/\s+/);
    expect(reconstructedWords).toEqual(words);
  });

  it('hard-splits a continuous token longer than maxCharsPerChunk without infinite looping', () => {
    const continuous = 'a'.repeat(1300);

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-continuous',
      materialVersion: 1,
      rawText: continuous,
      maxCharsPerChunk: 600,
      overlapRatio: 0,
      createdAt: '2026-11-21T12:00:00.000Z',
    });

    expect(chunks).toHaveLength(3);
    chunks.forEach((chunk, index) => {
      expect(chunk.chunkIndex).toBe(index);
      expect(chunk.contentText.length).toBeLessThanOrEqual(600);
    });
    expect(chunks.reduce((acc, c) => acc + c.contentText.length, 0)).toBe(1300);
  });

  it('preserves markdown headings and page markers alongside oversized blocks', () => {
    const longBody = Array.from({ length: 120 }, (_, i) => `termo${i}.`).join(' ');
    const rawText = [
      '--- [Page 2] ---',
      '# Seção Longa',
      longBody,
    ].join('\n\n');

    const chunks = SemanticChunkingPolicy.chunkDocument({
      materialId: 'mat-page',
      materialVersion: 1,
      rawText,
      maxCharsPerChunk: 300,
      createdAt: '2026-11-21T12:00:00.000Z',
    });

    expect(chunks.length).toBeGreaterThan(2);
    chunks.forEach((chunk) => {
      expect(chunk.headingPath).toBe('Seção Longa');
      expect(chunk.pageNumber).toBe(2);
      expect(chunk.contentText.length).toBeLessThanOrEqual(300);
    });
  });

  it('combines lexical FTS5 ranks and vector cosine similarity using Reciprocal Rank Fusion (M-08)', () => {
    const fused = HybridRrfFusionPolicy.fuseRankings(
      ['chunk-a', 'chunk-b', 'chunk-c'], // lexical rank
      ['chunk-b', 'chunk-d', 'chunk-a'], // semantic rank
      2,
    );

    // chunk-b is #2 in lexical and #1 in semantic -> highest RRF score!
    expect(fused[0].chunkId).toBe('chunk-b');
    expect(fused).toHaveLength(2);
  });
});
