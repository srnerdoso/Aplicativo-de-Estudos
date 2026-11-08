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

describe('BC-05 Use Cases UC-37..UC-46', () => {
  it('sends message through AntiSpoilerPolicy and saves conversation history (UC-37..UC-41)', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-ai');
    const aiProvider = new FakeAiProvider();
    aiProvider.setCannedResponse('mandado de segurança', 'Explicação pedagógica sem spoiler.');

    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    await aiApp.startConversation('conv-1', 'Dúvidas Constitucional');
    const response = await aiApp.sendMessage({
      conversationId: 'conv-1',
      userMessage: 'Qual o prazo decadencial do mandado de segurança?',
      attemptContext: {
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-active-1'],
        requestedQuestionId: 'q-active-1',
        statement: 'Qual o prazo decadencial do mandado de segurança?',
        officialAnswerExplanation: '120 dias',
      },
    });

    expect(response.spoilerProtectionActive).toBe(true);
    expect(response.assistantReply).toBe('Explicação pedagógica sem spoiler.');

    const conv = await convRepo.findById('conv-1');
    expect(conv?.messages).toHaveLength(2); // user + assistant
  });

  it('generates question draft staged for user confirmation (UC-42 / AI-05)', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-ai');
    const aiProvider = new FakeAiProvider();

    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);
    await aiApp.startConversation('conv-draft', 'Gerador de Questões');

    const staged = await aiApp.generateQuestionDraft({
      conversationId: 'conv-draft',
      operationId: 'stg-101',
      summary: 'Questão inédita sobre Controle Concentrado',
      questionDataJson: JSON.stringify({ statement: 'Texto da questão', options: [] }),
    });

    expect(staged.status).toBe('pending_review');

    await aiApp.resolveStagedOperation('conv-draft', 'stg-101', 'approved');
    const conv = await convRepo.findById('conv-draft');
    expect(conv?.stagedOperations[0].status).toBe('approved');
  });

  it('registers and validates custom skills (UC-45..UC-46)', async () => {
    const bus = new InProcessEventBus();
    const skillRepo = new InMemorySkillRepository();
    const convRepo = new InMemoryConversationRepository();
    const uow = new InMemoryUnitOfWork(bus, [skillRepo, convRepo]);
    const clock = new HybridLogicalClock('dev-ai');
    const aiProvider = new FakeAiProvider();

    const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

    const skill = await aiApp.registerSkill({
      id: 'sk-tutor-const',
      slug: 'tutor-constitucional',
      name: 'Tutor de Direito Constitucional',
      description: 'Especialista em jurisprudência do STF',
      manifest: {
        version: '1.0.0',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Você é um professor renomado de Constitucional',
        allowedTools: ['search_documents', 'get_question'],
      },
      isBuiltin: false,
    });

    expect(skill.name).toBe('Tutor de Direito Constitucional');
    const retrieved = await skillRepo.findBySlug('tutor-constitucional');
    expect(retrieved).not.toBeNull();
  });
});
