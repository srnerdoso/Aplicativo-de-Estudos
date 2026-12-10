import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChatMessage, StagedOperation } from '../../../domain/ai/AiDomainModels';
import {
  TutorChatPanel,
  detectActiveMentionTrigger,
  shouldShowAnswerOrderQuickPills,
} from '../TutorChatPanel';

describe('TutorChatPanel', () => {
  it('renders user bubble on the right and assistant bubble with S avatar and embedded staged cards on the left', () => {
    const messages: ChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Crie 2 questões com base nos materiais sobre Loops em C',
        timestamp: '2026-11-21T19:00:00Z',
      },
      {
        id: 'm2',
        role: 'assistant',
        content:
          'Com base nos materiais de estudo fornecidos, criei duas questões em rascunho sobre **Loops em C**.',
        timestamp: '2026-11-21T19:00:05Z',
      },
    ];

    const stagedOperations: StagedOperation[] = [
      {
        operationId: 'op-1',
        kind: 'create_draft_question',
        summary: 'Questão 1 — Loops em C',
        payloadJson: JSON.stringify({
          statement: 'Qual é a principal característica da estrutura do-while?',
          kind: 'single_choice',
          difficulty: 'easy',
          options: [
            { id: 'A', text: 'Executa o bloco apenas uma vez.' },
            {
              id: 'B',
              text: 'Executa o bloco pelo menos uma vez, mesmo que a condição seja falsa.',
            },
          ],
          correctOptionId: 'B',
        }),
        status: 'approved',
        createdAt: '2026-11-21T19:00:05Z',
        resolvedAt: '2026-11-21T19:01:00Z',
      },
      {
        operationId: 'op-2',
        kind: 'create_draft_question',
        summary: 'Questão 2 — Loops em C',
        payloadJson: JSON.stringify({
          statement: 'Qual a diferença entre while e do-while?',
          kind: 'single_choice',
          difficulty: 'medium',
          alternatives: [
            { label: 'A', text: 'O while sempre executa ao menos uma vez.' },
            { label: 'B', text: 'O do-while testa a condição ao final do laço.' },
          ],
          correctAnswer: 'B',
        }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:00:06Z',
      },
    ];

    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={messages}
        stagedOperations={stagedOperations}
        input=""
        isProcessing={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onNewConversation={vi.fn()}
        onOpenMaterials={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('role="log"');
    expect(html).toContain('justify-end');
    expect(html).toContain('Crie 2 questões com base nos materiais sobre Loops em C');
    expect(html).toContain('>S<');
    expect(html).toContain('<strong class="font-semibold">Loops em C</strong>');

    // Embedded StagedOperationsPanel renders inside assistant bubble without standalone title
    expect(html).not.toContain('Propostas da IA (');
    expect(html).toContain('Questão 1 — Loops em C');
    expect(html).toContain('Qual é a principal característica da estrutura do-while?');
    expect(html).toContain('>A)</span> Executa o bloco apenas uma vez.');
    expect(html).toContain(
      '>B)</span> Executa o bloco pelo menos uma vez, mesmo que a condição seja falsa.',
    );
    expect(html).toContain('Aprovado');
    expect(html).toContain('Questão aprovada e adicionada ao banco');

    expect(html).toContain('Questão 2 — Loops em C');
    expect(html).toContain('aria-label="Aprovar Questão 2 — Loops em C"');
    expect(html).toContain('aria-label="Rejeitar Questão 2 — Loops em C"');

    // Floating composer controls
    expect(html).toContain('placeholder="Envie uma mensagem para o Tutor IA..."');
    expect(html).toContain('aria-label="Nova conversa"');
    expect(html).toContain('aria-label="Abrir Materiais RAG"');
    expect(html).toContain('aria-label="Enviar mensagem"');
  });

  it('renders empty state, error banner with key hint, and processing state cleanly', () => {
    const emptyHtml = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input="Dúvida teste"
        isProcessing={false}
        error="Chave da API inválida"
        hasConfiguredAiKey={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(emptyHtml).toContain('Inicie uma conversa pedagógica com o Tutor IA.');
    expect(emptyHtml).toContain('role="alert"');
    expect(emptyHtml).toContain('Chave da API inválida');
    expect(emptyHtml).toContain('Configure sua chave de API Gemini em Sync &amp; Ajustes.');

    const processingHtml = renderToStaticMarkup(
      <TutorChatPanel
        messages={[
          {
            id: 'm1',
            role: 'user',
            content: 'Explique ponteiros em C',
            timestamp: '2026-11-21T19:02:00Z',
          },
        ]}
        stagedOperations={[
          {
            operationId: 'op-orphan',
            kind: 'create_draft_simulation',
            summary: 'Simulado Ponteiros',
            payloadJson: JSON.stringify({ title: 'Simulado Ponteiros', mode: 'criteria' }),
            status: 'pending_review',
            createdAt: '2026-11-21T19:02:01Z',
          },
        ]}
        input=""
        isProcessing={true}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(processingHtml).toContain('Simulado Ponteiros');
    expect(processingHtml).toContain('Pensando...');
    expect(processingHtml).toContain('aria-label="Pensando..."');
  });

  it('keeps staged operations anchored to their originating assistant message across multiple turns (messageId and legacy timestamp fallback)', () => {
    const messages: ChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Turno 1: gere questões sobre Ponteiros',
        timestamp: '2026-11-21T19:00:00Z',
      },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Resposta do turno 1 com rascunhos.',
        timestamp: '2026-11-21T19:00:10Z',
      },
      {
        id: 'm3',
        role: 'user',
        content: 'Turno 2: agora gere um simulado de Structs',
        timestamp: '2026-11-21T19:05:00Z',
      },
      {
        id: 'm4',
        role: 'assistant',
        content: 'Resposta do turno 2 sem empurrar rascunhos antigos.',
        timestamp: '2026-11-21T19:05:10Z',
      },
    ];

    const stagedOperations: StagedOperation[] = [
      {
        operationId: 'op-t1-linked',
        kind: 'create_draft_question',
        summary: 'Questão Turno 1 (Vinculada)',
        payloadJson: JSON.stringify({ statement: 'Enunciado Turno 1', kind: 'open_ended', difficulty: 'easy' }),
        status: 'approved',
        createdAt: '2026-11-21T19:00:05Z',
        messageId: 'm2',
      },
      {
        operationId: 'op-t1-legacy',
        kind: 'create_draft_question',
        summary: 'Questão Turno 1 (Legada sem messageId)',
        payloadJson: JSON.stringify({ statement: 'Enunciado Legado', kind: 'open_ended', difficulty: 'medium' }),
        status: 'approved',
        createdAt: '2026-11-21T19:00:06Z',
      },
      {
        operationId: 'op-t2-linked',
        kind: 'create_draft_simulation',
        summary: 'Simulado Turno 2',
        payloadJson: JSON.stringify({ title: 'Simulado Structs', mode: 'criteria' }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:05:05Z',
        messageId: 'm4',
      },
    ];

    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={messages}
        stagedOperations={stagedOperations}
        input=""
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    const posM2 = html.indexOf('Resposta do turno 1 com rascunhos.');
    const posLinked1 = html.indexOf('Questão Turno 1 (Vinculada)');
    const posLegacy1 = html.indexOf('Questão Turno 1 (Legada sem messageId)');
    const posM3 = html.indexOf('Turno 2: agora gere um simulado de Structs');
    const posM4 = html.indexOf('Resposta do turno 2 sem empurrar rascunhos antigos.');
    const posLinked2 = html.indexOf('Simulado Turno 2');

    expect(posM2).toBeGreaterThan(-1);
    expect(posLinked1).toBeGreaterThan(posM2);
    expect(posLegacy1).toBeGreaterThan(posM2);
    expect(posLinked1).toBeLessThan(posM3);
    expect(posLegacy1).toBeLessThan(posM3);
    expect(posM4).toBeGreaterThan(posM3);
    expect(posLinked2).toBeGreaterThan(posM4);
  });

  it('renders keyboard-accessible /skill and @material popovers with empty states (Issue #42) and quick order pills (Issue #44)', () => {
    expect(detectActiveMentionTrigger('/ger')).toEqual({
      kind: 'skill',
      query: 'ger',
      startIndex: 0,
    });
    expect(detectActiveMentionTrigger('estude @const')).toEqual({
      kind: 'material',
      query: 'const',
      startIndex: 7,
    });
    expect(shouldShowAnswerOrderQuickPills([], '/gerador-questoes crie 2 questões')).toBe(true);

    const skillPopoverHtml = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        availableSkills={[
          { id: 's1', slug: 'gerador-questoes', name: 'Gerador de Questões', enabled: true },
          { id: 's2', slug: 'desabilitada', name: 'Desabilitada', enabled: false },
        ]}
        availableMaterials={[
          { id: 'm1', title: 'Constitucional.pdf', indexingStatus: 'indexed' },
        ]}
        input="/ger"
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(skillPopoverHtml).toContain('role="listbox"');
    expect(skillPopoverHtml).toContain('/gerador-questoes');
    expect(skillPopoverHtml).not.toContain('/desabilitada');
    expect(skillPopoverHtml).toContain('aria-label="Anexar material RAG (@)"');

    const emptyMaterialPopoverHtml = renderToStaticMarkup(
      <TutorChatPanel
        messages={[
          {
            id: 'a1',
            role: 'assistant',
            content: 'Você prefere gabarito e ordem das alternativas aleatórios ou fixos?',
            timestamp: '2026-11-23T10:00:00Z',
          },
        ]}
        stagedOperations={[]}
        availableMaterials={[]}
        input="@inexistente"
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(emptyMaterialPopoverHtml).toContain('Nenhum material indexado encontrado.');
    expect(emptyMaterialPopoverHtml).toContain('🎲 Gabarito e Ordem Aleatórios');
    expect(emptyMaterialPopoverHtml).toContain('📌 Gabarito e Ordem Fixos');
  });

  it('shows compact tools warning in header when aiProvider is ollama and ollamaModelSupportsTools is false', () => {
    const html = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        aiProvider="ollama"
        ollamaModel="gemma3:4b"
        ollamaModelSupportsTools={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );

    expect(html).toContain('Sem suporte a ferramentas');
    expect(html).toContain('var(--status-warning)');
  });

  it('hides tools warning when ollamaModelSupportsTools is true/null or aiProvider is gemini', () => {
    const htmlTrue = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        aiProvider="ollama"
        ollamaModel="qwen2.5:7b"
        ollamaModelSupportsTools={true}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );
    expect(htmlTrue).not.toContain('Sem suporte a ferramentas');

    const htmlNull = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        aiProvider="ollama"
        ollamaModel="legacy:1b"
        ollamaModelSupportsTools={null}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );
    expect(htmlNull).not.toContain('Sem suporte a ferramentas');

    const htmlUndefined = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        aiProvider="ollama"
        ollamaModel="unknown:1b"
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );
    expect(htmlUndefined).not.toContain('Sem suporte a ferramentas');

    const htmlGemini = renderToStaticMarkup(
      <TutorChatPanel
        messages={[]}
        stagedOperations={[]}
        input=""
        isProcessing={false}
        aiProvider="gemini"
        ollamaModel="gemma3:4b"
        ollamaModelSupportsTools={false}
        onInputChange={vi.fn()}
        onSendMessage={vi.fn()}
        onApproveStagedOperation={vi.fn()}
        onRejectStagedOperation={vi.fn()}
      />,
    );
    expect(htmlGemini).not.toContain('Sem suporte a ferramentas');
  });
});
