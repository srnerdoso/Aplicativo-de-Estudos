import { describe, expect, it, vi } from 'vitest';
import { cancelAiGeneration, TauriGeminiAiProvider } from '../TauriGeminiAiProvider';
import { AiRequestCancelledError } from '../../../domain/ai/AiDomainModels';
import { toFriendlyAiError } from '../../../presentation/features/ai/toFriendlyAiError';

describe('TauriGeminiAiProvider cancellation (Issue #70)', () => {
  it('invokes ai_cancel_generation when AbortSignal aborts and blocks Ollama fallback', async () => {
    const controller = new AbortController();
    const invokeFn = vi.fn(async (cmd: string) => {
      if (cmd === 'ai_cancel_generation') {
        return true;
      }
      if (cmd === 'ai_generate_content') {
        controller.abort();
        throw { code: 'RateLimited', message: '429' };
      }
      return null;
    });

    const provider = new TauriGeminiAiProvider(invokeFn as never);
    await expect(
      provider.generateWithTools('Olá', {
        signal: controller.signal,
        requestId: 'req-cancel-1',
        provider: 'gemini',
        fallbackToOllamaOnQuota: true,
        ollamaFallbackModel: 'llama3.1:8b',
      }),
    ).rejects.toBeInstanceOf(AiRequestCancelledError);

    expect(invokeFn).toHaveBeenCalledWith('ai_cancel_generation', { requestId: 'req-cancel-1' });
    // Must NOT fall back to Ollama when cancelled
    expect(invokeFn).toHaveBeenCalledTimes(2);
  });

  it('rejects immediately if signal is already aborted before invoke', async () => {
    const controller = new AbortController();
    controller.abort();
    const invokeFn = vi.fn();
    const provider = new TauriGeminiAiProvider(invokeFn as never);

    await expect(
      provider.generateWithTools('Olá', { signal: controller.signal }),
    ).rejects.toBeInstanceOf(AiRequestCancelledError);
    expect(invokeFn).not.toHaveBeenCalled();
  });

  it('cancelAiGeneration trims requestId and skips empty', async () => {
    const invokeFn = vi.fn(async () => true);
    expect(await cancelAiGeneration('   ', invokeFn as never)).toBe(false);
    expect(invokeFn).not.toHaveBeenCalled();

    expect(await cancelAiGeneration(' req-9 ', invokeFn as never)).toBe(true);
    expect(invokeFn).toHaveBeenCalledWith('ai_cancel_generation', { requestId: 'req-9' });
  });

  it('maps Cancelled error code in toFriendlyAiError', () => {
    const message = toFriendlyAiError({ code: 'Cancelled' });
    expect(message).toBe('Geração cancelada pelo usuário.');
  });
});
