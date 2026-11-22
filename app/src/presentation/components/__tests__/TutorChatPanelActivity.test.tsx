import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TutorChatPanel } from '../TutorChatPanel';
import { AgentActivityStep } from '../../../application/ai/AiUseCases';

const noopProps = {
  stagedOperations: [],
  input: '',
  onInputChange: vi.fn(),
  onSendMessage: vi.fn(),
  onApproveStagedOperation: vi.fn(),
  onRejectStagedOperation: vi.fn(),
};

describe('TutorChatPanel real-time activity & toolsUsed (Issue #32)', () => {
  it('hides empty state on first message when isProcessing=true and renders aria-live="polite" feed with done and running steps', () => {
    const activitySteps: AgentActivityStep[] = [
      {
        id: 'rag-search',
        kind: 'rag_search',
        label: 'Busca RAG concluída (2 trechos)',
        status: 'done',
        timestamp: '2026-11-22T18:00:00.000Z',
      },
      {
        id: 'tool-0-0-read_pdf',
        kind: 'tool_call',
        label: 'Lendo conteúdo do material (PDF)...',
        toolName: 'read_pdf',
        status: 'running',
        timestamp: '2026-11-22T18:00:01.000Z',
      },
    ];

    const html = renderToStaticMarkup(
      <TutorChatPanel
        {...noopProps}
        messages={[]}
        isProcessing={true}
        activitySteps={activitySteps}
      />,
    );

    expect(html).not.toContain('Inicie uma conversa pedagógica');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('Busca RAG concluída (2 trechos)');
    expect(html).toContain('Lendo conteúdo do material (PDF)...');
  });

  it('preserves Pensando... fallback and aria-label="Pensando..." when isProcessing=true without activitySteps', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        {...noopProps}
        messages={[
          {
            id: 'm1',
            role: 'user',
            content: 'Explique crase',
            timestamp: '2026-11-22T18:00:00.000Z',
          },
        ]}
        isProcessing={true}
      />,
    );

    expect(html).toContain('Pensando...');
    expect(html).toContain('aria-label="Pensando..."');
  });

  it('renders collapsible <details> with toolsUsed summary on assistant messages and omits it when absent or empty', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        {...noopProps}
        messages={[
          {
            id: 'm-a1',
            role: 'assistant',
            content: 'Aqui está a explicação baseada nos seus materiais.',
            timestamp: '2026-11-22T18:00:01.000Z',
            toolsUsed: ['search_documents', 'create_draft_question'],
          },
          {
            id: 'm-a2',
            role: 'assistant',
            content: 'Resposta direta sem ferramentas.',
            timestamp: '2026-11-22T18:00:02.000Z',
          },
        ]}
      />,
    );

    expect(html).toContain('<details');
    expect(html).toContain('2 ferramentas utilizadas');
    expect(html).toContain('search_documents');
    expect(html).toContain('create_draft_question');

    // Only one <details> should be rendered (second message has no toolsUsed)
    const detailsMatches = html.match(/<details/g) ?? [];
    expect(detailsMatches).toHaveLength(1);
  });
});
