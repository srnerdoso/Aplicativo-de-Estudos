import { describe, expect, it } from 'vitest';
import {
  AiProviderGenerateOptions,
  AiProviderResponse,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/repositories/ai/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { AiApplicationService, AgentActivityStep } from '../AiUseCases';

class RecordingAiProvider implements IAiProviderPort {
  public readonly calls: Array<{ prompt: string; options?: AiProviderGenerateOptions }> = [];
  private readonly responder: (
    prompt: string,
    options?: AiProviderGenerateOptions,
    callIndex?: number
  ) => Promise<AiProviderResponse> | AiProviderResponse;

  constructor(
    responder: (
      prompt: string,
      options?: AiProviderGenerateOptions,
      callIndex?: number
    ) => Promise<AiProviderResponse> | AiProviderResponse
  ) {
    this.responder = responder;
  }

  public async generateResponse(prompt: string, options?: AiProviderGenerateOptions): Promise<string> {
    const res = await this.generateWithTools(prompt, options);
    return res.text;
  }

  public async generateWithTools(
    prompt: string,
    options?: AiProviderGenerateOptions
  ): Promise<AiProviderResponse> {
    const idx = this.calls.length;
    this.calls.push({ prompt, options });
    return this.responder(prompt, options, idx);
  }
}

function createHarness(aiProvider: IAiProviderPort, toolExecutor?: (toolName: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>) {
  const bus = new InProcessEventBus();
  const skillRepo = new InMemorySkillRepository();
  const convRepo = new InMemoryConversationRepository();
  const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
  const clock = new HybridLogicalClock('dev-issue-69');
  const aiApp = new AiApplicationService(
    uow,
    skillRepo,
    convRepo,
    aiProvider,
    clock,
    undefined,
    toolExecutor
  );
  return { aiApp, convRepo };
}

describe('AiApplicationService — Local Ollama Resilience (Issue #69)', () => {
  it('breaks immediately when local Ollama repeats identical tool call signature', async () => {
    const provider = new RecordingAiProvider(() => ({
      text: '',
      toolCalls: [{ id: 'tc-1', name: 'search_documents', args: { query: 'controle' } }],
    }));
    let toolCallsCount = 0;
    const { aiApp } = createHarness(provider, async () => {
      toolCallsCount += 1;
      return { found: true };
    });
    await aiApp.startConversation('conv-dup', 'Teste');

    const result = await aiApp.sendMessage({
      conversationId: 'conv-dup',
      userMessage: 'Explique controle difuso.',
      provider: 'ollama',
      modelId: 'qwen2.5:1.5b',
      ollamaOptions: { numCtx: 4096, numPredict: 1024 },
    });

    expect(provider.calls.length).toBeLessThanOrEqual(2);
    expect(toolCallsCount).toBe(1);
    expect(result.assistantReply.trim().length).toBeGreaterThan(0);
  });

  it('caps local Ollama history to 6 turns and RAG chunks to 3 x 800 chars when numCtx <= 4096', async () => {
    const provider = new RecordingAiProvider(() => ({
      text: 'Resposta objetiva.',
      toolCalls: [],
    }));
    const { aiApp } = createHarness(provider);
    await aiApp.startConversation('conv-budget', 'Teste Budget');

    for (let i = 0; i < 10; i++) {
      await aiApp.sendMessage({
        conversationId: 'conv-budget',
        userMessage: `Pergunta ${i}`,
        provider: 'ollama',
        modelId: 'qwen2.5:1.5b',
      });
    }

    const longExcerpt = 'A'.repeat(1500);
    await aiApp.sendMessage({
      conversationId: 'conv-budget',
      userMessage: 'Pergunta final com RAG',
      provider: 'ollama',
      modelId: 'qwen2.5:1.5b',
      ollamaOptions: { numCtx: 4096, numPredict: 1024 },
      ragContext: [
        { materialTitle: 'M1', headingPath: 'H1', excerpt: longExcerpt },
        { materialTitle: 'M2', headingPath: 'H2', excerpt: longExcerpt },
        { materialTitle: 'M3', headingPath: 'H3', excerpt: longExcerpt },
        { materialTitle: 'M4', headingPath: 'H4', excerpt: longExcerpt },
      ],
    });

    const lastCall = provider.calls[provider.calls.length - 1];
    expect(lastCall.options?.history?.length).toBeLessThanOrEqual(6);
    expect(lastCall.options?.ragContext?.length).toBeLessThanOrEqual(3);
    expect(lastCall.options?.ragContext?.[0].excerpt.length).toBeLessThanOrEqual(800);
  });

  it('caps numPredict to min(configured, 64) during refineConversationTitleWithAi for Ollama', async () => {
    const provider = new RecordingAiProvider(() => ({
      text: 'Direito Constitucional',
      toolCalls: [],
    }));
    const { aiApp } = createHarness(provider);
    await aiApp.startConversation('conv-title');

    await aiApp.refineConversationTitleWithAi({
      conversationId: 'conv-title',
      firstUserMessage: 'Explique controle difuso',
      assistantReply: 'Resposta...',
      provider: 'ollama',
      modelId: 'qwen2.5:1.5b',
      ollamaOptions: { numCtx: 4096, numPredict: 1024 },
    });

    expect(provider.calls[0].options?.ollamaOptions?.numPredict).toBe(64);
  });

  it('transitions activity step to error on timeout/failure', async () => {
    const provider = new RecordingAiProvider(() => {
      throw new Error('{"code":"Timeout","message":"O Ollama local demorou mais do que o esperado"}');
    });
    const { aiApp } = createHarness(provider);
    await aiApp.startConversation('conv-err', 'Teste Erro');

    const steps: AgentActivityStep[] = [];
    await expect(
      aiApp.sendMessage({
        conversationId: 'conv-err',
        userMessage: 'Teste timeout',
        provider: 'ollama',
        modelId: 'qwen2.5:1.5b',
        onStep: (step) => steps.push(step),
      })
    ).rejects.toThrow();

    expect(steps.some((s) => s.status === 'error' && s.label === 'Tempo limite excedido no Ollama local')).toBe(true);
  });
});
