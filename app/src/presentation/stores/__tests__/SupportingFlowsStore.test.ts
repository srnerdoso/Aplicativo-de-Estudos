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
});
