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

export interface RegisterSkillInput {
  id: string;
  slug: string;
  name: string;
  description: string;
  manifest: SkillManifest;
  isBuiltin?: boolean;
}

export class AiApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly skillRepo: ISkillRepository,
    private readonly convRepo: IConversationRepository,
    private readonly aiProvider: IAiProviderPort,
    private readonly clock: HybridLogicalClock,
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

  public async resolveStagedOperation(
    conversationId: string,
    operationId: string,
    decision: 'approved' | 'rejected',
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${conversationId} not found`,
        );
      }
      conv.resolveStagedOperation(operationId, decision);
      await this.convRepo.save(conv, txId);
    });
  }

  public async registerSkill(input: RegisterSkillInput): Promise<Skill> {
    return this.uow.execute(async (txId) => {
      const nowIso = new Date().toISOString();
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `hash-skill-${input.slug}`,
        nowIso,
      );

      const skill = Skill.create({
        id: input.id,
        slug: input.slug,
        name: input.name,
        description: input.description,
        manifest: input.manifest,
        isBuiltin: Boolean(input.isBuiltin),
        syncMetadata: meta,
      });

      await this.skillRepo.save(skill, txId);
      return skill;
    });
  }
}
