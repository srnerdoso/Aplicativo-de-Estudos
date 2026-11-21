import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RagIndexingToast } from '../RagIndexingToast';

describe('RagIndexingToast (#22)', () => {
  it('returns empty markup when progress is null', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagIndexingToast, {
        progress: null,
        onDismiss: () => {},
      }),
    );

    expect(html).toBe('');
  });

  it('renders accessible floating toast with progressbar while active and hides close button', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagIndexingToast, {
        progress: {
          active: true,
          stage: 'extracting',
          percent: 25,
          materialTitle: 'Apostila de Direito Administrativo',
          message: 'Extraindo texto do arquivo...',
        },
        onDismiss: () => {},
        onOpenMaterials: () => {},
      }),
    );

    expect(html).toContain('fixed bottom-4 right-4 z-50');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="25"');
    expect(html).toContain('Apostila de Direito Administrativo');
    expect(html).toContain('Extraindo texto');
    expect(html).toContain('25%');
    expect(html).toContain('Ver Materiais');
    expect(html).not.toContain('Fechar notificação de indexação');
  });

  it('renders dismiss button when stage is done', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagIndexingToast, {
        progress: {
          active: false,
          stage: 'done',
          percent: 100,
          materialTitle: 'Resumo de Redes',
          message: 'Material "Resumo de Redes" indexado com sucesso.',
        },
        onDismiss: () => {},
      }),
    );

    expect(html).toContain('Indexação concluída');
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain('100%');
    expect(html).toContain('Fechar');
    expect(html).toContain('aria-label="Fechar notificação de indexação"');
  });

  it('renders error stage and dismiss button when indexing fails', () => {
    const html = renderToStaticMarkup(
      React.createElement(RagIndexingToast, {
        progress: {
          active: false,
          stage: 'error',
          percent: 0,
          materialTitle: 'PDF Corrompido',
          message: 'Não foi possível extrair o conteúdo do arquivo.',
        },
        onDismiss: () => {},
      }),
    );

    expect(html).toContain('Erro na indexação');
    expect(html).toContain('PDF Corrompido');
    expect(html).toContain('Não foi possível extrair o conteúdo do arquivo.');
    expect(html).toContain('Fechar');
  });
});
