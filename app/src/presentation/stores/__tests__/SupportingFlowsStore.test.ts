import { describe, expect, it, vi } from 'vitest';
import { AiApplicationService } from '../../../application/ai/AiUseCases';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../../application/common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../application/common/InProcessEventBus';
import { StudyAppCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

describe('SupportingFlowsStore — Tutor Chat History (Issue #23)', () => {
  function createTestHarness() {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-store-23');
    const aiProvider = new FakeAiProvider();
    aiProvider.setCannedResponse('princípio da legalidade', 'Na Administração Pública, só se pode fazer o que a lei autoriza.');
    aiProvider.setCannedResponse('atos administrativos', 'Os atributos incluem presunção de legitimidade e autoexecutoriedade.');

    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    const root = {
      aiApp,
      attemptApp: {
        getActiveAttempt: vi.fn(async () => null),
      },
      ragApp: {
        searchHybridRag: vi.fn(async () => []),
      },
      repositories: {
        skill: skillRepo,
        conversation: convRepo,
      },
    } as unknown as StudyAppCompositionRoot;

    return { root, convRepo, aiApp };
  }

  it('persists messages, updates conversations list, and rehydrates them on a new store instance', async () => {
    const { root } = createTestHarness();
    const store1 = createSupportingFlowsStore(root);

    await store1.getState().sendAiMessage('O que é princípio da legalidade?');

    expect(store1.getState().activeConversationId).toBeTruthy();
    expect(store1.getState().conversations).toHaveLength(1);
    expect(store1.getState().chatMessages).toHaveLength(2);

    const savedConvId = store1.getState().activeConversationId!;

    // Simulate app reload with a brand-new store backed by the same repository
    const store2 = createSupportingFlowsStore(root);
    expect(store2.getState().conversations).toHaveLength(0);

    await store2.getState().loadConversations();

    expect(store2.getState().isLoadingConversations).toBe(false);
    expect(store2.getState().conversations).toHaveLength(1);
    expect(store2.getState().activeConversationId).toBe(savedConvId);
    expect(store2.getState().chatMessages).toHaveLength(2);
    expect(store2.getState().chatMessages[0].content).toContain('princípio da legalidade');
  });

  it('switches between saved conversations and resets state on startNewConversation()', async () => {
    const { root } = createTestHarness();
    const store = createSupportingFlowsStore(root);

    const conv1Id = await store.getState().startAiConversation('conv-1', 'Legalidade');
    await store.getState().sendAiMessage('Fale sobre princípio da legalidade.');

    store.getState().startNewConversation();
    expect(store.getState().activeConversationId).toBeNull();
    expect(store.getState().chatMessages).toHaveLength(0);

    const conv2Id = await store.getState().startAiConversation('conv-2', 'Atos');
    await store.getState().sendAiMessage('Quais são os atributos dos atos administrativos?');

    expect(store.getState().conversations).toHaveLength(2);
    expect(store.getState().activeConversationId).toBe(conv2Id);

    // Switch back to conv-1
    await store.getState().selectConversation(conv1Id);
    expect(store.getState().activeConversationId).toBe(conv1Id);
    expect(store.getState().chatMessages).toHaveLength(2);
    expect(store.getState().chatMessages[0].content).toContain('princípio da legalidade');
  });

  it('syncs stagedOperations after sendAiMessage with tool calling and resolves approved/rejected', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-store-26');
    let callCount = 0;
    const toolCallingProvider = {
      generateResponse: vi.fn(async () => 'fallback'),
      generateWithTools: vi.fn(async () => {
        callCount += 1;
        if (callCount === 1) {
          return {
            text: '',
            toolCalls: [
              {
                callId: 'tc-1',
                name: 'create_draft_question',
                args: {
                  summary: 'Questão gerada via tool calling',
                  statement: 'O que caracteriza a supremacia do interesse público?',
                  kind: 'open_ended',
                  difficulty: 'medium',
                },
              },
              {
                callId: 'tc-2',
                name: 'create_draft_simulation',
                args: {
                  summary: 'Simulado gerado via tool calling',
                  title: 'Simulado de Direito Administrativo',
                  mode: 'criteria',
                  questionCount: 5,
                  timeLimitMinutes: 20,
                },
              },
            ],
          };
        }
        return {
          text: 'Criei duas propostas em staging para sua aprovação.',
          toolCalls: [],
        };
      }),
    };

    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, toolCallingProvider, clock);
    const root = {
      aiApp,
      attemptApp: {
        getActiveAttempt: vi.fn(async () => null),
      },
      ragApp: {
        searchHybridRag: vi.fn(async () => []),
      },
      repositories: {
        skill: skillRepo,
        conversation: convRepo,
      },
    } as unknown as StudyAppCompositionRoot;

    const store = createSupportingFlowsStore(root);
    await store.getState().sendAiMessage('Crie uma questão e um simulado de Direito Administrativo.');

    expect(store.getState().stagedOperations).toHaveLength(2);
    expect(store.getState().stagedOperations.every((op) => op.status === 'pending_review')).toBe(true);

    const [firstOp, secondOp] = store.getState().stagedOperations;

    const approved = await store.getState().resolveStagedOperation(firstOp.operationId, 'approved');
    expect(approved?.operationId).toBe(firstOp.operationId);
    expect(approved?.status).toBe('approved');
    expect(
      store.getState().stagedOperations.find((op) => op.operationId === firstOp.operationId)?.status,
    ).toBe('approved');

    const rejected = await store.getState().resolveStagedOperation(secondOp.operationId, 'rejected');
    expect(rejected?.operationId).toBe(secondOp.operationId);
    expect(rejected?.status).toBe('rejected');
    expect(
      store.getState().stagedOperations.find((op) => op.operationId === secondOp.operationId)?.status,
    ).toBe('rejected');
  });
});
