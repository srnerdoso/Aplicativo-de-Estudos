import { describe, expect, it, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import {
  createSupportingFlowsStore,
  upsertAgentActivityStep,
} from '../createSupportingFlowsStore';
import { AgentActivityStep } from '../../../application/ai/AiUseCases';

describe('AgentActivityStore (Issue #32)', () => {
  it('upsertAgentActivityStep appends new steps and updates existing steps by id in place', () => {
    const s1: AgentActivityStep = {
      id: 'rag-search',
      kind: 'rag_search',
      label: 'Buscando nos materiais RAG...',
      status: 'running',
      timestamp: '2026-11-22T18:00:00.000Z',
    };
    const s2: AgentActivityStep = {
      id: 'thinking-0',
      kind: 'thinking',
      label: 'Analisando sua solicitação...',
      status: 'running',
      timestamp: '2026-11-22T18:00:01.000Z',
    };
    const s1Done: AgentActivityStep = {
      ...s1,
      label: 'Busca RAG concluída',
      status: 'done',
      timestamp: '2026-11-22T18:00:02.000Z',
    };

    const list1 = upsertAgentActivityStep([], s1);
    const list2 = upsertAgentActivityStep(list1, s2);
    const list3 = upsertAgentActivityStep(list2, s1Done);

    expect(list3).toHaveLength(2);
    expect(list3[0].id).toBe('rag-search');
    expect(list3[0].status).toBe('done');
    expect(list3[1].id).toBe('thinking-0');
  });

  it('inserts optimistic user message and rag_search + onStep activity immediately while sendAiMessage is in-flight, then replaces with persisted messages and clears activity', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-act-1' });
    const store = createSupportingFlowsStore(root);
    const convId = await store.getState().startAiConversation('conv-opt-1', 'Nova conversa');

    let resolveSend!: (val: {
      assistantReply: string;
      spoilerProtectionActive: boolean;
      stagedOperations: [];
    }) => void;

    const sendPromiseGate = new Promise<{
      assistantReply: string;
      spoilerProtectionActive: boolean;
      stagedOperations: [];
    }>((resolve) => {
      resolveSend = resolve;
    });

    const originalSend = root.aiApp.sendMessage.bind(root.aiApp);
    vi.spyOn(root.aiApp, 'sendMessage').mockImplementation(async (input) => {
      input.onStep?.({
        id: 'thinking-0',
        kind: 'thinking',
        label: 'Analisando sua solicitação...',
        status: 'running',
        timestamp: new Date().toISOString(),
      });
      await sendPromiseGate;
      return originalSend(input);
    });

    const pending = store.getState().sendAiMessage('Explique RAG');

    // Wait a microtask tick so startAiConversation/ragSearch/sendMessage have started
    await vi.waitFor(() => {
      expect(store.getState().aiActivitySteps.some((s) => s.id === 'thinking-0')).toBe(true);
    });

    const inFlightState = store.getState();
    expect(inFlightState.isAiProcessing).toBe(true);
    expect(inFlightState.chatMessages).toHaveLength(1);
    expect(inFlightState.chatMessages[0].role).toBe('user');
    expect(inFlightState.chatMessages[0].content).toBe('Explique RAG');
    expect(inFlightState.aiActivitySteps.some((s) => s.kind === 'rag_search')).toBe(true);
    expect(inFlightState.aiActivitySteps.some((s) => s.id === 'thinking-0')).toBe(true);

    resolveSend({
      assistantReply: 'RAG combina busca e geração.',
      spoilerProtectionActive: false,
      stagedOperations: [],
    });

    await pending;

    const finalState = store.getState();
    expect(finalState.isAiProcessing).toBe(false);
    expect(finalState.aiActivitySteps).toEqual([]);
    expect(finalState.activeConversationId).toBe(convId);
    // Persisted messages: 1 user + 1 assistant (no duplicate user message)
    expect(finalState.chatMessages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(finalState.chatMessages.filter((m) => m.role === 'assistant')).toHaveLength(1);
  });

  it('reverts optimistic user message and clears aiActivitySteps when sendMessage rejects', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-act-err' });
    const store = createSupportingFlowsStore(root);
    await store.getState().startAiConversation('conv-opt-err', 'Erro');

    vi.spyOn(root.aiApp, 'sendMessage').mockRejectedValue(new Error('Gemini timeout'));

    await expect(store.getState().sendAiMessage('Vai falhar')).rejects.toThrow('Gemini timeout');

    const state = store.getState();
    expect(state.chatMessages).toEqual([]);
    expect(state.aiActivitySteps).toEqual([]);
    expect(state.isAiProcessing).toBe(false);
    expect(state.aiError).toContain('Gemini timeout');
  });

  it('clears aiActivitySteps on selectConversation and startNewConversation', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-act-clear' });
    const store = createSupportingFlowsStore(root);
    const convId = await store.getState().startAiConversation('conv-clear-1', 'Conversa 1');

    store.setState({
      aiActivitySteps: [
        {
          id: 'stale-step',
          kind: 'thinking',
          label: 'Passo antigo',
          status: 'running',
          timestamp: new Date().toISOString(),
        },
      ],
    });
    expect(store.getState().aiActivitySteps).toHaveLength(1);

    await store.getState().selectConversation(convId);
    expect(store.getState().aiActivitySteps).toEqual([]);

    store.setState({
      aiActivitySteps: [
        {
          id: 'stale-step-2',
          kind: 'thinking',
          label: 'Outro passo antigo',
          status: 'running',
          timestamp: new Date().toISOString(),
        },
      ],
    });
    store.getState().startNewConversation();
    expect(store.getState().aiActivitySteps).toEqual([]);
  });
});
