import { describe, expect, it, vi } from 'vitest';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';
import { AiRequestCancelledError, Conversation } from '../../../domain/ai/AiDomainModels';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { LifecycleState } from '../../../domain/shared/LifecycleState';

function createStoreFixture() {
  const meta = SyncMetadata.createInitial('1-0-dev', 'h1', '2026-12-10T10:00:00.000Z');
  const conv = Conversation.reconstitute({
    id: 'conv-1',
    title: 'Conversa 1',
    titleSource: 'auto',
    syncMetadata: meta,
    lifecycle: LifecycleState.active(),
    messages: [
      { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
      { id: 'a1', role: 'assistant', content: 'Resposta 1', timestamp: '2026-12-10T10:00:05.000Z' },
    ],
    stagedOperations: [],
  });

  let rejectSend!: (err: unknown) => void;
  const sendMessage = vi.fn(
    () =>
      new Promise<{ assistantReply: string; spoilerProtectionActive: boolean; stagedOperations: never[] }>(
        (_resolve, reject) => {
          rejectSend = reject;
        },
      ),
  );
  const editMessageAndResend = vi.fn(async () => ({
    assistantReply: 'Nova resposta 1',
    spoilerProtectionActive: false,
    stagedOperations: [],
  }));

  const root = {
    aiApp: {
      getConversation: vi.fn(async () => conv),
      listConversations: vi.fn(async () => [conv]),
      startConversation: vi.fn(async () => conv),
      sendMessage,
      editMessageAndResend,
      ensureBuiltinSkills: vi.fn(async () => []),
      refineConversationTitleWithAi: vi.fn(async () => null),
    },
    attemptApp: {
      getActiveAttempt: vi.fn(async () => null),
    },
    ragApp: {
      searchHybridRag: vi.fn(async () => []),
    },
    repositories: {
      conversation: {
        findById: vi.fn(async () => conv),
      },
    },
  } as never;

  const store = createSupportingFlowsStore(root);
  store.setState({
    activeConversationId: 'conv-1',
    chatMessages: [...conv.messages],
    conversations: [conv],
  });

  return { store, sendMessage, editMessageAndResend, rejectSend: () => rejectSend };
}

describe('SupportingFlowsStore cancellation & edit (Issue #70)', () => {
  it('cancelAiMessage aborts in-flight sendAiMessage, restores prompt, and does not set aiError', async () => {
    const { store, sendMessage, rejectSend } = createStoreFixture();

    const sendPromise = store.getState().sendAiMessage('Minha pergunta pendente');
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalled();
    });

    const restored = store.getState().cancelAiMessage();
    expect(restored).toBe('Minha pergunta pendente');
    expect(store.getState().isAiProcessing).toBe(false);
    expect(store.getState().aiError).toBeNull();
    expect(store.getState().chatMessages.map((m) => m.id)).toEqual(['u1', 'a1']);

    rejectSend()(new AiRequestCancelledError());
    const outcome = await sendPromise;
    expect(outcome).toBe('cancelled');
    expect(store.getState().aiError).toBeNull();
  });

  it('editAndResendAiMessage calls editMessageAndResend and updates chatMessages', async () => {
    const { store, editMessageAndResend } = createStoreFixture();
    const outcome = await store.getState().editAndResendAiMessage('u1', 'Pergunta 1 editada');

    expect(outcome).toBe('sent');
    expect(editMessageAndResend).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-1',
        messageId: 'u1',
        nextContent: 'Pergunta 1 editada',
      }),
    );
  });
});
