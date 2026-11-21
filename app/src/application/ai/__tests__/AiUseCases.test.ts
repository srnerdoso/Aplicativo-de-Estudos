import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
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

describe('AiApplicationService — Simulation Tool & Skill (Issue #25)', () => {
  it('seeds built-in skill gerador-simulados with create_draft_simulation allowed', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-issue-25-seed' });
    const skills = await root.aiApp.ensureBuiltinSkills();

    const simSkill = skills.find((s) => s.slug === 'gerador-simulados');
    expect(simSkill).toBeDefined();
    expect(simSkill?.isBuiltin).toBe(true);
    expect(simSkill?.manifest.allowedTools).toEqual([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
    ]);
  });

  it('materializes simulation in BC-02 only after explicit user approval of create_draft_simulation StagedOperation (AI-05)', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-issue-25-stage' });

    const disc = await root.knowledgeApp.createDiscipline({
      name: 'Direito Constitucional',
    });
    const q1 = await root.questionApp.createPublishedQuestion!({
      statement: 'Qual o prazo do mandado de segurança?',
      kind: 'multiple_choice',
      difficulty: 'medium',
      options: [
        { id: 'A', text: '120 dias' },
        { id: 'B', text: '60 dias' },
      ],
      correctOptionIds: ['A'],
      classifications: [{ disciplineId: disc.id }],
    });

    await root.aiApp.startConversation('conv-sim-25', 'Montar simulado');

    const staged = await root.aiApp.generateSimulationDraft({
      conversationId: 'conv-sim-25',
      operationId: 'op-sim-25',
      summary: 'Simulado focado em Direito Constitucional',
      simulationDataJson: JSON.stringify({
        id: 'sim-ai-25',
        title: 'Simulado IA Constitucional',
        description: 'Gerado via staging AI-05',
        mode: 'manual',
        questionIds: [q1.id],
        timeLimitSeconds: 1800,
      }),
    });

    expect(staged.kind).toBe('create_draft_simulation');
    expect(staged.status).toBe('pending_review');

    // Before approval, no simulation exists in BC-02
    expect(await root.simulationApp.getSimulation('sim-ai-25')).toBeNull();

    // Rejecting a separate draft must not create any simulation
    await root.aiApp.generateSimulationDraft({
      conversationId: 'conv-sim-25',
      operationId: 'op-sim-25-rej',
      summary: 'Simulado rejeitado',
      simulationDataJson: JSON.stringify({
        id: 'sim-ai-25-rej',
        title: 'Simulado Rejeitado',
        mode: 'manual',
        questionIds: [q1.id],
      }),
    });
    await root.aiApp.resolveStagedOperation('conv-sim-25', 'op-sim-25-rej', 'rejected');
    expect(await root.simulationApp.getSimulation('sim-ai-25-rej')).toBeNull();

    // Approving op-sim-25 materializes the simulation in BC-02
    await root.aiApp.resolveStagedOperation('conv-sim-25', 'op-sim-25', 'approved');
    const created = await root.simulationApp.getSimulation('sim-ai-25');
    expect(created).not.toBeNull();
    expect(created?.title).toBe('Simulado IA Constitucional');
    expect(created?.questionIds).toEqual([q1.id]);
    expect(created?.timeLimitSeconds).toBe(1800);
  });
});
