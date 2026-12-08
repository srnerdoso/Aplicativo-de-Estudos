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

  it('shows retry and hides Gemini API key prompt when aiProvider="ollama" and Ollama is offline', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Explique controle concentrado"
        error="Não foi possível conectar ao servidor Ollama em http://127.0.0.1:11434."
        aiProvider="ollama"
        hasConfiguredAiKey={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onOpenSettings={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Tentar novamente');
    expect(html).not.toContain('Abrir Sync &amp; Ajustes');
    expect(html).not.toContain('Configure sua chave de API Gemini');
  });

  it('shows "Abrir Sync & Ajustes" without Gemini key suffix when aiProvider="ollama" and error mentions Sync & Ajustes or HTTP 401', () => {
    const htmlModel = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Pergunta"
        error="Selecione um modelo Ollama local em Sync & Ajustes."
        aiProvider="ollama"
        hasConfiguredAiKey={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onOpenSettings={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(htmlModel).toContain('role="alert"');
    expect(htmlModel).toContain('Abrir Sync &amp; Ajustes');
    expect(htmlModel).not.toContain('Configure sua chave de API Gemini');

    const html401 = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Pergunta"
        error="HTTP 401 Unauthorized"
        aiProvider="ollama"
        hasConfiguredAiKey={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onOpenSettings={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html401).toContain('role="alert"');
    expect(html401).toContain('Abrir Sync &amp; Ajustes');
    expect(html401).not.toContain('Configure sua chave de API Gemini');
  });

  it('shows Gemini key prompt and "Abrir Sync & Ajustes" when aiProvider="gemini" and hasConfiguredAiKey is false', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Pergunta"
        error="Falha na requisição."
        aiProvider="gemini"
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
    expect(html).toContain('Configure sua chave de API Gemini em Sync &amp; Ajustes.');
    expect(html).not.toContain('Tentar novamente');
  });
});
