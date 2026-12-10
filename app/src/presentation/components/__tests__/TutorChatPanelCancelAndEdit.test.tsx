import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  canEditUserMessage,
  canSubmitEditedMessage,
  resolveMessageEditKeyAction,
  TutorChatPanel,
} from '../TutorChatPanel';
import { ConversationHistoryBar } from '../ConversationHistoryBar';

describe('TutorChatPanel & ConversationHistoryBar cancel/edit UI (Issue #70)', () => {
  it('renders "Cancelar envio" when isProcessing and onCancelMessage are provided', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={true}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onCancelMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('Cancelar envio');
    expect(html).toContain('var(--status-danger)');
  });

  it('renders "Editar" button on user messages when idle and onEditMessage is provided', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[
          { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
          { id: 'a1', role: 'assistant', content: 'Resposta 1', timestamp: '2026-12-10T10:00:05.000Z' },
        ]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onEditMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('Editar mensagem');
  });

  it('renders "Cancelar geração" in ConversationHistoryBar when isAiProcessing is true', () => {
    const html = renderToStaticMarkup(
      <ConversationHistoryBar
        conversations={[]}
        activeConversationId={null}
        isLoadingConversations={false}
        isAiProcessing={true}
        onSelectConversation={vi.fn()}
        onStartNewConversation={vi.fn()}
        onRenameConversation={vi.fn()}
        onCancelProcessing={vi.fn()}
      />,
    );

    expect(html).toContain('Cancelar geração');
  });

  it('validates canEditUserMessage, canSubmitEditedMessage, and resolveMessageEditKeyAction', () => {
    expect(canEditUserMessage({ id: 'u1', role: 'user' }, false)).toBe(true);
    expect(canEditUserMessage({ id: 'optimistic-1', role: 'user' }, false)).toBe(false);
    expect(canEditUserMessage({ id: 'u1', role: 'user' }, true)).toBe(false);
    expect(canEditUserMessage({ id: 'a1', role: 'assistant' }, false)).toBe(false);

    expect(canSubmitEditedMessage('  Nova pergunta  ', 'Antiga')).toBe(true);
    expect(canSubmitEditedMessage('   ', 'Antiga')).toBe(false);
    expect(canSubmitEditedMessage('Antiga', 'Antiga')).toBe(false);

    expect(resolveMessageEditKeyAction({ key: 'Escape' })).toBe('cancel');
    expect(resolveMessageEditKeyAction({ key: 'Enter', shiftKey: false })).toBe('save');
    expect(resolveMessageEditKeyAction({ key: 'Enter', shiftKey: true })).toBe('noop');
  });

  it('renders inline editor region when initialEditingMessageId is set', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[
          { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
        ]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        initialEditingMessageId="u1"
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onEditMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Editar mensagem enviada"');
    expect(html).toContain('Salvar e reenviar');
  });
});
