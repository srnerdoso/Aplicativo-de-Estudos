import {
  AiProviderKind,
  AiToolDeclaration,
  AiToolResult,
  AiToolTurn,
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
  OllamaInferenceOptions,
} from '../../domain/ai/IAiRepositories';
import {
  AiRequestCancelledError,
  AntiSpoilerPolicy,
  isAiRequestCancelledError,
  ChatMessage,
  Conversation,
  Skill,
  SkillCompositionPolicy,
  SkillManifest,
  SpecialistAgentRole,
  StagedOperation,
  ToolExecutionGuard,
} from '../../domain/ai/AiDomainModels';
import { ContextComposerService } from '../../domain/ai/ContextComposerService';
import { OrchestratorAgent } from './agents/OrchestratorAgent';
import { OpenAnswerGradingInput, OpenAnswerGradingResult } from './agents/SpecialistAgents';
import {
  DEFAULT_CONVERSATION_TITLE,
  deriveProvisionalTitle,
  sanitizeAiGeneratedTitle,
} from '../../domain/ai/ConversationTitleGenerator';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { InvariantViolationException } from '../../domain/shared/DomainException';

export type AgentActivityKind = 'rag_search' | 'thinking' | 'tool_call' | 'tool_result' | 'staging';
export type AgentActivityStatus = 'running' | 'done' | 'error';

export interface AgentActivityStep {
  readonly id: string;
  readonly kind: AgentActivityKind;
  readonly label: string;
  readonly toolName?: string;
  readonly status: AgentActivityStatus;
  readonly timestamp: string;
}

const TOOL_ACTIVITY_LABELS: Record<
  string,
  { running: string; done: string; error: string }
> = {
  search_questions: {
    running: 'Buscando questões no banco local...',
    done: 'Questões consultadas no banco local',
    error: 'Erro ao buscar questões no banco local',
  },
  get_question: {
    running: 'Consultando detalhes da questão...',
    done: 'Detalhes da questão consultados',
    error: 'Erro ao consultar detalhes da questão',
  },
  get_performance: {
    running: 'Analisando seu desempenho e pontos fracos...',
    done: 'Desempenho e pontos fracos analisados',
    error: 'Erro ao analisar desempenho',
  },
  list_materials: {
    running: 'Listando seus materiais de estudo...',
    done: 'Materiais de estudo listados',
    error: 'Erro ao listar materiais de estudo',
  },
  read_pdf: {
    running: 'Lendo conteúdo do material (PDF)...',
    done: 'Conteúdo do material (PDF) lido',
    error: 'Erro ao ler conteúdo do material (PDF)',
  },
  search_documents: {
    running: 'Pesquisando trechos nos materiais locais...',
    done: 'Trechos relevantes encontrados nos materiais',
    error: 'Erro ao pesquisar nos materiais locais',
  },
  create_draft_question: {
    running: 'Preparando rascunho de questão...',
    done: 'Rascunho de questão preparado para revisão',
    error: 'Erro ao preparar rascunho de questão',
  },
  create_draft_simulation: {
    running: 'Preparando rascunho de simulado...',
    done: 'Rascunho de simulado preparado para revisão',
    error: 'Erro ao preparar rascunho de simulado',
  },
};

export function formatToolActivityLabel(
  toolName: string,
  phase: 'running' | 'done' | 'error',
): string {
  const entry = TOOL_ACTIVITY_LABELS[toolName];
  if (entry) {
    return entry[phase];
  }
  if (phase === 'running') {
    return `Executando ferramenta ${toolName}...`;
  }
  if (phase === 'done') {
    return `Ferramenta ${toolName} concluída`;
  }
  return `Erro ao executar ferramenta ${toolName}`;
}

function emitActivityStep(
  onStep: ((step: AgentActivityStep) => void) | undefined,
  step: Omit<AgentActivityStep, 'timestamp'>,
): void {
  if (!onStep) return;
  try {
    onStep({
      ...step,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Observer errors must never abort AI execution or conversation persistence.
  }
}

export interface SendMessageInput {
  conversationId: string;
  userMessage: string;
  modelId?: string;
  provider?: 'gemini' | 'ollama';
  ollamaBaseUrl?: string;
  fallbackToOllamaOnQuota?: boolean;
  ollamaFallbackModel?: string;
  ollamaOptions?: OllamaInferenceOptions;
  skillIds?: ReadonlyArray<string>;
  ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
  attemptContext?: {
    hasActiveAttempt: boolean;
    activeAttemptQuestionIds: ReadonlyArray<string>;
    requestedQuestionId?: string | null;
    statement: string;
    officialAnswerExplanation?: string | null;
  };
  onStep?: (step: AgentActivityStep) => void;
  signal?: AbortSignal;
  requestId?: string;
}

export interface EditMessageAndResendInput extends Omit<SendMessageInput, 'userMessage'> {
  messageId: string;
  nextContent: string;
}

export interface DraftQuestionPayload {
  summary?: string;
  statement: string;
  kind: 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';
  difficulty: 'easy' | 'medium' | 'hard' | 'very_hard';
  disciplineId?: string;
  subjectId?: string;
  subtopicId?: string;
  explanation?: string;
  options?: Array<{ id: string; text: string; pinned?: boolean }>;
  shuffleLocked?: boolean;
  correctOptionId?: string;
  correctOptionIds?: string[];
  trueFalseValue?: boolean;
  items?: Array<{ id: string; statement: string; isTrue: boolean; explanation?: string }>;
  referenceAnswer?: string;
  expectedKeywords?: string[];
  tags?: string[];
}

const DRAFT_QUESTION_SCHEMA_PROPERTIES: Record<string, unknown> = {
  summary: { type: 'string' },
  statement: { type: 'string' },
  kind: {
    type: 'string',
    enum: ['single_choice', 'multiple_choice', 'true_false', 'open_ended'],
  },
  difficulty: { type: 'string', enum: ['easy', 'medium', 'hard', 'very_hard'] },
  disciplineId: { type: 'string' },
  proposedDiscipline: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      subjectName: { type: 'string' },
    },
    required: ['name'],
  },
  subjectId: { type: 'string' },
  subtopicId: { type: 'string' },
  explanation: { type: 'string' },
  options: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        text: { type: 'string' },
        pinned: { type: 'boolean' },
      },
      required: ['id', 'text'],
    },
  },
  shuffleLocked: { type: 'boolean' },
  correctOptionId: { type: 'string' },
  correctOptionIds: { type: 'array', items: { type: 'string' } },
  trueFalseValue: { type: 'boolean' },
  items: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        statement: { type: 'string' },
        isTrue: { type: 'boolean' },
        explanation: { type: 'string' },
      },
      required: ['id', 'statement', 'isTrue'],
    },
  },
  referenceAnswer: { type: 'string' },
  expectedKeywords: { type: 'array', items: { type: 'string' } },
  tags: { type: 'array', items: { type: 'string' } },
};

export interface SendMessageResult {
  assistantReply: string;
  spoilerProtectionActive: boolean;
  stagedOperations: ReadonlyArray<StagedOperation>;
}

export type AiToolExecutorPort = (
  toolName: string,
  args: Record<string, unknown>,
  context: { conversationId: string; spoilerProtectionActive: boolean },
) => Promise<Record<string, unknown>>;

export const CANONICAL_AI_TOOLS: ReadonlyArray<AiToolDeclaration> = [
  {
    name: 'get_question',
    description:
      'Consulta os detalhes completos de uma questão ativa específica pelo seu questionId (bloqueada durante simulados em andamento pela política anti-spoiler AI-03).',
    parametersSchema: {
      type: 'object',
      properties: {
        questionId: { type: 'string' },
      },
      required: ['questionId'],
    },
  },
  {
    name: 'search_questions',
    description:
      'Busca questões no banco local por disciplina, assunto, dificuldade ou limite de resultados.',
    parametersSchema: {
      type: 'object',
      properties: {
        disciplineIds: { type: 'array', items: { type: 'string' } },
        subjectIds: { type: 'array', items: { type: 'string' } },
        difficulties: { type: 'array', items: { type: 'string' } },
        limit: { type: 'integer' },
      },
    },
  },
  {
    name: 'get_performance',
    description:
      'Consulta o resumo determinístico de desempenho e os pontos fracos atuais do estudante.',
    parametersSchema: {
      type: 'object',
      properties: {
        periodDays: { type: 'integer' },
      },
    },
  },
  {
    name: 'list_materials',
    description:
      'Lista os materiais de estudo ativos do usuário (PDF, Markdown, TXT, EPUB) com id, título, formato, disciplinas associadas, status de indexação e quantidade de chunks.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        format: { type: 'string' },
        limit: { type: 'integer' },
      },
    },
  },
  {
    name: 'read_pdf',
    description:
      'Lê o conteúdo indexado de um material de estudo local (PDF, Markdown, TXT, EPUB) de forma ordenada e paginada por chunks, aceitando materialId ou titleQuery e filtro opcional por sectionPath.',
    parametersSchema: {
      type: 'object',
      properties: {
        materialId: { type: 'string' },
        titleQuery: { type: 'string' },
        sectionPath: { type: 'string' },
        chunkOffset: { type: 'integer' },
        limit: { type: 'integer' },
      },
    },
  },
  {
    name: 'search_documents',
    description:
      'Pesquisa trechos relevantes nos materiais de estudo locais indexados via RAG híbrido.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        topK: { type: 'integer' },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_draft_question',
    description:
      'Propõe uma nova questão em rascunho (staging) aguardando aprovação explícita do usuário antes de ser salva no banco.',
    parametersSchema: {
      type: 'object',
      properties: DRAFT_QUESTION_SCHEMA_PROPERTIES,
      required: ['statement', 'kind', 'difficulty'],
    },
  },
  {
    name: 'create_draft_simulation',
    description:
      'Propõe um simulado em rascunho (staging) aguardando aprovação explícita do usuário antes de ser criado. Quando create_draft_question também estiver ativa, aceita newQuestions para propor questões inéditas junto com o simulado.',
    parametersSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        mode: { type: 'string', enum: ['manual', 'criteria', 'recovery'] },
        questionIds: { type: 'array', items: { type: 'string' } },
        proposedDiscipline: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            subjectName: { type: 'string' },
          },
          required: ['name'],
        },
        newQuestions: {
          type: 'array',
          items: {
            type: 'object',
            properties: DRAFT_QUESTION_SCHEMA_PROPERTIES,
            required: ['statement', 'kind', 'difficulty'],
          },
        },
        criteria: {
          type: 'object',
          properties: {
            nodeRefIds: { type: 'array', items: { type: 'string' } },
            difficulties: { type: 'array', items: { type: 'string' } },
            count: { type: 'integer' },
          },
          required: ['nodeRefIds'],
        },
        timeLimitSeconds: { type: 'integer' },
      },
      required: ['title'],
    },
  },
];

export interface GenerateDraftInput {
  conversationId: string;
  operationId: string;
  summary: string;
  questionDataJson: string;
  messageId?: string;
}

export interface GenerateSimulationDraftInput {
  conversationId: string;
  operationId: string;
  summary: string;
  simulationDataJson: string;
  messageId?: string;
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
      allowedTools: ['list_materials', 'read_pdf', 'search_documents'],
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
      version: '1.1.0',
      targetAgent: 'performance_analyst',
      systemPromptTemplate:
        'Analise o desempenho do aluno e selecione questões relevantes para propor um simulado em staging via create_draft_simulation. Informe disciplineId quando conhecido ou proposedDiscipline ({ name }) quando uma nova disciplina precisar ser criada. Para newQuestions, respeite a preferência do aluno sobre gabarito/ordem aleatórios (variando correctOptionId entre A/B/C/D ou true/false com shuffleLocked: false, exceto alternativas pinned) ou fixos (shuffleLocked: true). Nunca crie o simulado diretamente sem aprovação explícita do usuário.',
      allowedTools: ['search_questions', 'get_performance', 'create_draft_simulation'],
    },
  },
  {
    id: 'skill-builtin-gerador-questoes',
    slug: 'gerador-questoes',
    name: 'Gerador de Questões',
    description:
      'Elabora questões inéditas em rascunho (staging) fundamentadas nos materiais locais e no banco de questões, exigindo aprovação explícita antes da publicação.',
    manifest: {
      version: '1.1.0',
      targetAgent: 'question_generator',
      systemPromptTemplate:
        'Consulte os materiais e questões existentes para propor novas questões em staging via create_draft_question. Antes de chamar create_draft_question, se o aluno ainda não especificou se prefere gabarito e ordem das alternativas aleatórios ou fixos, pergunte diretamente. Para modo aleatório, varie correctOptionId entre A/B/C/D (ou true/false) e defina shuffleLocked: false (marcando pinned: true apenas em alternativas âncora como "Todas as anteriores"). Para modo fixo, defina shuffleLocked: true. Informe disciplineId ou proposedDiscipline ({ name }) quando aplicável. Nunca salve questões diretamente sem aprovação explícita do usuário.',
      allowedTools: ['search_documents', 'search_questions', 'create_draft_question'],
    },
  },
];

const MAX_TOOL_CALL_ITERATIONS = 4;
export const MAX_LOCAL_TOOL_CALL_ITERATIONS = 2;
export const MAX_LOCAL_HISTORY_TURNS = 6;
export const LOCAL_RAG_MAX_CHUNKS = 3;
export const LOCAL_RAG_MAX_EXCERPT_CHARS = 800;
export const LOCAL_TITLE_MAX_PREDICT_TOKENS = 64;
const SPOILER_RESTRICTED_TOOLS = new Set(['search_questions', 'get_question']);
let messageIdSequence = 0;

function createUniqueMessageId(suffix: 'u' | 'a'): string {
  messageIdSequence += 1;
  return `msg-${Date.now()}-${messageIdSequence}-${suffix}`;
}

export class AiApplicationService {
  private readonly orchestrator: OrchestratorAgent;

  constructor(
    private readonly uow: IUnitOfWork,
    private readonly skillRepo: ISkillRepository,
    private readonly convRepo: IConversationRepository,
    private readonly aiProvider: IAiProviderPort,
    private readonly clock: HybridLogicalClock,
    private readonly onApproveStagedOperation?: OnApproveStagedOperationPort,
    private readonly toolExecutor?: AiToolExecutorPort,
    contextComposer: ContextComposerService = new ContextComposerService(),
  ) {
    this.orchestrator = new OrchestratorAgent(aiProvider, contextComposer);
  }

  public getOrchestrator(): OrchestratorAgent {
    return this.orchestrator;
  }

  public async gradeOpenAnswer(input: OpenAnswerGradingInput): Promise<OpenAnswerGradingResult> {
    return this.orchestrator.gradeOpenAnswer(input);
  }

  public async dispatchToSpecialist(
    targetRole: SpecialistAgentRole,
    prompt: string,
    options?: {
      skillIds?: ReadonlyArray<string>;
      maxTokenBudget?: number;
      modelId?: string;
      provider?: 'gemini' | 'ollama';
      ollamaOptions?: OllamaInferenceOptions;
      ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
    },
  ) {
    const skills = await this.skillRepo.listAll();
    return this.orchestrator.dispatch({
      targetRole,
      prompt,
      skills,
      requestedSkillIds: options?.skillIds,
      maxTokenBudget: options?.maxTokenBudget,
      modelId: options?.modelId,
      provider: options?.provider,
      ollamaOptions: options?.ollamaOptions,
      slices: {
        ragChunks: options?.ragContext,
      },
    });
  }

  private nextSyncRevision(currentRevision: string): string {
    const candidate = this.clock.now().toString();
    return candidate > currentRevision ? candidate : `${currentRevision}~${candidate}`;
  }

  private collectConversationEvents(conv: Conversation): void {
    if (typeof this.uow.collectEventsFrom === 'function') {
      this.uow.collectEventsFrom(conv);
    } else if (typeof this.uow.addDomainEvents === 'function') {
      this.uow.addDomainEvents(conv.pullDomainEvents());
    }
  }

  public async startConversation(
    id: string,
    title: string = DEFAULT_CONVERSATION_TITLE,
  ): Promise<Conversation> {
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
    const existingConv = await this.convRepo.findById(input.conversationId);
    const {
      aiReply,
      spoilerProtectionActive,
      stagedOperations,
      toolsUsed,
      assistantMessageId,
    } = await this.executeTutorOrchestration(input, existingConv?.messages ?? []);

    if (input.signal?.aborted) {
      throw new AiRequestCancelledError();
    }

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
        id: createUniqueMessageId('u'),
        role: 'user',
        content: input.userMessage,
        timestamp: now,
      };
      const assistantMsg: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: aiReply,
        timestamp: new Date().toISOString(),
        ...(toolsUsed.length > 0 ? { toolsUsed } : {}),
      };

      conv.addMessage(userMsg);
      conv.addMessage(assistantMsg);
      for (const op of stagedOperations) {
        conv.stageOperation(op);
      }

      const updatedMeta = conv.syncMetadata.advance(
        this.nextSyncRevision(conv.syncMetadata.syncRevision),
        `hash-conv-${conv.id}-${conv.messages.length}-${Date.now()}`,
        now,
      );

      if (conv.titleSource === 'default') {
        const provisionalTitle = deriveProvisionalTitle(input.userMessage, {
          spoilerProtectionActive,
        });
        conv.rename(provisionalTitle, 'auto', updatedMeta);
        this.collectConversationEvents(conv);
      } else {
        conv.touchSyncMetadata(updatedMeta);
      }

      await this.convRepo.save(conv, txId);
    });

    return {
      assistantReply: aiReply,
      spoilerProtectionActive,
      stagedOperations,
    };
  }

  public async editMessageAndResend(
    input: EditMessageAndResendInput,
  ): Promise<SendMessageResult> {
    if (input.signal?.aborted) {
      throw new AiRequestCancelledError();
    }

    const trimmedContent = input.nextContent.trim();
    if (!trimmedContent) {
      throw new InvariantViolationException(
        'AI-01',
        'A mensagem editada não pode ficar vazia.',
      );
    }

    const existingConv = await this.convRepo.findById(input.conversationId);
    if (!existingConv) {
      throw new InvariantViolationException(
        'AI-01',
        `Conversation ${input.conversationId} not found`,
      );
    }
    if (existingConv.lifecycle.isTrashed()) {
      throw new InvariantViolationException(
        'AI-12',
        `Cannot edit messages in trashed conversation ${input.conversationId}`,
      );
    }

    const targetIdx = existingConv.messages.findIndex((m) => m.id === input.messageId);
    if (targetIdx === -1) {
      throw new InvariantViolationException(
        'AI-01',
        `Mensagem ${input.messageId} não encontrada na conversa ${input.conversationId}`,
      );
    }
    if (existingConv.messages[targetIdx].role !== 'user') {
      throw new InvariantViolationException(
        'AI-01',
        `Apenas mensagens do usuário podem ser editadas (id=${input.messageId})`,
      );
    }

    const historyBeforeEdited = existingConv.messages.slice(0, targetIdx);
    const {
      aiReply,
      spoilerProtectionActive,
      stagedOperations,
      toolsUsed,
      assistantMessageId,
    } = await this.executeTutorOrchestration(
      {
        ...input,
        userMessage: trimmedContent,
      },
      historyBeforeEdited,
    );

    if (input.signal?.aborted) {
      throw new AiRequestCancelledError();
    }

    await this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(input.conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${input.conversationId} not found`,
        );
      }

      const now = new Date().toISOString();
      const editMeta = conv.syncMetadata.advance(
        this.nextSyncRevision(conv.syncMetadata.syncRevision),
        `hash-conv-${conv.id}-edit-${Date.now()}`,
        now,
      );

      const editRes = conv.editUserMessageAndTruncate(
        input.messageId,
        trimmedContent,
        editMeta,
        now,
      );

      const assistantMsg: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: aiReply,
        timestamp: new Date().toISOString(),
        ...(toolsUsed.length > 0 ? { toolsUsed } : {}),
      };
      conv.addMessage(assistantMsg);
      for (const op of stagedOperations) {
        conv.stageOperation(op);
      }

      if (
        editRes.editedFirstUserMessage &&
        (conv.titleSource === 'auto' || conv.titleSource === 'default')
      ) {
        const provisionalTitle = deriveProvisionalTitle(trimmedContent, {
          spoilerProtectionActive,
        });
        conv.rename(provisionalTitle, 'auto', editMeta);
        this.collectConversationEvents(conv);
      }

      await this.convRepo.save(conv, txId);
    });

    return {
      assistantReply: aiReply,
      spoilerProtectionActive,
      stagedOperations,
    };
  }

  private async executeTutorOrchestration(
    input: SendMessageInput,
    sourceMessages: ReadonlyArray<ChatMessage>,
  ): Promise<{
    aiReply: string;
    spoilerProtectionActive: boolean;
    stagedOperations: StagedOperation[];
    toolsUsed: string[];
    assistantMessageId: string;
  }> {
    if (input.signal?.aborted) {
      throw new AiRequestCancelledError();
    }
    let spoilerProtectionActive = false;
    let baseSystemInstruction = 'Você é um assistente pedagógico especializado.';
    let antiSpoilerInstruction: string | undefined;

    if (input.attemptContext) {
      const safeContext = AntiSpoilerPolicy.buildSafePromptContext(input.attemptContext);
      spoilerProtectionActive = safeContext.spoilerProtectionActive;
      if (spoilerProtectionActive) {
        antiSpoilerInstruction = safeContext.systemInstruction;
        baseSystemInstruction = '';
      } else {
        baseSystemInstruction = safeContext.systemInstruction;
      }
    }

    const allSkills = await this.skillRepo.listAll();
    let systemInstruction: string;
    let effectiveAllowedTools: ReadonlyArray<string>;

    if (allSkills.length === 0 && !input.skillIds) {
      systemInstruction = antiSpoilerInstruction ?? baseSystemInstruction;
      effectiveAllowedTools = ToolExecutionGuard.ALLOWED_TOOLS.filter(
        (tool) => !(spoilerProtectionActive && SPOILER_RESTRICTED_TOOLS.has(tool)),
      );
    } else {
      const composed = SkillCompositionPolicy.compose({
        baseSystemInstruction,
        skills: allSkills,
        requestedSkillIds: input.skillIds,
        spoilerProtectionActive,
        spoilerRestrictedTools: SPOILER_RESTRICTED_TOOLS,
        antiSpoilerInstruction,
      });
      systemInstruction = composed.composedSystemInstruction;
      effectiveAllowedTools = composed.effectiveAllowedTools;
    }

    const effectiveAllowedSet = new Set<string>(effectiveAllowedTools);

    const isLocalOllama = input.provider === 'ollama';
    const historyLimit = isLocalOllama ? MAX_LOCAL_HISTORY_TURNS : 12;
    const effectiveRagContext =
      isLocalOllama &&
      (input.ollamaOptions?.numCtx ?? 4096) <= 4096 &&
      input.ragContext
        ? input.ragContext.slice(0, LOCAL_RAG_MAX_CHUNKS).map((chunk) => ({
            ...chunk,
            excerpt: chunk.excerpt.slice(0, LOCAL_RAG_MAX_EXCERPT_CHARS),
          }))
        : input.ragContext;

    const history = sourceMessages
      .filter(
        (m): m is ChatMessage & { role: 'user' | 'assistant' } =>
          m.role === 'user' || m.role === 'assistant',
      )
      .slice(-historyLimit)
      .map((m) => ({ role: m.role, content: m.content }));

    let aiReply = '';
    const stagedOperations: StagedOperation[] = [];
    const toolsUsed = new Set<string>();
    const assistantMessageId = createUniqueMessageId('a');

    if (this.aiProvider.generateWithTools) {
      const toolDeclarations = CANONICAL_AI_TOOLS.filter((decl) => {
        if (!effectiveAllowedSet.has(decl.name)) return false;
        if (spoilerProtectionActive && SPOILER_RESTRICTED_TOOLS.has(decl.name)) return false;
        return true;
      });

      const toolTurns: AiToolTurn[] = [];
      const maxIterations = isLocalOllama ? MAX_LOCAL_TOOL_CALL_ITERATIONS : MAX_TOOL_CALL_ITERATIONS;
      let lastToolSignature: string | null = null;

      for (let iteration = 0; iteration < maxIterations; iteration++) {
        if (input.signal?.aborted) {
          throw new AiRequestCancelledError();
        }
        const thinkingStepId = `thinking-${iteration}`;
        const thinkingLabel =
          iteration === 0 ? 'Analisando sua solicitação...' : 'Sintetizando resposta...';
        emitActivityStep(input.onStep, {
          id: thinkingStepId,
          kind: 'thinking',
          label: thinkingLabel,
          status: 'running',
        });

        let providerResponse;
        const iterRequestId = input.requestId ? `${input.requestId}-iter-${iteration}` : undefined;
        try {
          providerResponse = await this.aiProvider.generateWithTools(input.userMessage, {
            systemInstruction,
            ...(input.modelId ? { modelId: input.modelId } : {}),
            ...(input.provider ? { provider: input.provider } : {}),
            ...(input.ollamaBaseUrl ? { ollamaBaseUrl: input.ollamaBaseUrl } : {}),
            ...(input.fallbackToOllamaOnQuota
              ? { fallbackToOllamaOnQuota: input.fallbackToOllamaOnQuota }
              : {}),
            ...(input.ollamaFallbackModel
              ? { ollamaFallbackModel: input.ollamaFallbackModel }
              : {}),
            ...(input.ollamaOptions ? { ollamaOptions: input.ollamaOptions } : {}),
            ...(history.length > 0 ? { history } : {}),
            ...(effectiveRagContext ? { ragContext: effectiveRagContext } : {}),
            toolDeclarations,
            ...(toolTurns.length > 0 ? { toolTurns } : {}),
            ...(input.signal ? { signal: input.signal } : {}),
            ...(iterRequestId ? { requestId: iterRequestId } : {}),
          });
          if (input.signal?.aborted) {
            throw new AiRequestCancelledError();
          }
          emitActivityStep(input.onStep, {
            id: thinkingStepId,
            kind: 'thinking',
            label:
              iteration === 0 ? 'Solicitação analisada' : 'Resposta sintetizada',
            status: 'done',
          });
        } catch (err) {
          if (input.signal?.aborted || isAiRequestCancelledError(err)) {
            throw err instanceof AiRequestCancelledError ? err : new AiRequestCancelledError();
          }
          const errMsg = err instanceof Error ? err.message : String(err);
          const isTimeoutErr =
            errMsg.includes('Timeout') ||
            errMsg.toLowerCase().includes('tempo limite') ||
            errMsg.toLowerCase().includes('demorou mais');
          emitActivityStep(input.onStep, {
            id: thinkingStepId,
            kind: 'thinking',
            label:
              isLocalOllama && isTimeoutErr
                ? 'Tempo limite excedido no Ollama local'
                : 'Erro ao consultar o modelo de IA',
            status: 'error',
          });
          throw err;
        }

        if (providerResponse.text && providerResponse.text.trim().length > 0) {
          aiReply = providerResponse.text;
        }

        if (!providerResponse.toolCalls || providerResponse.toolCalls.length === 0) {
          break;
        }

        const currentSignature = providerResponse.toolCalls
          .map((c) => `${c.name}:${JSON.stringify(c.args ?? {})}`)
          .sort()
          .join('|');
        if (isLocalOllama && lastToolSignature !== null && currentSignature === lastToolSignature) {
          if (aiReply.trim().length === 0) {
            aiReply =
              'O modelo local atingiu o limite de consultas repetidas. Tente reformular a pergunta ou aumentar num_ctx nas configurações avançadas do Ollama.';
          }
          break;
        }
        lastToolSignature = currentSignature;

        const turnResults: AiToolResult[] = [];

        for (let callIdx = 0; callIdx < providerResponse.toolCalls.length; callIdx++) {
          if (input.signal?.aborted) {
            throw new AiRequestCancelledError();
          }
          const call = providerResponse.toolCalls[callIdx];
          const toolStepId = `tool-${iteration}-${callIdx}-${call.name}`;
          const toolKind: AgentActivityKind =
            call.name === 'create_draft_question' || call.name === 'create_draft_simulation'
              ? 'staging'
              : 'tool_call';

          emitActivityStep(input.onStep, {
            id: toolStepId,
            kind: toolKind,
            label: formatToolActivityLabel(call.name, 'running'),
            toolName: call.name,
            status: 'running',
          });

          try {
            ToolExecutionGuard.assertAllowedTools([call.name]);
            if (spoilerProtectionActive && SPOILER_RESTRICTED_TOOLS.has(call.name)) {
              throw new InvariantViolationException(
                'AI-03',
                `Tool '${call.name}' is blocked while anti-spoiler protection is active.`,
              );
            }
            if (!effectiveAllowedSet.has(call.name)) {
              throw new InvariantViolationException(
                'AI-06',
                `Tool '${call.name}' is not allowed by the currently active skills.`,
              );
            }

            toolsUsed.add(call.name);
            const args = call.args ?? {};

            if (call.name === 'create_draft_question') {
              const operationId = `op-q-${Date.now()}-${iteration}-${callIdx}`;
              const rawSummary =
                typeof args.summary === 'string' && args.summary.trim().length > 0
                  ? args.summary.trim()
                  : typeof args.statement === 'string' && args.statement.trim().length > 0
                    ? `Questão em rascunho: ${args.statement.trim().slice(0, 80)}`
                    : 'Rascunho de questão proposto pela IA';
              const staged: StagedOperation = {
                operationId,
                kind: 'create_draft_question',
                summary: rawSummary,
                payloadJson: JSON.stringify(args),
                status: 'pending_review',
                createdAt: new Date().toISOString(),
                resolvedAt: null,
                messageId: assistantMessageId,
              };
              stagedOperations.push(staged);
              turnResults.push({
                callId: call.callId,
                name: call.name,
                result: {
                  status: 'pending_review',
                  operationId: staged.operationId,
                  kind: staged.kind,
                  summary: staged.summary,
                  message: 'Questão salva em staging aguardando aprovação explícita do usuário.',
                },
              });
            } else if (call.name === 'create_draft_simulation') {
              SkillCompositionPolicy.assertSimulationPayloadAllowed(args, effectiveAllowedSet);
              const operationId = `op-sim-${Date.now()}-${iteration}-${callIdx}`;
              const rawSummary =
                typeof args.summary === 'string' && args.summary.trim().length > 0
                  ? args.summary.trim()
                  : typeof args.title === 'string' && args.title.trim().length > 0
                    ? `Simulado em rascunho: ${args.title.trim()}`
                    : 'Rascunho de simulado proposto pela IA';
              const staged: StagedOperation = {
                operationId,
                kind: 'create_draft_simulation',
                summary: rawSummary,
                payloadJson: JSON.stringify(args),
                status: 'pending_review',
                createdAt: new Date().toISOString(),
                resolvedAt: null,
                messageId: assistantMessageId,
              };
              stagedOperations.push(staged);
              turnResults.push({
                callId: call.callId,
                name: call.name,
                result: {
                  status: 'pending_review',
                  operationId: staged.operationId,
                  kind: staged.kind,
                  summary: staged.summary,
                  message: 'Simulado salvo em staging aguardando aprovação explícita do usuário.',
                },
              });
            } else if (this.toolExecutor) {
              const result = await this.toolExecutor(call.name, args, {
                conversationId: input.conversationId,
                spoilerProtectionActive,
              });
              if (input.signal?.aborted) {
                throw new AiRequestCancelledError();
              }
              turnResults.push({
                callId: call.callId,
                name: call.name,
                result,
              });
            } else {
              turnResults.push({
                callId: call.callId,
                name: call.name,
                result: {
                  status: 'unavailable',
                  message: `Tool executor não configurado para '${call.name}'.`,
                },
              });
            }

            emitActivityStep(input.onStep, {
              id: toolStepId,
              kind: toolKind,
              label: formatToolActivityLabel(call.name, 'done'),
              toolName: call.name,
              status: 'done',
            });
          } catch (err) {
            emitActivityStep(input.onStep, {
              id: toolStepId,
              kind: toolKind,
              label: formatToolActivityLabel(call.name, 'error'),
              toolName: call.name,
              status: 'error',
            });
            throw err;
          }
        }

        toolTurns.push({
          calls: [...providerResponse.toolCalls],
          results: turnResults,
        });
      }

      if (!aiReply.trim() && stagedOperations.length > 0) {
        const summaries = stagedOperations.map((op) => `- ${op.summary}`).join('\n');
        aiReply = `Preparei ${stagedOperations.length} operação(ões) em rascunho aguardando sua aprovação explícita:\n${summaries}`;
      }
    } else {
      emitActivityStep(input.onStep, {
        id: 'thinking-0',
        kind: 'thinking',
        label: 'Analisando sua solicitação...',
        status: 'running',
      });
      try {
        aiReply = await this.aiProvider.generateResponse(input.userMessage, {
          systemInstruction,
          ...(input.modelId ? { modelId: input.modelId } : {}),
          ...(input.provider ? { provider: input.provider } : {}),
          ...(input.ollamaBaseUrl ? { ollamaBaseUrl: input.ollamaBaseUrl } : {}),
          ...(input.fallbackToOllamaOnQuota
            ? { fallbackToOllamaOnQuota: input.fallbackToOllamaOnQuota }
            : {}),
          ...(input.ollamaFallbackModel
            ? { ollamaFallbackModel: input.ollamaFallbackModel }
            : {}),
          ...(input.ollamaOptions ? { ollamaOptions: input.ollamaOptions } : {}),
          ...(history.length > 0 ? { history } : {}),
          ...(effectiveRagContext ? { ragContext: effectiveRagContext } : {}),
          ...(input.signal ? { signal: input.signal } : {}),
          ...(input.requestId ? { requestId: input.requestId } : {}),
        });
        if (input.signal?.aborted) {
          throw new AiRequestCancelledError();
        }
        emitActivityStep(input.onStep, {
          id: 'thinking-0',
          kind: 'thinking',
          label: 'Resposta sintetizada',
          status: 'done',
        });
      } catch (err) {
        if (input.signal?.aborted || isAiRequestCancelledError(err)) {
          throw err instanceof AiRequestCancelledError ? err : new AiRequestCancelledError();
        }
        emitActivityStep(input.onStep, {
          id: 'thinking-0',
          kind: 'thinking',
          label: 'Erro ao consultar o modelo de IA',
          status: 'error',
        });
        throw err;
      }
    }

    return {
      aiReply,
      spoilerProtectionActive,
      stagedOperations,
      toolsUsed: Array.from(toolsUsed),
      assistantMessageId,
    };
  }

  public async renameConversation(conversationId: string, newTitle: string): Promise<Conversation> {
    return this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${conversationId} not found`,
        );
      }

      const now = new Date().toISOString();
      const updatedMeta = conv.syncMetadata.advance(
        this.nextSyncRevision(conv.syncMetadata.syncRevision),
        `hash-conv-rename-${conv.id}-${now}`,
        now,
      );
      conv.rename(newTitle, 'user', updatedMeta);
      this.collectConversationEvents(conv);
      await this.convRepo.save(conv, txId);
      return conv;
    });
  }

  public async refineConversationTitleWithAi(input: {
    conversationId: string;
    firstUserMessage: string;
    assistantReply: string;
    modelId?: string;
    provider?: AiProviderKind;
    ollamaBaseUrl?: string;
    fallbackToOllamaOnQuota?: boolean;
    ollamaFallbackModel?: string;
    ollamaOptions?: OllamaInferenceOptions;
    spoilerProtectionActive?: boolean;
    signal?: AbortSignal;
  }): Promise<string | null> {
    if (input.spoilerProtectionActive || input.signal?.aborted) {
      return null;
    }

    try {
      const current = await this.convRepo.findById(input.conversationId);
      if (!current || current.titleSource === 'user') {
        return null;
      }

      const prompt = [
        'Gere um título curto (3 a 6 palavras, em português do Brasil) que resuma o tema desta conversa de estudos.',
        'Retorne apenas o título, sem aspas, sem pontuação final e sem prefixos.',
        `Pergunta do estudante: ${input.firstUserMessage.slice(0, 300)}`,
        `Resumo da resposta: ${input.assistantReply.slice(0, 300)}`,
      ].join('\n');

      const rawTitle = await this.aiProvider.generateResponse(prompt, {
        systemInstruction:
          'Você gera títulos curtos e objetivos para sessões de estudo em português do Brasil.',
        ...(input.modelId ? { modelId: input.modelId } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.ollamaBaseUrl ? { ollamaBaseUrl: input.ollamaBaseUrl } : {}),
        ...(typeof input.fallbackToOllamaOnQuota === 'boolean'
          ? { fallbackToOllamaOnQuota: input.fallbackToOllamaOnQuota }
          : {}),
        ...(input.ollamaFallbackModel ? { ollamaFallbackModel: input.ollamaFallbackModel } : {}),
        ...(input.provider === 'ollama'
          ? {
              ollamaOptions: {
                ...input.ollamaOptions,
                numPredict: Math.min(input.ollamaOptions?.numPredict ?? 1024, LOCAL_TITLE_MAX_PREDICT_TOKENS),
              },
            }
          : input.ollamaOptions
            ? { ollamaOptions: input.ollamaOptions }
            : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      });

      if (input.signal?.aborted) {
        return null;
      }

      const sanitized = sanitizeAiGeneratedTitle(rawTitle, {
        spoilerProtectionActive: false,
        fallbackTitle: current.title,
      });

      if (!sanitized || sanitized === current.title) {
        return current.title;
      }

      if (input.signal?.aborted) {
        return null;
      }

      return await this.uow.execute(async (txId) => {
        const latest = await this.convRepo.findById(input.conversationId, txId);
        if (!latest || latest.titleSource === 'user') {
          return null;
        }
        const now = new Date().toISOString();
        const updatedMeta = latest.syncMetadata.advance(
          this.nextSyncRevision(latest.syncMetadata.syncRevision),
          `hash-conv-refine-${latest.id}-${now}`,
          now,
        );
        const changed = latest.rename(sanitized, 'auto', updatedMeta);
        if (!changed) {
          return null;
        }
        this.collectConversationEvents(latest);
        await this.convRepo.save(latest, txId);
        return latest.title;
      });
    } catch {
      return null;
    }
  }

  public async migrateLegacyConversationTitles(): Promise<number> {
    const all = await this.convRepo.listAll();
    let migratedCount = 0;

    for (const candidate of all) {
      if (candidate.titleSource !== 'default') {
        continue;
      }
      const firstUserMessage = candidate.messages.find((m) => m.role === 'user');
      if (!firstUserMessage) {
        continue;
      }

      const derived = deriveProvisionalTitle(firstUserMessage.content);
      await this.uow.execute(async (txId) => {
        const latest = await this.convRepo.findById(candidate.id, txId);
        if (!latest || latest.titleSource !== 'default') {
          return;
        }
        const updatedMeta = latest.syncMetadata.advance(
          this.nextSyncRevision(latest.syncMetadata.syncRevision),
          `hash-conv-migrate-${latest.id}`,
          latest.syncMetadata.updatedAt,
        );
        const changed = latest.rename(derived, 'auto', updatedMeta);
        if (changed) {
          this.uow.collectEventsFrom(latest);
          await this.convRepo.save(latest, txId);
          migratedCount += 1;
        }
      });
    }

    return migratedCount;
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
        messageId: input.messageId ?? null,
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
        messageId: input.messageId ?? null,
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
    const existingConv = await this.convRepo.findById(conversationId);
    if (!existingConv) {
      throw new InvariantViolationException(
        'AI-01',
        `Conversation ${conversationId} not found`,
      );
    }

    const target = existingConv.stagedOperations.find((op) => op.operationId === operationId);
    if (!target) {
      throw new InvariantViolationException(
        'AI-05',
        `Staged operation ${operationId} not found in conversation ${conversationId}`,
      );
    }
    if (target.status !== 'pending_review') {
      throw new InvariantViolationException(
        'AI-05',
        `Staged operation ${operationId} is already ${target.status}`,
      );
    }

    if (decision === 'approved' && this.onApproveStagedOperation) {
      await this.onApproveStagedOperation(target);
    }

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

  public async updateStagedOperationPayload(
    conversationId: string,
    operationId: string,
    nextPayloadJson: string,
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      const conv = await this.convRepo.findById(conversationId, txId);
      if (!conv) {
        throw new InvariantViolationException(
          'AI-01',
          `Conversation ${conversationId} not found`,
        );
      }
      conv.updateStagedOperationPayload(operationId, nextPayloadJson);
      await this.convRepo.save(conv, txId);
    });
  }

  public async listSkills(): Promise<Skill[]> {
    return this.skillRepo.listAll();
  }

  private static isSkillManifestUpToDate(
    current: SkillManifest,
    expected: SkillManifest,
  ): boolean {
    return (
      current.version === expected.version &&
      current.targetAgent === expected.targetAgent &&
      current.systemPromptTemplate === expected.systemPromptTemplate &&
      current.allowedTools.length === expected.allowedTools.length &&
      current.allowedTools.every((tool, idx) => tool === expected.allowedTools[idx])
    );
  }

  public async ensureBuiltinSkills(): Promise<Skill[]> {
    const existingAll = await this.skillRepo.listAll();
    const existingBySlug = new Map(existingAll.map((s) => [s.slug, s]));

    const needsWrite = BUILTIN_SKILLS_SEED.some((seed) => {
      const existing = existingBySlug.get(seed.slug);
      if (!existing) return true;
      if (
        existing.isBuiltin &&
        !AiApplicationService.isSkillManifestUpToDate(existing.manifest, seed.manifest)
      ) {
        return true;
      }
      return false;
    });

    if (!needsWrite) {
      return existingAll;
    }

    return this.uow.execute(async (txId) => {
      for (const seed of BUILTIN_SKILLS_SEED) {
        const existing = await this.skillRepo.findBySlug(seed.slug, txId);
        if (existing) {
          if (
            existing.isBuiltin &&
            !AiApplicationService.isSkillManifestUpToDate(existing.manifest, seed.manifest)
          ) {
            const nowIso = new Date().toISOString();
            existing.updateManifest(
              seed.manifest,
              this.nextSyncRevision(existing.syncMetadata.syncRevision),
              `hash-skill-${seed.slug}-${seed.manifest.version}`,
              nowIso,
            );
            await this.skillRepo.save(existing, txId);
          }
          continue;
        }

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
