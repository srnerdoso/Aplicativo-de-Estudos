import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocumentChunk, StudyMaterial } from '../../../domain/rag/StudyMaterialModels';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import {
  filterMaterialChunks,
  RagChunksViewerModal,
} from '../RagChunksViewerModal';

function makeMaterial(id = 'mat-1', title = 'Apostila de Direito Administrativo'): StudyMaterial {
  const now = '2026-11-21T12:00:00.000Z';
  return StudyMaterial.create({
    id,
    title,
    format: 'pdf',
    filePath: `materials/${id}.pdf`,
    contentSha256: `sha256-${id}`,
    fileSizeBytes: 10240,
    syncMetadata: SyncMetadata.createInitial('1:0:dev-1', `sha256-${id}`, now),
    createdAt: now,
    updatedAt: now,
  });
}

function makeChunk(
  index: number,
  overrides: Partial<DocumentChunk> = {},
): DocumentChunk {
  return {
    id: `mat-1:v1:c${index}`,
    materialId: 'mat-1',
    materialVersion: 1,
    chunkIndex: index,
    headingPath: `Seção ${index + 1}`,
    pageNumber: index + 1,
    contentText: `Conteúdo detalhado do chunk ${index + 1}.`,
    embeddingVector: [],
    embeddingModelId: 'all-MiniLM-L6-v2-int8',
    createdAt: '2026-11-21T12:00:00.000Z',
    ...overrides,
  };
}

describe('RagChunksViewerModal (#15)', () => {
  it('returns empty markup when material is null', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material: null,
        chunks: [],
        isLoading: false,
        error: null,
        onClose: () => {},
      }),
    );

    expect(html).toBe('');
  });

  it('renders accessible dialog with material metadata, chunk indices, headings, pages, and full content', () => {
    const material = makeMaterial();
    const chunks = [
      makeChunk(0, {
        headingPath: 'Princípios da Administração',
        pageNumber: 3,
        contentText: 'Legalidade, impessoalidade, moralidade, publicidade e eficiência.',
      }),
      makeChunk(1, {
        headingPath: 'Atos Administrativos',
        pageNumber: 4,
        contentText: 'Presunção de legitimidade, imperatividade e autoexecutoriedade.',
      }),
    ];
    const totalChars = chunks.reduce((acc, c) => acc + c.contentText.length, 0);

    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material,
        chunks,
        isLoading: false,
        error: null,
        onClose: () => {},
      }),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Apostila de Direito Administrativo');
    expect(html).toContain('PDF');
    expect(html).toContain('2');
    expect(html).toContain(String(totalChars));
    expect(html).toContain('#1');
    expect(html).toContain('#2');
    expect(html).toContain('Princípios da Administração');
    expect(html).toContain('Atos Administrativos');
    expect(html).toContain('Página 3');
    expect(html).toContain('Página 4');
    expect(html).toContain('Legalidade, impessoalidade, moralidade, publicidade e eficiência.');
    expect(html).toContain('Presunção de legitimidade, imperatividade e autoexecutoriedade.');
  });

  it('renders loading message when isLoading is true', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material: makeMaterial(),
        chunks: [],
        isLoading: true,
        error: null,
        onClose: () => {},
      }),
    );

    expect(html).toContain('Carregando chunks...');
  });

  it('renders explicit empty state when chunks is empty', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material: makeMaterial(),
        chunks: [],
        isLoading: false,
        error: null,
        onClose: () => {},
      }),
    );

    expect(html).toContain('Nenhum chunk encontrado para este material.');
  });

  it('renders error message when error is provided', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material: makeMaterial(),
        chunks: [],
        isLoading: false,
        error: 'Falha ao consultar chunks no banco local.',
        onClose: () => {},
      }),
    );

    expect(html).toContain('Falha ao consultar chunks no banco local.');
  });

  it('paginates when chunks.length exceeds initialPageSize and displays Carregar mais button', () => {
    const chunks = Array.from({ length: 60 }, (_, i) => makeChunk(i));

    const html = renderToStaticMarkup(
      React.createElement(RagChunksViewerModal, {
        material: makeMaterial(),
        chunks,
        isLoading: false,
        error: null,
        onClose: () => {},
        initialPageSize: 50,
      }),
    );

    expect(html).toContain('#1');
    expect(html).toContain('#50');
    expect(html).not.toContain('#51');
    expect(html).toContain('Carregar mais');
    expect(html).toContain('Mostrar todos');
  });

  it('filterMaterialChunks filters case-insensitively across contentText and headingPath', () => {
    const chunks = [
      makeChunk(0, {
        headingPath: 'Capítulo 1 — Controle de Constitucionalidade',
        contentText: 'ADI e ADC são julgadas pelo STF.',
      }),
      makeChunk(1, {
        headingPath: 'Capítulo 2 — Poder Legislativo',
        contentText: 'O Congresso Nacional é bicameral.',
      }),
    ];

    expect(filterMaterialChunks(chunks, '')).toHaveLength(2);
    expect(filterMaterialChunks(chunks, '   ')).toHaveLength(2);

    const byContent = filterMaterialChunks(chunks, 'bicameral');
    expect(byContent).toHaveLength(1);
    expect(byContent[0].chunkIndex).toBe(1);

    const byHeading = filterMaterialChunks(chunks, 'CONSTITUCIONALIDADE');
    expect(byHeading).toHaveLength(1);
    expect(byHeading[0].chunkIndex).toBe(0);

    const noMatch = filterMaterialChunks(chunks, 'termo-inexistente-xyz');
    expect(noMatch).toHaveLength(0);
  });
});
