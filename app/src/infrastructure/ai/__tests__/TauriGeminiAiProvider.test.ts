import { describe, expect, it, vi } from 'vitest';
import { TauriGeminiAiProvider } from '../TauriGeminiAiProvider';
import type { TauriInvokeFn } from '../../security/TauriCredentialVault';

describe('TauriGeminiAiProvider', () => {
  it('forwards modelId, systemInstruction, userPrompt, history, and ragContext to ai_generate_content and returns text', async () => {
    const invokeFn = vi.fn<TauriInvokeFn>().mockResolvedValue({
      text: 'Resposta do Gemini sobre Direito Constitucional.',
      modelId: 'gemini-2.5-pro',
    });

    const provider = new TauriGeminiAiProvider(invokeFn);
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

    const provider = new TauriGeminiAiProvider(invokeFn);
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

    const provider = new TauriGeminiAiProvider(invokeFn);

    await expect(provider.generateResponse('Teste')).rejects.toThrow(Error);
    await expect(provider.generateResponse('Teste')).rejects.toThrow(
      'Chave de API Gemini não configurada no cofre.',
    );
  });
});
