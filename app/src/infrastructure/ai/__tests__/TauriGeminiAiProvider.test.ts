import { describe, expect, it, vi } from 'vitest';
import { TauriGeminiAiProvider } from '../TauriGeminiAiProvider';
import type { TauriInvokeFn } from '../../security/TauriCredentialVault';

describe('TauriGeminiAiProvider', () => {
  it('forwards modelId, systemInstruction, userPrompt, history, and ragContext to ai_generate_content and returns text', async () => {
    const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue({
      text: 'Resposta do Gemini sobre Direito Constitucional.',
      modelId: 'gemini-2.5-pro',
    });

    const provider = new TauriGeminiAiProvider(invokeFn as unknown as TauriInvokeFn);
    const result = await provider.generateResponse('Explique controle de constitucionalidade', {
      modelId: 'gemini-2.5-pro',
      systemInstruction: 'Você é um tutor socrático.',
      history: [
        { role: 'user', content: 'Oi' },
        { role: 'assistant', content: 'Olá! Em que posso ajudar?' },
      ],
      ragContext: [
        {
          materialTitle: 'Apostila Constitucional',
          headingPath: 'Cap 1 > Controle',
          excerpt: 'O controle difuso pode ser exercido por qualquer juiz.',
        },
      ],
    });

    expect(result).toBe('Resposta do Gemini sobre Direito Constitucional.');
    expect(invokeFn).toHaveBeenCalledTimes(1);
    expect(invokeFn).toHaveBeenCalledWith('ai_generate_content', {
      request: {
        modelId: 'gemini-2.5-pro',
        systemInstruction: 'Você é um tutor socrático.',
        userPrompt: 'Explique controle de constitucionalidade',
        history: [
          { role: 'user', content: 'Oi' },
          { role: 'assistant', content: 'Olá! Em que posso ajudar?' },
        ],
        ragContext: [
          {
            materialTitle: 'Apostila Constitucional',
            headingPath: 'Cap 1 > Controle',
            excerpt: 'O controle difuso pode ser exercido por qualquer juiz.',
          },
        ],
      },
    });
  });

  it('uses defaultModelId (gemini-4-hydrogen) when options.modelId is omitted', async () => {
    const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue({
      text: 'Resposta padrão.',
      modelId: 'gemini-4-hydrogen',
    });

    const provider = new TauriGeminiAiProvider(invokeFn as unknown as TauriInvokeFn);
    const result = await provider.generateResponse('Olá');

    expect(result).toBe('Resposta padrão.');
    expect(invokeFn).toHaveBeenCalledWith('ai_generate_content', {
      request: {
        modelId: 'gemini-4-hydrogen',
        systemInstruction: 'Você é um assistente pedagógico especializado.',
        userPrompt: 'Olá',
        history: [],
        ragContext: [],
      },
    });
  });

  it('converts string rejection from Rust into an Error preserving the message', async () => {
    const invokeFn = vi
      .fn<TauriInvokeFn>()
      .mockRejectedValue('Chave de API Gemini não configurada no cofre.');

    const provider = new TauriGeminiAiProvider(invokeFn as unknown as TauriInvokeFn);

    await expect(provider.generateResponse('Teste')).rejects.toThrow(Error);
    await expect(provider.generateResponse('Teste')).rejects.toThrow(
      'Chave de API Gemini não configurada no cofre.',
    );
  });

  it('forwards toolDeclarations and toolTurns in generateWithTools and returns canonical toolCalls', async () => {
    const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue({
      text: '',
      modelId: 'gemini-4-hydrogen',
      toolCalls: [
        {
          callId: 'call-1',
          name: 'create_draft_question',
          args: { statement: 'O que é controle difuso?', kind: 'open_ended', difficulty: 'medium' },
        },
      ],
    });

    const provider = new TauriGeminiAiProvider(invokeFn as unknown as TauriInvokeFn);
    const toolDeclarations = [
      {
        name: 'create_draft_question',
        description: 'Cria rascunho de questão',
        parametersSchema: { type: 'object', properties: { statement: { type: 'string' } } },
      },
    ];
    const toolTurns = [
      {
        calls: [{ callId: 'call-0', name: 'get_performance', args: {} }],
        results: [{ callId: 'call-0', name: 'get_performance', result: { globalAccuracyPercentage: 72 } }],
      },
    ];

    const res = await provider.generateWithTools('Gere uma questão', {
      toolDeclarations,
      toolTurns,
    });

    expect(res.text).toBe('');
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0].name).toBe('create_draft_question');
    expect(invokeFn).toHaveBeenCalledWith('ai_generate_content', {
      request: {
        modelId: 'gemini-4-hydrogen',
        systemInstruction: 'Você é um assistente pedagógico especializado.',
        userPrompt: 'Gere uma questão',
        history: [],
        ragContext: [],
        toolDeclarations,
        toolTurns,
      },
    });
  });

  it('preserves opaqueMetadata on toolCalls and forwards it intact in subsequent toolTurns', async () => {
    const invokeFn = vi
      .fn<TauriInvokeFn>()
      .mockResolvedValueOnce({
        text: '',
        modelId: 'gemini-4-hydrogen',
        toolCalls: [
          {
            name: 'search_documents',
            args: { query: 'controle difuso' },
            opaqueMetadata: { thoughtSignature: 'A3Qt_opaque_sig==' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'Concluído após leitura RAG.',
        modelId: 'gemini-4-hydrogen',
        toolCalls: [],
      });

    const provider = new TauriGeminiAiProvider(invokeFn as unknown as TauriInvokeFn);
    const firstRes = await provider.generateWithTools('Pesquise no PDF');

    expect(firstRes.toolCalls[0].opaqueMetadata).toEqual({
      thoughtSignature: 'A3Qt_opaque_sig==',
    });

    const secondRes = await provider.generateWithTools('Pesquise no PDF', {
      toolTurns: [
        {
          calls: firstRes.toolCalls,
          results: [{ name: 'search_documents', result: { count: 1 } }],
        },
      ],
    });

    expect(secondRes.text).toBe('Concluído após leitura RAG.');
    expect(invokeFn).toHaveBeenLastCalledWith('ai_generate_content', {
      request: expect.objectContaining({
        toolTurns: [
          {
            calls: [
              {
                name: 'search_documents',
                args: { query: 'controle difuso' },
                opaqueMetadata: { thoughtSignature: 'A3Qt_opaque_sig==' },
              },
            ],
            results: [{ name: 'search_documents', result: { count: 1 } }],
          },
        ],
      }),
    });
  });
});
