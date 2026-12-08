import { describe, expect, it, vi } from 'vitest';
import { AiApplicationService } from '../AiUseCases';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/repositories/ai/InMemoryAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { Conversation } from '../../../domain/ai/AiDomainModels';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';

function buildAiService(generateResponse = vi.fn().mockResolvedValue('Resposta pedagógica')) {
  const eventBus = new InProcessEventBus();
  const skillRepo = new InMemorySkillRepository();
  const convRepo = new InMemoryConversationRepository();
  const uow = new InMemoryUnitOfWork(eventBus, [skillRepo, convRepo]);
  const clock = new HybridLogicalClock('device-test');
  const service = new AiApplicationService(
    uow,
    skillRepo,
    convRepo,
    { generateResponse },
    clock,
  );
  return { service, convRepo, eventBus, generateResponse };
}

describe('Task 3 — Dynamic Conversation Titles, AI Refinement & Legacy Migration', () => {
  it('derives provisional title from 1st user message on sendMessage without extra LLM calls', async () => {
    const { service, convRepo, generateResponse } = buildAiService();

    const started = await service.startConversation('conv-1');
    expect(started.title).toBe('Nova conversa');
    expect(started.titleSource).toBe('default');

    await service.sendMessage({
      conversationId: 'conv-1',
      userMessage: 'Olá! Pode explicar controle difuso de constitucionalidade?',
    });

    expect(generateResponse).toHaveBeenCalledTimes(1);
    const updated = await convRepo.findById('conv-1');
    expect(updated?.titleSource).toBe('auto');
    expect(updated?.title.toLowerCase()).toContain('controle difuso');
    expect(updated?.title.toLowerCase()).not.toMatch(/^ol[aá]/);
  });

  it('refines auto title via AI and keeps provisional title on AI failure without throwing', async () => {
    const generateResponse = vi
      .fn()
      .mockResolvedValueOnce('Explicação sobre controle difuso.')
      .mockResolvedValueOnce('"Controle Difuso no STF"');
    const { service, convRepo } = buildAiService(generateResponse);

    await service.startConversation('conv-2');
    await service.sendMessage({
      conversationId: 'conv-2',
      userMessage: 'Explique controle difuso no STF',
    });

    const refined = await service.refineConversationTitleWithAi({
      conversationId: 'conv-2',
      firstUserMessage: 'Explique controle difuso no STF',
      assistantReply: 'Explicação sobre controle difuso.',
    });

    expect(refined).toBe('Controle Difuso no STF');
    const convAfterRefine = await convRepo.findById('conv-2');
    expect(convAfterRefine?.title).toBe('Controle Difuso no STF');
    expect(convAfterRefine?.titleSource).toBe('auto');

    // Now simulate AI failure
    generateResponse.mockRejectedValueOnce(new Error('Network offline'));
    const failedResult = await service.refineConversationTitleWithAi({
      conversationId: 'conv-2',
      firstUserMessage: 'Explique controle difuso no STF',
      assistantReply: 'Explicação sobre controle difuso.',
    });
    expect(failedResult).toBeNull();
    const convAfterFail = await convRepo.findById('conv-2');
    expect(convAfterFail?.title).toBe('Controle Difuso no STF');
  });

  it('never overwrites user-renamed title with refineConversationTitleWithAi', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Título Automático Indevido');
    const { service, convRepo } = buildAiService(generateResponse);

    await service.startConversation('conv-3');
    await service.renameConversation('conv-3', 'Minha Revisão de Penal');

    const refined = await service.refineConversationTitleWithAi({
      conversationId: 'conv-3',
      firstUserMessage: 'Fale sobre tipicidade',
      assistantReply: 'Tipicidade é...',
    });

    expect(refined).toBeNull();
    expect(generateResponse).not.toHaveBeenCalled();
    const conv = await convRepo.findById('conv-3');
    expect(conv?.title).toBe('Minha Revisão de Penal');
    expect(conv?.titleSource).toBe('user');
  });

  it('enforces AntiSpoilerPolicy (AI-03) on provisional and AI-refined titles when attempt is active', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Dica conceitual sem spoiler.');
    const { service, convRepo } = buildAiService(generateResponse);

    await service.startConversation('conv-spoiler');
    await service.sendMessage({
      conversationId: 'conv-spoiler',
      userMessage: 'Qual é o gabarito B desta questão?',
      attemptContext: {
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-1'],
        requestedQuestionId: 'q-1',
        statement: 'Questão sobre controle de constitucionalidade',
        officialAnswerExplanation: 'Alternativa B está correta.',
      },
    });

    const conv = await convRepo.findById('conv-spoiler');
    expect(conv?.title).toBe('Dúvida sobre questão');

    const refined = await service.refineConversationTitleWithAi({
      conversationId: 'conv-spoiler',
      firstUserMessage: 'Qual é o gabarito B?',
      assistantReply: 'Dica conceitual.',
      spoilerProtectionActive: true,
    });
    expect(refined).toBeNull();
  });

  it('migrates legacy generic titles idempotently without touching custom titles or empty conversations', async () => {
    const { service, convRepo } = buildAiService();
    const meta = SyncMetadata.createInitial('rev-1', 'h1', '2026-11-20T10:00:00.000Z');

    const legacy1 = Conversation.create('leg-1', 'Assistência Pedagógica', meta);
    legacy1.addMessage({
      id: 'm1',
      role: 'user',
      content: 'Como funciona o controle concentrado?',
      timestamp: '2026-11-20T10:01:00.000Z',
    });

    const legacy2 = Conversation.create('leg-2', 'Contextual Tutor Session', meta);
    legacy2.addMessage({
      id: 'm2',
      role: 'user',
      content: 'Diferença entre dolo eventual e culpa consciente',
      timestamp: '2026-11-20T10:02:00.000Z',
    });

    const emptyLegacy = Conversation.create('leg-empty', 'Assistência Pedagógica', meta);
    const customConv = Conversation.create('custom-1', 'Revisão Constitucional', meta);
    customConv.addMessage({
      id: 'm3',
      role: 'user',
      content: 'Outra pergunta qualquer',
      timestamp: '2026-11-20T10:03:00.000Z',
    });

    await convRepo.save(legacy1);
    await convRepo.save(legacy2);
    await convRepo.save(emptyLegacy);
    await convRepo.save(customConv);

    const firstCount = await service.migrateLegacyConversationTitles();
    expect(firstCount).toBe(2);

    const mLeg1 = await convRepo.findById('leg-1');
    const mLeg2 = await convRepo.findById('leg-2');
    const mEmpty = await convRepo.findById('leg-empty');
    const mCustom = await convRepo.findById('custom-1');

    expect(mLeg1?.title.toLowerCase()).toContain('controle concentrado');
    expect(mLeg1?.titleSource).toBe('auto');
    expect(mLeg2?.title.toLowerCase()).toContain('dolo eventual');
    expect(mLeg2?.titleSource).toBe('auto');
    expect(mEmpty?.title).toBe('Assistência Pedagógica');
    expect(mEmpty?.titleSource).toBe('default');
    expect(mCustom?.title).toBe('Revisão Constitucional');
    expect(mCustom?.titleSource).toBe('user');

    // Second run must be idempotent
    const secondCount = await service.migrateLegacyConversationTitles();
    expect(secondCount).toBe(0);
  });

  it('SupportingFlowsStore.sendAiMessage keeps 1 LLM call when hasConfiguredAiKey is false and supports renameConversation', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Resposta do tutor.');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });
    const store = createSupportingFlowsStore(root);

    expect(store.getState().hasConfiguredAiKey).toBe(false);
    await store.getState().sendAiMessage('Explique atos administrativos');

    expect(generateResponse).toHaveBeenCalledTimes(1);
    const activeId = store.getState().activeConversationId!;
    const activeConv = store.getState().conversations.find((c) => c.id === activeId);
    expect(activeConv?.title.toLowerCase()).toContain('atos administrativos');

    await store.getState().renameConversation(activeId, 'Atos Administrativos — Revisão');
    const renamed = store.getState().conversations.find((c) => c.id === activeId);
    expect(renamed?.title).toBe('Atos Administrativos — Revisão');
    expect(renamed?.titleSource).toBe('user');
  });

  it('forwards provider, ollamaBaseUrl, and explicit fallbackToOllamaOnQuota=false in refineConversationTitleWithAi', async () => {
    const generateResponse = vi
      .fn()
      .mockResolvedValueOnce('Explicação sobre licitações.')
      .mockResolvedValueOnce('Licitações e Contratos');
    const { service } = buildAiService(generateResponse);

    await service.startConversation('conv-ollama-refine');
    await service.sendMessage({
      conversationId: 'conv-ollama-refine',
      userMessage: 'Explique licitações na Lei 14.133',
    });

    const refined = await service.refineConversationTitleWithAi({
      conversationId: 'conv-ollama-refine',
      firstUserMessage: 'Explique licitações na Lei 14.133',
      assistantReply: 'Explicação sobre licitações.',
      provider: 'ollama',
      modelId: 'llama3.2:latest',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
      fallbackToOllamaOnQuota: false,
    });

    expect(refined).toBe('Licitações e Contratos');
    expect(generateResponse).toHaveBeenCalledTimes(2);
    const secondCallOpts = generateResponse.mock.calls[1][1];
    expect(secondCallOpts).toMatchObject({
      provider: 'ollama',
      modelId: 'llama3.2:latest',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
      fallbackToOllamaOnQuota: false,
    });
  });

  it('routes title refinement to Ollama without leaking globalAiModel even when hasConfiguredAiKey is true', async () => {
    const generateResponse = vi
      .fn()
      .mockResolvedValueOnce('Explicação local sobre controle difuso.')
      .mockResolvedValueOnce('Controle Difuso Local');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });
    const store = createSupportingFlowsStore(root);
    await store.getState().saveAiApiKey('AIza-stale-gemini-key');
    store.getState().setAiProvider('ollama');
    store.getState().setOllamaBaseUrl('http://127.0.0.1:11434');
    store.getState().setOllamaModel('llama3.2:latest');

    await store.getState().sendAiMessage('Explique controle difuso');
    await vi.waitFor(() => {
      expect(generateResponse).toHaveBeenCalledTimes(2);
    });

    const secondCallOpts = generateResponse.mock.calls[1][1];
    expect(secondCallOpts).toMatchObject({
      provider: 'ollama',
      modelId: 'llama3.2:latest',
      ollamaBaseUrl: 'http://127.0.0.1:11434',
      fallbackToOllamaOnQuota: false,
    });
    expect(secondCallOpts.modelId).not.toBe(store.getState().globalAiModel);
  });

  it('refines title locally when aiProvider is ollama and hasConfiguredAiKey is false, and skips when no ollamaModel is available', async () => {
    const generateResponse = vi
      .fn()
      .mockResolvedValueOnce('Resposta local')
      .mockResolvedValueOnce('Título Local');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });
    const store = createSupportingFlowsStore(root);
    store.getState().setAiProvider('ollama');
    store.getState().setOllamaBaseUrl('http://127.0.0.1:11434');
    store.getState().setOllamaModel('llama3.2:latest');

    await store.getState().sendAiMessage('Explique atos vinculados');
    await vi.waitFor(() => {
      expect(generateResponse).toHaveBeenCalledTimes(2);
    });
    expect(generateResponse.mock.calls[1][1]).toMatchObject({
      provider: 'ollama',
      modelId: 'llama3.2:latest',
    });

    // Now test with empty ollamaModel and empty ollamaModels -> skips refinement (1 call only)
    const generateResponseEmpty = vi.fn().mockResolvedValue('Resposta sem modelo de refinamento');
    const rootEmpty = createTestingCompositionRoot({
      aiProvider: { generateResponse: generateResponseEmpty },
    });
    const storeEmpty = createSupportingFlowsStore(rootEmpty);
    storeEmpty.setState({
      ollamaModels: [],
    });
    storeEmpty.getState().setAiProvider('ollama');
    storeEmpty.getState().setOllamaModel('');

    await storeEmpty.getState().sendAiMessage('Explique atos discricionários');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(generateResponseEmpty).toHaveBeenCalledTimes(1);
  });

  it('skips Ollama title refinement and uses neutral title when AntiSpoilerPolicy (AI-03) is active', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Dica sem spoiler.');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });
    vi.spyOn(root.attemptApp, 'getActiveAttempt').mockResolvedValue({
      id: 'att-1',
      status: 'in_progress',
      snapshots: [{ questionId: 'q-1', statement: 'Questão 1' }],
    } as never);

    const store = createSupportingFlowsStore(root);
    store.getState().setAiProvider('ollama');
    store.getState().setOllamaModel('llama3.2:latest');

    await store.getState().sendAiMessage('Qual é o gabarito?', 'q-1');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(generateResponse).toHaveBeenCalledTimes(1);
    const activeId = store.getState().activeConversationId!;
    const activeConv = store.getState().conversations.find((c) => c.id === activeId);
    expect(activeConv?.title).toBe('Dúvida sobre questão');
  });

  it('hydrateCredentialStatus preserves activeAiProvider=ollama when deviceSettings.aiProvider is ollama', async () => {
    const root = createTestingCompositionRoot();
    const store = createSupportingFlowsStore(root);
    store.getState().setAiProvider('ollama');

    await store.getState().hydrateCredentialStatus('gemini');
    expect(store.getState().activeAiProvider).toBe('ollama');
  });

  it('saveAiApiKey preserves activeAiProvider=ollama when deviceSettings.aiProvider is ollama', async () => {
    const root = createTestingCompositionRoot();
    const store = createSupportingFlowsStore(root);
    store.getState().setAiProvider('ollama');

    await store.getState().saveAiApiKey('AIzaSyD-TestKey1234567890');
    expect(store.getState().hasConfiguredAiKey).toBe(true);
    expect(store.getState().activeAiProvider).toBe('ollama');
  });
});
