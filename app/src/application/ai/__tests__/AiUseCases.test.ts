import { describe, expect, it, vi } from 'vitest';
import {
  AiProviderGenerateOptions,
  AiProviderResponse,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  FakeAiProvider,
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { AiApplicationService, BUILTIN_SKILLS_SEED, CANONICAL_AI_TOOLS } from '../AiUseCases';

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

describe('AiApplicationService — Agnostic Tool Calling & Question Staging (Issue #26)', () => {
  it('orchestrates read tool + create_draft_question + create_draft_simulation via generateWithTools and stages without direct mutation (AI-05)', async () => {
    const generateWithTools = vi
      .fn<(prompt: string, options?: AiProviderGenerateOptions) => Promise<AiProviderResponse>>()
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [{ callId: 'c1', name: 'get_performance', args: {} }],
      })
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [
          {
            callId: 'c2',
            name: 'create_draft_question',
            args: {
              id: 'q-ai-26',
              summary: 'Questão sobre controle difuso',
              statement: 'Qual órgão pode exercer o controle difuso de constitucionalidade?',
              kind: 'single_choice',
              difficulty: 'medium',
              options: [
                { id: 'A', text: 'Qualquer juiz ou tribunal' },
                { id: 'B', text: 'Apenas o STF' },
              ],
              correctOptionId: 'A',
              explanation: 'No Brasil, o controle difuso é aberto a qualquer órgão jurisdicional.',
            },
          },
          {
            callId: 'c3',
            name: 'create_draft_simulation',
            args: {
              id: 'sim-ai-26',
              summary: 'Simulado de revisão de Constitucional',
              title: 'Simulado IA - Controle',
              mode: 'criteria',
              criteria: { nodeRefIds: ['disc-1'], count: 5 },
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [],
      });

    const provider: IAiProviderPort = {
      generateResponse: async () => 'fallback',
      generateWithTools,
    };

    const root = createTestingCompositionRoot({
      deviceId: 'dev-issue-26-loop',
      aiProvider: provider,
    });

    const disc = await root.knowledgeApp.createDiscipline({ name: 'Direito Constitucional' });
    await root.aiApp.startConversation('conv-26-loop', 'Sessão Tool Calling');

    const result = await root.aiApp.sendMessage({
      conversationId: 'conv-26-loop',
      userMessage: 'Analise meu desempenho e gere uma questão e um simulado de revisão.',
    });

    expect(generateWithTools).toHaveBeenCalledTimes(3);
    expect(result.stagedOperations).toHaveLength(2);
    expect(result.stagedOperations.map((op) => op.kind)).toEqual([
      'create_draft_question',
      'create_draft_simulation',
    ]);
    // Synthesized reply because final text was empty after staging
    expect(result.assistantReply).toContain('aprovação explícita');

    // Before approval, question must NOT exist in BC-01
    expect(await root.repositories.question.findById('q-ai-26')).toBeNull();

    // Approve staged question -> materializes in BC-01 with originKind: 'ai_staged' and fallback discipline
    const questionOp = result.stagedOperations[0];
    await root.aiApp.resolveStagedOperation('conv-26-loop', questionOp.operationId, 'approved');

    const materialized = await root.repositories.question.findById('q-ai-26');
    expect(materialized).not.toBeNull();
    expect(materialized?.originKind).toBe('ai_staged');
    expect(materialized?.classifications[0]?.disciplineId).toBe(disc.id);
    expect(materialized?.status).toBe('ACTIVE');
  });

  it('materializes create_draft_question as draft (isDraft: true) when no disciplines exist', async () => {
    const provider: IAiProviderPort = {
      generateResponse: async () => 'fallback',
      generateWithTools: vi
        .fn()
        .mockResolvedValueOnce({
          text: '',
          toolCalls: [
            {
              callId: 'c-nodisc',
              name: 'create_draft_question',
              args: {
                id: 'q-ai-nodisc',
                statement: 'Defina o princípio da legalidade.',
                kind: 'open_ended',
                difficulty: 'easy',
                referenceAnswer: 'Ninguém será obrigado a fazer ou deixar de fazer algo senão em virtude de lei.',
                expectedKeywords: ['lei', 'legalidade'],
              },
            },
          ],
        })
        .mockResolvedValueOnce({ text: 'Rascunho criado.', toolCalls: [] }),
    };

    const root = createTestingCompositionRoot({
      deviceId: 'dev-issue-26-nodisc',
      aiProvider: provider,
    });
    await root.aiApp.startConversation('conv-26-nodisc', 'Sem disciplinas');

    const res = await root.aiApp.sendMessage({
      conversationId: 'conv-26-nodisc',
      userMessage: 'Crie uma questão aberta.',
    });
    expect(res.stagedOperations).toHaveLength(1);

    await root.aiApp.resolveStagedOperation(
      'conv-26-nodisc',
      res.stagedOperations[0].operationId,
      'approved',
    );
    const created = await root.repositories.question.findById('q-ai-nodisc');
    expect(created).not.toBeNull();
    expect(created?.originKind).toBe('ai_staged');
    expect(created?.status).toBe('DRAFT');
  });

  it('blocks unauthorized tool calls with AI-06 invariant violation', async () => {
    const provider: IAiProviderPort = {
      generateResponse: async () => 'fallback',
      generateWithTools: vi.fn().mockResolvedValueOnce({
        text: '',
        toolCalls: [{ callId: 'c-bad', name: 'drop_all_tables', args: {} }],
      }),
    };

    const root = createTestingCompositionRoot({
      deviceId: 'dev-issue-26-ai06',
      aiProvider: provider,
    });
    await root.aiApp.startConversation('conv-26-ai06', 'Bloqueio AI-06');

    await expect(
      root.aiApp.sendMessage({
        conversationId: 'conv-26-ai06',
        userMessage: 'Apague tudo',
      }),
    ).rejects.toThrow(/AI-06/);
  });

  it('removes search_questions from toolDeclarations and blocks it if called while spoilerProtectionActive is true (AI-03)', async () => {
    const generateWithTools = vi
      .fn<(prompt: string, options?: AiProviderGenerateOptions) => Promise<AiProviderResponse>>()
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [{ callId: 'c-spoiler', name: 'search_questions', args: {} }],
      });

    const provider: IAiProviderPort = {
      generateResponse: async () => 'fallback',
      generateWithTools,
    };

    const root = createTestingCompositionRoot({
      deviceId: 'dev-issue-26-ai03',
      aiProvider: provider,
    });
    await root.aiApp.startConversation('conv-26-ai03', 'Anti-Spoiler AI-03');

    await expect(
      root.aiApp.sendMessage({
        conversationId: 'conv-26-ai03',
        userMessage: 'Qual a resposta?',
        attemptContext: {
          hasActiveAttempt: true,
          activeAttemptQuestionIds: ['q-active-1'],
          requestedQuestionId: 'q-active-1',
          statement: 'Enunciado ativo',
          officialAnswerExplanation: 'Gabarito secreto',
        },
      }),
    ).rejects.toThrow(/AI-03/);

    const passedOptions = generateWithTools.mock.calls[0]?.[1];
    const declaredNames = (passedOptions?.toolDeclarations ?? []).map((t) => t.name);
    expect(declaredNames).not.toContain('search_questions');
    expect(declaredNames).not.toContain('get_question');
  });

  it('links each staged operation messageId to the exact assistant message created in that turn across multiple turns', async () => {
    const generateWithTools = vi
      .fn<(prompt: string, options?: AiProviderGenerateOptions) => Promise<AiProviderResponse>>()
      // Turno 1: gera 1 rascunho de questão + resposta
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [
          {
            callId: 'c-turn-1',
            name: 'create_draft_question',
            args: {
              id: 'q-turn-1',
              statement: 'Questão do primeiro turno',
              kind: 'open_ended',
              difficulty: 'easy',
              referenceAnswer: 'Resposta 1',
            },
          },
        ],
      })
      .mockResolvedValueOnce({ text: 'Aqui está a questão do turno 1.', toolCalls: [] })
      // Turno 2: gera 1 rascunho de simulado + resposta
      .mockResolvedValueOnce({
        text: '',
        toolCalls: [
          {
            callId: 'c-turn-2',
            name: 'create_draft_simulation',
            args: {
              id: 'sim-turn-2',
              title: 'Simulado do segundo turno',
              mode: 'criteria',
            },
          },
        ],
      })
      .mockResolvedValueOnce({ text: 'Aqui está o simulado do turno 2.', toolCalls: [] });

    const provider: IAiProviderPort = {
      generateResponse: async () => 'fallback',
      generateWithTools,
    };

    const root = createTestingCompositionRoot({
      deviceId: 'dev-staged-message-link',
      aiProvider: provider,
    });
    await root.aiApp.startConversation('conv-staged-msg-link', 'Vínculo por mensagem');

    const res1 = await root.aiApp.sendMessage({
      conversationId: 'conv-staged-msg-link',
      userMessage: 'Gere uma questão.',
    });
    const res2 = await root.aiApp.sendMessage({
      conversationId: 'conv-staged-msg-link',
      userMessage: 'Agora gere um simulado.',
    });

    const conv = await root.aiApp.getConversation('conv-staged-msg-link');
    expect(conv).not.toBeNull();
    const assistantMessages = conv!.messages.filter((m) => m.role === 'assistant');
    expect(assistantMessages).toHaveLength(2);
    expect(assistantMessages[0].id).not.toBe(assistantMessages[1].id);

    expect(res1.stagedOperations).toHaveLength(1);
    expect(res2.stagedOperations).toHaveLength(1);
    expect(conv!.stagedOperations).toHaveLength(2);
    expect(conv!.stagedOperations[0].messageId).toBe(assistantMessages[0].id);
    expect(conv!.stagedOperations[1].messageId).toBe(assistantMessages[1].id);
  });

  it('declares complete provider-agnostic schemas for multiple_choice, true_false, open_ended and criteria simulations (#26)', () => {
    const questionTool = CANONICAL_AI_TOOLS.find((t) => t.name === 'create_draft_question');
    const simTool = CANONICAL_AI_TOOLS.find((t) => t.name === 'create_draft_simulation');

    const qProps = questionTool?.parametersSchema.properties as Record<string, unknown>;
    const simProps = simTool?.parametersSchema.properties as Record<string, unknown>;

    expect(qProps).toHaveProperty('correctOptionIds');
    expect(qProps).toHaveProperty('trueFalseValue');
    expect(qProps).toHaveProperty('items');
    expect(qProps).toHaveProperty('expectedKeywords');
    expect(qProps).toHaveProperty('subtopicId');
    expect(qProps).toHaveProperty('tags');
    expect(simProps).toHaveProperty('criteria');
  });

  it('keeps staged operation as pending_review when materialization callback fails (#26)', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-stage-fail');
    const aiProvider = new FakeAiProvider();
    const failingApprover = vi.fn(async () => {
      throw new Error('Disciplina inválida');
    });

    const aiApp = new AiApplicationService(
      uow,
      skillRepo,
      convRepo,
      aiProvider,
      clock,
      failingApprover,
    );

    await aiApp.startConversation('conv-fail', 'Falha na materialização');
    await aiApp.generateQuestionDraft({
      conversationId: 'conv-fail',
      operationId: 'op-fail-1',
      summary: 'Questão com disciplina inválida',
      questionDataJson: JSON.stringify({
        statement: 'Enunciado teste',
        kind: 'open_ended',
        difficulty: 'medium',
      }),
    });

    await expect(
      aiApp.resolveStagedOperation('conv-fail', 'op-fail-1', 'approved'),
    ).rejects.toThrow('Disciplina inválida');

    expect(failingApprover).toHaveBeenCalledTimes(1);
    const conv = await convRepo.findById('conv-fail');
    expect(conv?.stagedOperations[0].status).toBe('pending_review');
    expect(conv?.stagedOperations[0].resolvedAt).toBeNull();
  });

  it('throws AI-05 and skips onApproveStagedOperation when operation was already resolved (#26)', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-stage-idempotent');
    const aiProvider = new FakeAiProvider();
    const approverSpy = vi.fn(async () => undefined);

    const aiApp = new AiApplicationService(
      uow,
      skillRepo,
      convRepo,
      aiProvider,
      clock,
      approverSpy,
    );

    await aiApp.startConversation('conv-idem', 'Idempotência de aprovação');
    await aiApp.generateQuestionDraft({
      conversationId: 'conv-idem',
      operationId: 'op-idem-1',
      summary: 'Questão única',
      questionDataJson: JSON.stringify({
        statement: 'Enunciado teste',
        kind: 'open_ended',
        difficulty: 'easy',
      }),
    });

    await aiApp.resolveStagedOperation('conv-idem', 'op-idem-1', 'approved');
    expect(approverSpy).toHaveBeenCalledTimes(1);

    await expect(
      aiApp.resolveStagedOperation('conv-idem', 'op-idem-1', 'approved'),
    ).rejects.toThrow(/AI-05/);
    expect(approverSpy).toHaveBeenCalledTimes(1);
  });
});

describe('AiApplicationService — Material Discovery & Reading Catalog (Issue #33)', () => {
  it('declares list_materials and read_pdf in CANONICAL_AI_TOOLS with expected schemas', () => {
    const listMaterials = CANONICAL_AI_TOOLS.find((t) => t.name === 'list_materials');
    expect(listMaterials).toBeDefined();
    expect(listMaterials?.parametersSchema.properties).toMatchObject({
      query: { type: 'string' },
      format: { type: 'string' },
      limit: { type: 'integer' },
    });

    const readPdf = CANONICAL_AI_TOOLS.find((t) => t.name === 'read_pdf');
    expect(readPdf).toBeDefined();
    expect(readPdf?.parametersSchema.properties).toMatchObject({
      materialId: { type: 'string' },
      titleQuery: { type: 'string' },
      sectionPath: { type: 'string' },
      chunkOffset: { type: 'integer' },
      limit: { type: 'integer' },
    });
  });

  it('includes list_materials, read_pdf and search_documents in explicador-rag builtin skill', () => {
    const ragSkill = BUILTIN_SKILLS_SEED.find((s) => s.slug === 'explicador-rag');
    expect(ragSkill).toBeDefined();
    expect(ragSkill?.manifest.allowedTools).toEqual([
      'list_materials',
      'read_pdf',
      'search_documents',
    ]);
  });
});

describe('AiApplicationService — ensureBuiltinSkills short-circuit & migration (Issues #35 & #44)', () => {
  it('short-circuits without calling uow.execute when all builtin skills already exist and match seed', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-issue-35');
    const aiProvider = new FakeAiProvider();
    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    // First call seeds inside uow.execute
    const seeded = await aiApp.ensureBuiltinSkills();
    expect(seeded.length).toBeGreaterThanOrEqual(BUILTIN_SKILLS_SEED.length);

    const executeSpy = vi.spyOn(uow, 'execute');

    // Second call must read-only short-circuit without opening a write transaction
    const again = await aiApp.ensureBuiltinSkills();
    expect(again).toHaveLength(seeded.length);
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it('updates outdated builtin skill manifest while preserving enabled state', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-issue-35-mig');
    const aiProvider = new FakeAiProvider();
    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    await aiApp.ensureBuiltinSkills();
    const targetSeed = BUILTIN_SKILLS_SEED.find((s) => s.slug === 'gerador-questoes')!;
    const existing = await skillRepo.findBySlug('gerador-questoes');
    expect(existing).not.toBeNull();

    // Disable it and downgrade its prompt template to simulate an older DB seed
    await aiApp.toggleSkillEnabled(existing!.id, false);
    const downgraded = (await skillRepo.findBySlug('gerador-questoes'))!;
    (downgraded as unknown as { _manifest: typeof targetSeed.manifest })._manifest = {
      ...targetSeed.manifest,
      version: '0.9.0',
      systemPromptTemplate: 'Old prompt template',
    };
    await skillRepo.save(downgraded);

    const executeSpy = vi.spyOn(uow, 'execute');
    const migrated = await aiApp.ensureBuiltinSkills();
    expect(executeSpy).toHaveBeenCalledTimes(1);

    const updated = migrated.find((s) => s.slug === 'gerador-questoes')!;
    expect(updated.manifest.systemPromptTemplate).toBe(targetSeed.manifest.systemPromptTemplate);
    expect(updated.manifest.version).toBe(targetSeed.manifest.version);
    expect(updated.enabled).toBe(false);
  });
});
