import { describe, expect, it, vi } from 'vitest';
import {
  AiProviderGenerateOptions,
  AiProviderResponse,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import {
  AgentActivityStep,
  AiApplicationService,
  AiToolExecutorPort,
  formatToolActivityLabel,
} from '../AiUseCases';

function createHarness(
  generateWithTools: (
    prompt: string,
    options?: AiProviderGenerateOptions,
  ) => Promise<AiProviderResponse>,
  toolExecutor?: AiToolExecutorPort,
) {
  const bus = new InProcessEventBus();
  const skillRepo = new InMemorySkillRepository();
  const convRepo = new InMemoryConversationRepository();
  const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
  const clock = new HybridLogicalClock('dev-issue-32');
  const aiProvider: IAiProviderPort = {
    generateResponse: vi.fn(async () => 'fallback'),
    generateWithTools,
  };
  const aiApp = new AiApplicationService(
    uow,
    skillRepo,
    convRepo,
    aiProvider,
    clock,
    undefined,
    toolExecutor,
  );
  return { aiApp, convRepo, skillRepo };
}

describe('AgentActivityProgress (Issue #32)', () => {
  it('formats PT-BR labels for canonical tools including list_materials and read_pdf without leaking sensitive details', () => {
    expect(formatToolActivityLabel('list_materials', 'running')).toMatch(/materiais/i);
    expect(formatToolActivityLabel('list_materials', 'done')).toMatch(/materiais/i);
    expect(formatToolActivityLabel('read_pdf', 'running')).toMatch(/material|PDF/i);
    expect(formatToolActivityLabel('read_pdf', 'done')).toMatch(/material|PDF/i);
    expect(formatToolActivityLabel('search_documents', 'running')).toMatch(/materiais|documentos/i);
    expect(formatToolActivityLabel('search_questions', 'running')).toMatch(/questões/i);
    expect(formatToolActivityLabel('get_performance', 'running')).toMatch(/desempenho/i);
    expect(formatToolActivityLabel('create_draft_question', 'running')).toMatch(/rascunho/i);
    expect(formatToolActivityLabel('create_draft_simulation', 'running')).toMatch(/simulado/i);
    expect(formatToolActivityLabel('read_pdf', 'error')).toMatch(/erro|falha/i);
  });

  it('emits ordered running -> done steps across multi-turn tool loop (get_performance -> create_draft_simulation -> final reply)', async () => {
    let callCount = 0;
    const generateWithTools = vi.fn(async (): Promise<AiProviderResponse> => {
      callCount += 1;
      if (callCount === 1) {
        return {
          text: '',
          toolCalls: [
            { callId: 'c1', name: 'get_performance', args: { periodDays: 30 } },
            {
              callId: 'c2',
              name: 'create_draft_simulation',
              args: { title: 'Simulado de Revisão', mode: 'manual', questionIds: ['q-1'] },
            },
          ],
        };
      }
      return { text: 'Simulado proposto em rascunho com base no seu desempenho.', toolCalls: [] };
    });

    const toolExecutor: AiToolExecutorPort = vi.fn(async () => ({ weakPoints: ['Crase'] }));
    const { aiApp } = createHarness(generateWithTools, toolExecutor);

    await aiApp.startConversation('conv-act-1', 'Revisão');
    const emitted: AgentActivityStep[] = [];

    const result = await aiApp.sendMessage({
      conversationId: 'conv-act-1',
      userMessage: 'Monte um simulado focado nos meus pontos fracos.',
      onStep: (step) => emitted.push(step),
    });

    expect(result.assistantReply).toContain('Simulado proposto');
    expect(emitted.length).toBeGreaterThanOrEqual(8);

    // Iteration 0 thinking: running -> done
    const think0Running = emitted.find((s) => s.id === 'thinking-0' && s.status === 'running');
    const think0Done = emitted.find((s) => s.id === 'thinking-0' && s.status === 'done');
    expect(think0Running?.kind).toBe('thinking');
    expect(think0Running?.label).toBe('Analisando sua solicitação...');
    expect(think0Done?.status).toBe('done');

    // Tool 1: get_performance (tool_call) running -> done
    const perfRunning = emitted.find(
      (s) => s.toolName === 'get_performance' && s.status === 'running',
    );
    const perfDone = emitted.find((s) => s.toolName === 'get_performance' && s.status === 'done');
    expect(perfRunning?.kind).toBe('tool_call');
    expect(perfDone?.id).toBe(perfRunning?.id);

    // Tool 2: create_draft_simulation (staging) running -> done
    const simRunning = emitted.find(
      (s) => s.toolName === 'create_draft_simulation' && s.status === 'running',
    );
    const simDone = emitted.find(
      (s) => s.toolName === 'create_draft_simulation' && s.status === 'done',
    );
    expect(simRunning?.kind).toBe('staging');
    expect(simDone?.id).toBe(simRunning?.id);

    // Iteration 1 thinking: running -> done
    const think1Running = emitted.find((s) => s.id === 'thinking-1' && s.status === 'running');
    const think1Done = emitted.find((s) => s.id === 'thinking-1' && s.status === 'done');
    expect(think1Running?.kind).toBe('thinking');
    expect(think1Running?.label).toBe('Sintetizando resposta...');
    expect(think1Done?.status).toBe('done');

    // Order check
    expect(emitted.indexOf(think0Running!)).toBeLessThan(emitted.indexOf(think0Done!));
    expect(emitted.indexOf(think0Done!)).toBeLessThan(emitted.indexOf(perfRunning!));
    expect(emitted.indexOf(perfRunning!)).toBeLessThan(emitted.indexOf(perfDone!));
    expect(emitted.indexOf(perfDone!)).toBeLessThan(emitted.indexOf(simRunning!));
    expect(emitted.indexOf(simDone!)).toBeLessThan(emitted.indexOf(think1Running!));
  });

  it('emits status: error for the failing tool step before propagating the exception', async () => {
    const generateWithTools = vi.fn(async (): Promise<AiProviderResponse> => ({
      text: '',
      toolCalls: [{ callId: 'c-err', name: 'read_pdf', args: { materialId: 'mat-1' } }],
    }));

    const toolExecutor: AiToolExecutorPort = vi.fn(async () => {
      throw new Error('Disk read failed');
    });

    const { aiApp } = createHarness(generateWithTools, toolExecutor);
    await aiApp.startConversation('conv-act-err', 'Erro Tool');

    const emitted: AgentActivityStep[] = [];
    await expect(
      aiApp.sendMessage({
        conversationId: 'conv-act-err',
        userMessage: 'Leia o PDF.',
        onStep: (step) => emitted.push(step),
      }),
    ).rejects.toThrow('Disk read failed');

    const pdfRunning = emitted.find((s) => s.toolName === 'read_pdf' && s.status === 'running');
    const pdfError = emitted.find((s) => s.toolName === 'read_pdf' && s.status === 'error');
    expect(pdfRunning).toBeDefined();
    expect(pdfError).toBeDefined();
    expect(pdfError?.id).toBe(pdfRunning?.id);
  });

  it('never leaks correctOptionId, explanation, apiKey or raw tool arguments in emitted step labels (AI-03 / RN-07)', async () => {
    let callCount = 0;
    const generateWithTools = vi.fn(async (): Promise<AiProviderResponse> => {
      callCount += 1;
      if (callCount === 1) {
        return {
          text: '',
          toolCalls: [
            {
              callId: 'c-sec',
              name: 'create_draft_question',
              args: {
                statement: 'Qual a capital?',
                kind: 'single_choice',
                difficulty: 'easy',
                correctOptionId: 'SECRET_OPT_B',
                explanation: 'GABARITO_OFICIAL_SECRETO',
                apiKey: 'AIzaSySECRETKEY123456',
              },
            },
          ],
        };
      }
      return { text: 'Questão criada em rascunho.', toolCalls: [] };
    });

    const { aiApp } = createHarness(generateWithTools);
    await aiApp.startConversation('conv-act-sec', 'Segurança');

    const emitted: AgentActivityStep[] = [];
    await aiApp.sendMessage({
      conversationId: 'conv-act-sec',
      userMessage: 'Crie uma questão.',
      onStep: (step) => emitted.push(step),
    });

    const allLabels = emitted.map((s) => s.label).join(' | ');
    expect(allLabels).not.toContain('SECRET_OPT_B');
    expect(allLabels).not.toContain('GABARITO_OFICIAL_SECRETO');
    expect(allLabels).not.toContain('AIzaSySECRETKEY123456');
  });

  it('does not abort sendMessage or conversation persistence if onStep callback throws', async () => {
    const generateWithTools = vi.fn(async (): Promise<AiProviderResponse> => ({
      text: 'Resposta salva normalmente.',
      toolCalls: [],
    }));

    const { aiApp, convRepo } = createHarness(generateWithTools);
    await aiApp.startConversation('conv-act-safe', 'Safe Callback');

    const result = await aiApp.sendMessage({
      conversationId: 'conv-act-safe',
      userMessage: 'Olá',
      onStep: () => {
        throw new Error('UI observer crashed');
      },
    });

    expect(result.assistantReply).toBe('Resposta salva normalmente.');
    const saved = await convRepo.findById('conv-act-safe');
    expect(saved?.messages).toHaveLength(2);
    expect(saved?.messages[1].content).toBe('Resposta salva normalmente.');
  });
});
