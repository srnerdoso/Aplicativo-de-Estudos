import { describe, expect, it, vi } from 'vitest';
import {
  listOllamaModels,
  resolveOllamaModelSupportsTools,
  TauriGeminiAiProvider,
} from '../TauriGeminiAiProvider';

describe('TauriGeminiAiProvider — Ollama provider & fallback (Issue #36)', () => {
  it('forwards provider="ollama" and ollamaBaseUrl to ai_generate_content', async () => {
    const invokeMock = vi.fn().mockResolvedValue({
      text: 'Resposta do Ollama local',
      modelId: 'llama3.2',
      toolCalls: [],
    });

    const provider = new TauriGeminiAiProvider(invokeMock);
    const res = await provider.generateWithTools('Explique controle difuso', {
      provider: 'ollama',
      modelId: 'llama3.2',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
    });

    expect(res.text).toBe('Resposta do Ollama local');
    expect(invokeMock).toHaveBeenCalledWith('ai_generate_content', {
      request: expect.objectContaining({
        provider: 'ollama',
        modelId: 'llama3.2',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
      }),
    });
  });

  it('falls back to Ollama when Gemini fails with RateLimited (429) and fallback is enabled', async () => {
    const invokeMock = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'RateLimited',
        message: 'Limite de requisições atingido.',
      })
      .mockResolvedValueOnce({
        text: 'Resposta via fallback Ollama',
        modelId: 'llama3.2',
        toolCalls: [],
      });

    const provider = new TauriGeminiAiProvider(invokeMock);
    const res = await provider.generateWithTools('Olá', {
      provider: 'gemini',
      modelId: 'gemini-2.5-flash',
      fallbackToOllamaOnQuota: true,
      ollamaFallbackModel: 'llama3.2',
      ollamaBaseUrl: 'http://localhost:11434',
    });

    expect(res.text).toBe('Resposta via fallback Ollama');
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'ai_generate_content', {
      request: expect.objectContaining({
        provider: 'ollama',
        modelId: 'llama3.2',
      }),
    });
  });

  it('discovers local models via ai_list_ollama_models', async () => {
    const invokeMock = vi.fn().mockResolvedValue([
      {
        id: 'llama3.2:latest',
        name: 'llama3.2:latest',
        displayName: 'llama3.2:latest (3B)',
        sizeBytes: 2000000000,
        parameterSize: '3B',
        family: 'llama',
      },
    ]);

    const models = await listOllamaModels('http://localhost:11434', invokeMock);
    expect(models).toHaveLength(1);
    expect(models[0].id).toBe('llama3.2:latest');
    expect(invokeMock).toHaveBeenCalledWith('ai_list_ollama_models', {
      baseUrl: 'http://localhost:11434',
    });
  });
});

describe('TauriGeminiAiProvider — ollamaOptions forwarding (Issue #69)', () => {
  it('forwards ollamaOptions including numGpu=0 in primary Ollama request and 429/503 fallback', async () => {
    const invokeMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('{"code":"RateLimited","message":"429"}'))
      .mockResolvedValueOnce({
        text: 'Fallback Ollama OK',
        modelId: 'qwen2.5:1.5b',
        toolCalls: [],
      });

    const provider = new TauriGeminiAiProvider(invokeMock);
    const res = await provider.generateWithTools('Oi', {
      provider: 'gemini',
      modelId: 'gemini-2.5-flash',
      fallbackToOllamaOnQuota: true,
      ollamaFallbackModel: 'qwen2.5:1.5b',
      ollamaOptions: { numCtx: 8192, numPredict: 512, numGpu: 0 },
    });

    expect(res.text).toBe('Fallback Ollama OK');
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'ai_generate_content', {
      request: expect.objectContaining({
        provider: 'ollama',
        modelId: 'qwen2.5:1.5b',
        ollamaOptions: { numCtx: 8192, numPredict: 512, numGpu: 0 },
      }),
    });
  });
});

describe('OllamaModelDescriptor & resolveOllamaModelSupportsTools (Issue #71)', () => {
  it('propagates capabilities and supportsTools from ai_list_ollama_models', async () => {
    const invokeMock = vi.fn().mockResolvedValue([
      {
        id: 'gemma3:4b',
        name: 'gemma3:4b',
        displayName: 'gemma3:4b (4B)',
        sizeBytes: 3000000000,
        parameterSize: '4B',
        family: 'gemma3',
        capabilities: ['completion', 'vision'],
        supportsTools: false,
      },
      {
        id: 'qwen2.5:7b',
        name: 'qwen2.5:7b',
        displayName: 'qwen2.5:7b (7B)',
        sizeBytes: 4700000000,
        parameterSize: '7B',
        family: 'qwen2',
        capabilities: ['completion', 'tools'],
        supportsTools: true,
      },
    ]);

    const models = await listOllamaModels('http://localhost:11434', invokeMock);
    expect(models[0].supportsTools).toBe(false);
    expect(models[0].capabilities).toEqual(['completion', 'vision']);
    expect(models[1].supportsTools).toBe(true);
  });

  it('resolves exact match, untagged :latest fallback, indeterminate null, and absent model', () => {
    const models = [
      { id: 'gemma3:4b', supportsTools: false },
      { id: 'gemma3:latest', supportsTools: false },
      { id: 'qwen2.5:7b', supportsTools: true },
      { id: 'legacy:1b', supportsTools: null },
    ];

    expect(resolveOllamaModelSupportsTools(models, 'gemma3:4b')).toBe(false);
    expect(resolveOllamaModelSupportsTools(models, 'gemma3')).toBe(false);
    expect(resolveOllamaModelSupportsTools(models, 'qwen2.5:7b')).toBe(true);
    expect(resolveOllamaModelSupportsTools(models, 'legacy:1b')).toBeNull();
    expect(resolveOllamaModelSupportsTools(models, 'custom-absent:1b')).toBeNull();
    expect(resolveOllamaModelSupportsTools(models, '   ')).toBeNull();
  });
});
