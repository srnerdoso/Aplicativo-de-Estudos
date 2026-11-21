import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { AiApplicationService } from '../AiUseCases';

describe('AiApplicationService — Conversation History (Issue #23)', () => {
  function createHarness() {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-issue-23');
    const aiProvider = new FakeAiProvider();
    aiProvider.setCannedResponse('controle difuso', 'No controle difuso, qualquer juiz pode declarar inconstitucionalidade incidentalmente.');
    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
    return { aiApp, convRepo };
  }

  it('lists persisted conversations and retrieves a conversation by id with its messages', async () => {
    const { aiApp } = createHarness();

    await aiApp.startConversation('conv-hist-1', 'Direito Constitucional');
    await aiApp.sendMessage({
      conversationId: 'conv-hist-1',
      userMessage: 'Explique controle difuso.',
    });

    await aiApp.startConversation('conv-hist-2', 'Direito Administrativo');

    const listed = await aiApp.listConversations();
    expect(listed).toHaveLength(2);
    expect(listed.map((c) => c.id).sort()).toEqual(['conv-hist-1', 'conv-hist-2']);

    const fetched = await aiApp.getConversation('conv-hist-1');
    expect(fetched).not.toBeNull();
    expect(fetched?.title).toBe('Direito Constitucional');
    expect(fetched?.messages).toHaveLength(2);
    expect(fetched?.messages[0].role).toBe('user');
    expect(fetched?.messages[1].role).toBe('assistant');
  });

  it('returns null when getConversation is called with an unknown id', async () => {
    const { aiApp } = createHarness();
    const missing = await aiApp.getConversation('conv-does-not-exist');
    expect(missing).toBeNull();
  });
});
