import { describe, expect, it, vi } from 'vitest';
import {
  AiToolDeclaration,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { AiApplicationService, BUILTIN_SKILLS_SEED } from '../AiUseCases';

function createHarness(generateWithToolsImpl: NonNullable<IAiProviderPort['generateWithTools']>) {
  const eventBus = new InProcessEventBus();
  const skillRepo = new InMemorySkillRepository();
  const convRepo = new InMemoryConversationRepository();
  const uow = new InMemoryUnitOfWork(eventBus, [skillRepo, convRepo]);
  const clock = new HybridLogicalClock('device-test');
  const aiProvider: IAiProviderPort = {
    generateResponse: vi.fn(async () => 'fallback'),
    generateWithTools: vi.fn(generateWithToolsImpl),
  };
  const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
  return { aiApp, skillRepo, convRepo, aiProvider };
}

describe('MultiSkillComposition in AiApplicationService', () => {
  it('only exposes tools and prompt of enabled skills when gerador-questoes is disabled', async () => {
    let capturedToolDecls: ReadonlyArray<AiToolDeclaration> = [];
    let capturedSystemInstruction = '';

    const { aiApp } = createHarness(async (_prompt, ctx) => {
      capturedToolDecls = ctx?.toolDeclarations ?? [];
      capturedSystemInstruction = ctx?.systemInstruction ?? '';
      return { text: 'Ok, vou montar um simulado.', toolCalls: [] };
    });

    await aiApp.ensureBuiltinSkills();
    // Disable all except gerador-simulados
    for (const seed of BUILTIN_SKILLS_SEED) {
      if (seed.slug !== 'gerador-simulados') {
        await aiApp.toggleSkillEnabled(seed.id, false);
      }
    }

    await aiApp.startConversation('conv-1', 'Teste');
    await aiApp.sendMessage({
      conversationId: 'conv-1',
      userMessage: 'Monte um simulado',
    });

    const toolNames = capturedToolDecls.map((d) => d.name);
    expect(toolNames).toEqual([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
    ]);
    expect(capturedSystemInstruction).toContain('gerador-simulados');
    expect(capturedSystemInstruction).not.toContain('gerador-questoes');
  });

  it('throws AI-06 if model calls create_draft_question or create_draft_simulation with newQuestions when gerador-questoes is disabled', async () => {
    const { aiApp: aiApp1 } = createHarness(async () => ({
      text: '',
      toolCalls: [
        {
          callId: 'c1',
          name: 'create_draft_question',
          args: { statement: 'Q1', kind: 'single_choice', difficulty: 'easy' },
        },
      ],
    }));

    await aiApp1.ensureBuiltinSkills();
    for (const seed of BUILTIN_SKILLS_SEED) {
      if (seed.slug !== 'gerador-simulados') {
        await aiApp1.toggleSkillEnabled(seed.id, false);
      }
    }
    await aiApp1.startConversation('conv-1', 'Teste');

    await expect(
      aiApp1.sendMessage({ conversationId: 'conv-1', userMessage: 'Crie questão' }),
    ).rejects.toThrowError(InvariantViolationException);

    const { aiApp: aiApp2 } = createHarness(async () => ({
      text: '',
      toolCalls: [
        {
          callId: 'c2',
          name: 'create_draft_simulation',
          args: {
            title: 'Simulado Misto',
            newQuestions: [{ statement: 'Q1', kind: 'single_choice', difficulty: 'easy' }],
          },
        },
      ],
    }));

    await aiApp2.ensureBuiltinSkills();
    for (const seed of BUILTIN_SKILLS_SEED) {
      if (seed.slug !== 'gerador-simulados') {
        await aiApp2.toggleSkillEnabled(seed.id, false);
      }
    }
    await aiApp2.startConversation('conv-2', 'Teste 2');

    try {
      await aiApp2.sendMessage({ conversationId: 'conv-2', userMessage: 'Crie simulado com questões novas' });
      expect.fail('Expected AI-06 violation');
    } catch (err) {
      expect(err).toBeInstanceOf(InvariantViolationException);
      expect((err as InvariantViolationException).code).toBe('INVARIANT_AI-06_VIOLATION');
    }
  });

  it('composes gerador-simulados + gerador-questoes and stages create_draft_simulation with newQuestions', async () => {
    let capturedToolDecls: ReadonlyArray<AiToolDeclaration> = [];
    let callCount = 0;

    const { aiApp } = createHarness(async (_prompt, ctx) => {
      capturedToolDecls = ctx?.toolDeclarations ?? [];
      callCount += 1;
      if (callCount === 1) {
        return {
          text: '',
          toolCalls: [
            {
              callId: 'c-sim-1',
              name: 'create_draft_simulation',
              args: {
                title: 'Simulado Constitucional + Inéditas',
                questionIds: ['q-existing-1'],
                newQuestions: [
                  {
                    statement: 'Qual o fundamento da República?',
                    kind: 'single_choice',
                    difficulty: 'medium',
                    options: [
                      { id: 'a', text: 'Soberania' },
                      { id: 'b', text: 'Monarquia' },
                    ],
                    correctOptionId: 'a',
                  },
                ],
              },
            },
          ],
        };
      }
      return { text: 'Simulado com questões inéditas preparado em staging!', toolCalls: [] };
    });

    await aiApp.ensureBuiltinSkills();
    for (const seed of BUILTIN_SKILLS_SEED) {
      if (seed.slug !== 'gerador-simulados' && seed.slug !== 'gerador-questoes') {
        await aiApp.toggleSkillEnabled(seed.id, false);
      }
    }
    await aiApp.startConversation('conv-combo', 'Combo');

    const result = await aiApp.sendMessage({
      conversationId: 'conv-combo',
      userMessage: 'Monte simulado com questões inéditas',
    });

    const toolNames = capturedToolDecls.map((d) => d.name);
    expect(toolNames).toContain('create_draft_simulation');
    expect(toolNames).toContain('create_draft_question');
    expect(toolNames).toContain('search_documents');
    expect(toolNames).toContain('get_performance');
    expect(toolNames).toContain('search_questions');

    expect(result.stagedOperations).toHaveLength(1);
    expect(result.stagedOperations[0].kind).toBe('create_draft_simulation');
    expect(result.stagedOperations[0].status).toBe('pending_review');
    const parsed = JSON.parse(result.stagedOperations[0].payloadJson);
    expect(parsed.newQuestions).toHaveLength(1);
    expect(parsed.newQuestions[0].statement).toBe('Qual o fundamento da República?');
  });

  it('preserves single responsibility in BUILTIN_SKILLS_SEED for gerador-simulados and gerador-questoes', () => {
    const simSeed = BUILTIN_SKILLS_SEED.find((s) => s.slug === 'gerador-simulados');
    const qSeed = BUILTIN_SKILLS_SEED.find((s) => s.slug === 'gerador-questoes');

    expect(simSeed?.manifest.allowedTools).toEqual([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
    ]);
    expect(qSeed?.manifest.allowedTools).toEqual([
      'search_documents',
      'search_questions',
      'create_draft_question',
    ]);
  });

  it('blocks search_questions when AntiSpoilerPolicy is active even with both skills enabled', async () => {
    let capturedToolDecls: ReadonlyArray<AiToolDeclaration> = [];

    const { aiApp } = createHarness(async (_prompt, ctx) => {
      capturedToolDecls = ctx?.toolDeclarations ?? [];
      return { text: 'Explicação conceitual sem spoiler.', toolCalls: [] };
    });

    await aiApp.ensureBuiltinSkills();
    await aiApp.startConversation('conv-spoiler', 'Prova');

    const result = await aiApp.sendMessage({
      conversationId: 'conv-spoiler',
      userMessage: 'Me ajuda nessa questão?',
      attemptContext: {
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-10'],
        requestedQuestionId: 'q-10',
        statement: 'Enunciado da questão 10',
        officialAnswerExplanation: 'Resposta A',
      },
    });

    expect(result.spoilerProtectionActive).toBe(true);
    const toolNames = capturedToolDecls.map((d) => d.name);
    expect(toolNames).not.toContain('search_questions');
    expect(toolNames).not.toContain('get_question');
  });
});
