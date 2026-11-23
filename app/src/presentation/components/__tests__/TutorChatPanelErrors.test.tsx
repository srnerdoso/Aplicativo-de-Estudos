import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TutorChatPanel } from '../TutorChatPanel';

describe('TutorChatPanel friendly errors (Issue #34)', () => {
  it('renders role="alert" with "Abrir Sync & Ajustes" button when API key is invalid', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Minha pergunta preservada"
        error="Chave de API inválida ou não configurada. Verifique em Sync & Ajustes."
        hasConfiguredAiKey={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onOpenSettings={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Abrir Sync &amp; Ajustes');
    expect(html).toContain('Minha pergunta preservada');
  });

  it('renders role="alert" with "Tentar novamente" button for transient errors when input is preserved', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Explique controle difuso"
        error="O Tutor demorou mais do que o esperado para responder. Tente novamente."
        hasConfiguredAiKey={true}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onOpenSettings={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Tentar novamente');
    expect(html).toContain('Explique controle difuso');
  });
});
