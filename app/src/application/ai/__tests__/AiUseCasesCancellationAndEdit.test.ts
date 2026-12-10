import { describe, expect, it, vi } from 'vitest';
import { AiApplicationService } from '../AiUseCases';
import {
  AiRequestCancelledError,
  Conversation,
} from '../../../domain/ai/AiDomainModels';
import {
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
} from '../../../domain/ai/IAiRepositories';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { IUnitOfWork } from '../../../domain/shared/IUnitOfWork';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';

function createMocks(initialConv: Conversation) {
  let stored = initialConv;
  const convRepo: IConversationRepository = {
    findById: vi.fn(async (id: string) => (stored.id === id ? stored : null)),
    save: vi.fn(async (conv: Conversation) => {
      stored = conv;
    }),
    listAll: vi.fn(async () => [stored]),
    delete: vi.fn(async () => {}),
  };
  const skillRepo: ISkillRepository = {
    listAll: vi.fn(async () => []),
    findById: vi.fn(async () => null),
    findBySlug: vi.fn(async () => null),
    save: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
  };
  const uow = {
    execute: vi.fn(async (fn: (txId: string) => Promise<unknown>) => fn('tx-1')),
  } as unknown as IUnitOfWork;
  const clock = new HybridLogicalClock('dev-node');
  return { convRepo, skillRepo, uow, clock, getStored: () => stored };
}

describe('AiApplicationService cancellation & editMessageAndResend (Issue #70)', () => {
  it('does not persist orphan staged operations or messages when cancelled on tool-loop iteration 2', async () => {
    const meta = SyncMetadata.createInitial('1-0-dev', 'h1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.create('conv-1', 'Nova conversa', meta);
    const { convRepo, skillRepo, uow, clock, getStored } = createMocks(conv);

    const controller = new AbortController();
    let callCount = 0;
    const aiProvider: IAiProviderPort = {
      generateResponse: vi.fn(async () => ''),
      generateWithTools: vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return {
            text: '',
            toolCalls: [
              {
                callId: 'c1',
                name: 'create_draft_question',
                args: { summary: 'Rascunho 1', statement: 'Q1', kind: 'single_choice', difficulty: 'easy' },
              },
            ],
          };
        }
        controller.abort();
        throw new AiRequestCancelledError();
      }),
    };

    const service = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    await expect(
      service.sendMessage({
        conversationId: 'conv-1',
        userMessage: 'Crie uma questão',
        signal: controller.signal,
        requestId: 'req-loop-cancel',
      }),
    ).rejects.toBeInstanceOf(AiRequestCancelledError);

    expect(uow.execute).not.toHaveBeenCalled();
    expect(getStored().messages).toHaveLength(0);
    expect(getStored().stagedOperations).toHaveLength(0);
  });

  it('editMessageAndResend sends only prior history, truncates subsequent turns, and preserves user title', async () => {
    const meta = SyncMetadata.createInitial('1-0-dev', 'h1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.reconstitute({
      id: 'conv-2',
      title: 'Título Manual do Usuário',
      titleSource: 'user',
      syncMetadata: meta,
      lifecycle: LifecycleState.active(),
      messages: [
        { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
        { id: 'a1', role: 'assistant', content: 'Resposta 1', timestamp: '2026-12-10T10:00:05.000Z' },
        { id: 'u2', role: 'user', content: 'Pergunta 2', timestamp: '2026-12-10T10:01:00.000Z' },
        { id: 'a2', role: 'assistant', content: 'Resposta 2', timestamp: '2026-12-10T10:01:05.000Z' },
      ],
      stagedOperations: [],
    });
    const { convRepo, skillRepo, uow, clock, getStored } = createMocks(conv);

    const aiProvider: IAiProviderPort = {
      generateResponse: vi.fn(async () => ''),
      generateWithTools: vi.fn(async (prompt, options) => {
        expect(prompt).toBe('Pergunta 1 editada');
        expect(options?.history ?? []).toEqual([]);
        return { text: 'Nova resposta 1', toolCalls: [] };
      }),
    };

    const service = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
    const res = await service.editMessageAndResend({
      conversationId: 'conv-2',
      messageId: 'u1',
      nextContent: 'Pergunta 1 editada',
    });

    expect(res.assistantReply).toBe('Nova resposta 1');
    expect(getStored().messages.map((m) => m.content)).toEqual([
      'Pergunta 1 editada',
      'Nova resposta 1',
    ]);
    expect(getStored().title).toBe('Título Manual do Usuário');
    expect(getStored().titleSource).toBe('user');
  });
});
