import { describe, it, expect } from 'vitest';
import {
  ContextComposerService,
  RequestedContextKind,
} from '../ContextComposerService';

describe('ContextComposerService (DA-05, AI-08)', () => {
  const composer = new ContextComposerService();

  it('includes only contexts that are both requested and allowed', () => {
    const bundle = composer.compose({
      requestedContexts: ['question', 'rag_chunks', 'performance_summary'],
      allowedContexts: new Set<RequestedContextKind>(['question', 'rag_chunks']),
      maxTokenBudget: 1000,
      slices: {
        question: 'Qual o conceito de controle difuso?',
        performanceSummary: 'Taxa de acerto: 40%',
        ragChunks: [
          {
            materialTitle: 'Constitucional.pdf',
            headingPath: 'Cap 1',
            excerpt: 'Controle difuso pode ser exercido por qualquer juiz.',
          },
        ],
      },
    });

    expect(bundle.includedContexts).toEqual(['question', 'rag_chunks']);
    expect(bundle.question).toBe('Qual o conceito de controle difuso?');
    expect(bundle.performanceSummary).toBeUndefined();
    expect(bundle.ragChunks).toHaveLength(1);
    expect(bundle.truncated).toBe(false);
    expect(bundle.estimatedTokens).toBeLessThanOrEqual(1000);
  });

  it('enforces maxTokenBudget by truncating rag chunks and keeping most recent conversation turns', () => {
    const longExcerpt = 'A'.repeat(400); // ~100 tokens
    const bundle = composer.compose({
      requestedContexts: ['rag_chunks', 'conversation_window'],
      maxTokenBudget: 60,
      slices: {
        ragChunks: [
          {
            materialTitle: 'Doc1',
            headingPath: 'Sec1',
            excerpt: longExcerpt,
          },
          {
            materialTitle: 'Doc2',
            headingPath: 'Sec2',
            excerpt: longExcerpt,
          },
        ],
        conversationWindow: [
          { role: 'user', content: 'Mensagem antiga 1' },
          { role: 'assistant', content: 'Resposta antiga 1' },
          { role: 'user', content: 'Pergunta recente' },
        ],
      },
    });

    expect(bundle.truncated).toBe(true);
    expect(bundle.estimatedTokens).toBeLessThanOrEqual(60);
    expect(bundle.ragChunks.length).toBeLessThanOrEqual(1);
  });

  it('rejects non-positive maxTokenBudget with AI-08', () => {
    expect(() =>
      composer.compose({
        requestedContexts: ['question'],
        maxTokenBudget: 0,
        slices: { question: 'Teste' },
      }),
    ).toThrow(/AI-08/);
  });
});
