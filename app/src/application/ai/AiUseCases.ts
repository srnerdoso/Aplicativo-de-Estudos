import {
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
} from '../../domain/ai/IAiRepositories';
import {
  AntiSpoilerPolicy,
  ChatMessage,
  Conversation,
  Skill,
  SkillManifest,
  StagedOperation,
} from '../../domain/ai/AiDomainModels';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../domain/shared/DomainException';

export interface SendMessageInput {
  conversationId: string;
  userMessage: string;
  modelId?: string;
  ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
  attemptContext?: {
    hasActiveAttempt: boolean;
    activeAttemptQuestionIds: ReadonlyArray<string>;
    requestedQuestionId?: string | null;
    statement: string;
    officialAnswerExplanation?: string | null;
  };
}

export interface SendMessageResult {
  assistantReply: string;
  spoilerProtectionActive: boolean;
}

export interface GenerateDraftInput {
  conversationId: string;
  operationId: string;
  summary: string;
  questionDataJson: string;
}

export interface GenerateSimulationDraftInput {
  conversationId: string;
  operationId: string;
  summary: string;
  simulationDataJson: string;
}

export type OnApproveStagedOperationPort = (operation: StagedOperation) => Promise<void>;

export interface RegisterSkillInput {
  id: string;
  slug: string;
  name: string;
  description: string;
  manifest: SkillManifest;
  isBuiltin?: boolean;
  enabled?: boolean;
}

export const BUILTIN_SKILLS_SEED: ReadonlyArray<Omit<RegisterSkillInput, 'isBuiltin'>> = [
  {
    id: 'skill-builtin-tutor-socratico',
    slug: 'tutor-socratico',
    name: 'Tutor Socrático',
    description:
      'Conduz o aluno por perguntas orientadoras e dicas progressivas sem revelar gabaritos durante simulados ativos.',
    manifest: {
      version: '1.0.0',
      targetAgent: 'tutor',
      systemPromptTemplate:
        'Atue como tutor socrático: faça perguntas curtas que estimulem o raciocínio do estudante e nunca entregue a alternativa correta enquanto houver simulado em andamento.',
      allowedTools: ['search_documents', 'get_question'],
    },
  },
  {
    id: 'skill-builtin-explicador-rag',
    slug: 'explicador-rag',
    name: 'Explicador com Fontes RAG',
    description:
      'Responde dúvidas conceituais fundamentando cada explicação em trechos citados dos materiais de estudo indexados localmente.',
    manifest: {
      version: '1.0.0',
      targetAgent: 'tutor',
      systemPromptTemplate:
        'Fundamente toda explicação nos materiais locais recuperados via RAG, citando o título do material e a seção correspondente sempre que disponível.',
      allowedTools: ['read_pdf', 'search_documents'],
    },
  },
  {
    id: 'skill-builtin-analista-pontos-fracos',
    slug: 'analista-pontos-fracos',
    name: 'Analista de Pontos Fracos',
    description:
      'Analisa o histórico de desempenho e sugere foco de revisão nos assuntos com maior taxa de erro e menor retenção.',
    manifest: {
      version: '1.0.0',
      targetAgent: 'performance_analyst',
      systemPromptTemplate:
        'Use os dados determinísticos de desempenho do aluno para priorizar lacunas de aprendizagem e propor ações objetivas de revisão.',
      allowedTools: ['get_performance', 'search_questions'],
    },
  },
  {
    id: 'skill-builtin-gerador-simulados',
    slug: 'gerador-simulados',
    name: 'Gerador de Simulados',
    description:
      'Propõe simulados personalizados em rascunho (staging) com base no histórico de desempenho e no banco de questões, exigindo aprovação explícita antes da criação.',
    manifest: {
      version: '1.0.0',
      targetAgent: 'performance_analyst',
      systemPromptTemplate:
        'Analise o desempenho do aluno e selecione questões relevantes para propor um simulado em staging via create_draft_simulation. Nunca crie o simulado diretamente sem aprovação explícita do usuário.',
      allowedTools: ['search_questions', 'get_performance', 'create_draft_simulation'],
    },
  },
];

export class AiApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly skillRepo: ISkillRepository,
    private readonly convRepo: IConversationRepository,
    private readonly aiProvider: IAiProviderPort,
    private readonly clock: HybridLogicalClock,
    private readonly onApproveStagedOperation?: OnApproveStagedOperationPort,
  ) {}

  public async startConversation(id: string, title: string): Promise<Conversation> {
    return this.uow.execute(async (txId) => {
      const nowIso = new Date().toISOString();
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `hash-conv-${id}`,
        nowIso,
      );
      const conv = Conversation.create(id, title, meta);
      await this.convRepo.save(conv, txId);
      return conv;
    });
  }

  public async listConversations(): Promise<Conversation[]> {
    return this.convRepo.listAll();
  }

  public async getConversation(conversationId: string): Promise<Conversation | null> {
    return this.convRepo.findById(conversationId);
  }

  public async sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
    let spoilerProtectionActive = false;
    let systemInstruction = 'Você é um assistente pedagógico especializado.';

    if (input.attemptContext) {
      const safeContext = AntiSpoilerPolicy.buildSafePromptContext(input.attemptContext);
      spoilerProtectionActive = safeContext.spoilerProtectionActive;
      systemInstruction = safeContext.systemInstruction;
    }

    const existingConv = await this.convRepo.findById(input.conversationId);
    const history = existingConv
      ? existingConv.messages
          .filter(
            (m): m is ChatMessage & { role: 'user' | 'assistant' } =>
              m.role === 'user' || m.role === 'assistant',
          )
          .slice(-12)
          .map((m) => ({ role: m.role, content: m.content }))
      : [];

    const aiReply = await this.aiProvider.generateResponse(input.userMessage, {
      systemInstruction,
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(history.length > 0 ? { history } : {}),
      ...(input.ragContext ? { ragContext: input.ragContext } : {}),
    });

    await this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(input.conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${input.conversationId} not found`,
        );
      }

      const now = new Date().toISOString();
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        content: input.userMessage,
        timestamp: now,
      };
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: aiReply,
        timestamp: new Date().toISOString(),
      };

      conv.addMessage(userMsg);
      conv.addMessage(assistantMsg);
      await this.convRepo.save(conv, txId);
    });

    return {
      assistantReply: aiReply,
      spoilerProtectionActive,
    };
  }

  public async generateQuestionDraft(input: GenerateDraftInput): Promise<StagedOperation> {
    return this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(input.conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${input.conversationId} not found`,
        );
      }

      conv.stageOperation({
        operationId: input.operationId,
        kind: 'create_draft_question',
        summary: input.summary,
        payloadJson: input.questionDataJson,
        createdAt: new Date().toISOString(),
      });

      await this.convRepo.save(conv, txId);
      const staged = conv.stagedOperations.find((op) => op.operationId === input.operationId);
      if (!staged) {
        throw new InvariantViolationException(
          'AI-05',
          `Failed to retrieve staged operation ${input.operationId}`,
        );
      }
      return staged;
    });
  }

  public async generateSimulationDraft(
    input: GenerateSimulationDraftInput,
  ): Promise<StagedOperation> {
    return this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(input.conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${input.conversationId} not found`,
        );
      }

      conv.stageOperation({
        operationId: input.operationId,
        kind: 'create_draft_simulation',
        summary: input.summary,
        payloadJson: input.simulationDataJson,
        createdAt: new Date().toISOString(),
      });

      await this.convRepo.save(conv, txId);
      const staged = conv.stagedOperations.find((op) => op.operationId === input.operationId);
      if (!staged) {
        throw new InvariantViolationException(
          'AI-05',
          `Failed to retrieve staged operation ${input.operationId}`,
        );
      }
      return staged;
    });
  }

  public async resolveStagedOperation(
    conversationId: string,
    operationId: string,
    decision: 'approved' | 'rejected',
  ): Promise<void> {
    const resolvedOperation = await this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${conversationId} not found`,
        );
      }
      conv.resolveStagedOperation(operationId, decision);
      await this.convRepo.save(conv, txId);
      return conv.stagedOperations.find((op) => op.operationId === operationId) ?? null;
    });

    if (decision === 'approved' && resolvedOperation && this.onApproveStagedOperation) {
      await this.onApproveStagedOperation(resolvedOperation);
    }
  }

  public async listSkills(): Promise<Skill[]> {
    return this.skillRepo.listAll();
  }

  public async ensureBuiltinSkills(): Promise<Skill[]> {
    return this.uow.execute(async (txId) => {
      for (const seed of BUILTIN_SKILLS_SEED) {
        const existing = await this.skillRepo.findBySlug(seed.slug, txId);
        if (existing) continue;

        const nowIso = new Date().toISOString();
        const meta = SyncMetadata.createInitial(
          this.clock.now().toString(),
          `hash-skill-${seed.slug}`,
          nowIso,
        );
        const skill = Skill.create({
          id: seed.id,
          slug: seed.slug,
          name: seed.name,
          description: seed.description,
          manifest: seed.manifest,
          isBuiltin: true,
          syncMetadata: meta,
          enabled: true,
        });
        await this.skillRepo.save(skill, txId);
      }

      return this.skillRepo.listAll(txId);
    });
  }

  public async toggleSkillEnabled(skillId: string, enabled: boolean): Promise<Skill> {
    return this.uow.execute(async (txId) => {
      const skill = await this.skillRepo.findById(skillId, txId);
      if (!skill) {
        throw new InvariantViolationException('AI-07', `Skill "${skillId}" não encontrada.`);
      }
      skill.setEnabled(enabled);
      await this.skillRepo.save(skill, txId);
      return skill;
    });
  }

  public async registerSkill(input: RegisterSkillInput): Promise<Skill> {
    return this.uow.execute(async (txId) => {
      const normalizedSlug = input.slug.trim().toLowerCase();
      if (!normalizedSlug) {
        throw new InvariantViolationException('AI-07', 'Skill slug cannot be empty');
      }

      const existingBySlug = await this.skillRepo.findBySlug(normalizedSlug, txId);
      if (existingBySlug) {
        throw new InvariantViolationException(
          'AI-07',
          `Já existe uma skill registrada com o slug "${normalizedSlug}".`,
        );
      }
      const allSkills = await this.skillRepo.listAll(txId);
      if (allSkills.some((s) => s.slug.trim().toLowerCase() === normalizedSlug)) {
        throw new InvariantViolationException(
          'AI-07',
          `Já existe uma skill registrada com o slug "${normalizedSlug}".`,
        );
      }

      const nowIso = new Date().toISOString();
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `hash-skill-${normalizedSlug}`,
        nowIso,
      );

      const skill = Skill.create({
        id: input.id,
        slug: normalizedSlug,
        name: input.name,
        description: input.description,
        manifest: input.manifest,
        isBuiltin: Boolean(input.isBuiltin),
        syncMetadata: meta,
        enabled: input.enabled ?? true,
      });

      await this.skillRepo.save(skill, txId);
      return skill;
    });
  }
}
