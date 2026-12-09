import { OllamaInferenceOptions } from '../../../domain/ai/IAiRepositories';
import {
  AntiSpoilerPolicy,
  Skill,
  SkillCompositionPolicy,
  SpecialistAgentRole,
  ToolExecutionGuard,
} from '../../../domain/ai/AiDomainModels';
import {
  ContextBundle,
  ContextComposerService,
  ContextSliceInput,
  RequestedContextKind,
} from '../../../domain/ai/ContextComposerService';
import { IAiProviderPort } from '../../../domain/ai/IAiRepositories';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import {
  ISpecialistAgent,
  OpenAnswerGraderAgent,
  OpenAnswerGradingInput,
  OpenAnswerGradingResult,
  PerformanceAnalystAgent,
  QuestionGeneratorAgent,
  RAGResearchAgent,
  SpecialistAgentResponse,
  TutorExplanationAgent,
} from './SpecialistAgents';

export const ORCHESTRATOR_SPOILER_RESTRICTED_TOOLS: ReadonlySet<string> = new Set([
  'search_questions',
  'get_question',
]);

export interface OrchestratorDispatchInput {
  readonly targetRole: SpecialistAgentRole;
  readonly prompt: string;
  readonly skills: ReadonlyArray<Skill>;
  readonly requestedSkillIds?: ReadonlyArray<string>;
  readonly slices: ContextSliceInput;
  readonly maxTokenBudget?: number;
  readonly modelId?: string;
  readonly provider?: 'gemini' | 'ollama';
  readonly ollamaBaseUrl?: string;
  readonly fallbackToOllamaOnQuota?: boolean;
  readonly ollamaFallbackModel?: string;
  readonly ollamaOptions?: OllamaInferenceOptions;
  readonly attemptContext?: {
    readonly hasActiveAttempt: boolean;
    readonly activeAttemptQuestionIds: ReadonlyArray<string>;
    readonly requestedQuestionId?: string | null;
    readonly statement: string;
    readonly officialAnswerExplanation?: string | null;
  };
}

export interface OrchestratorDispatchResult extends SpecialistAgentResponse {
  readonly spoilerProtectionActive: boolean;
  readonly effectiveAllowedTools: ReadonlyArray<string>;
  readonly contextBundle: ContextBundle;
}

/**
 * Hub-and-Spoke OrchestratorAgent (DA-01, AI-01, AI-03, AI-08, AI-09).
 * All specialist agent invocations flow exclusively through this Hub.
 */
export class OrchestratorAgent {
  private readonly specialists: ReadonlyMap<SpecialistAgentRole, ISpecialistAgent>;
  private readonly openAnswerGrader: OpenAnswerGraderAgent;
  private readonly contextComposer: ContextComposerService;

  constructor(
    aiProvider: IAiProviderPort,
    contextComposer: ContextComposerService = new ContextComposerService(),
  ) {
    this.contextComposer = contextComposer;
    const questionGenerator = new QuestionGeneratorAgent(aiProvider);
    this.openAnswerGrader = new OpenAnswerGraderAgent(aiProvider);
    const tutor = new TutorExplanationAgent(aiProvider);
    const performanceAnalyst = new PerformanceAnalystAgent(aiProvider);
    const ragResearcher = new RAGResearchAgent(aiProvider);

    this.specialists = new Map<SpecialistAgentRole, ISpecialistAgent>([
      [questionGenerator.role, questionGenerator],
      [this.openAnswerGrader.role, this.openAnswerGrader],
      [tutor.role, tutor],
      [performanceAnalyst.role, performanceAnalyst],
      [ragResearcher.role, ragResearcher],
    ]);
  }

  public getRegisteredRoles(): ReadonlyArray<SpecialistAgentRole> {
    return Array.from(this.specialists.keys());
  }

  public composeContext(input: {
    requestedContexts: ReadonlyArray<RequestedContextKind>;
    allowedContexts?: ReadonlySet<RequestedContextKind>;
    maxTokenBudget?: number;
    slices: ContextSliceInput;
  }): ContextBundle {
    return this.contextComposer.compose({
      requestedContexts: input.requestedContexts,
      allowedContexts: input.allowedContexts,
      maxTokenBudget: input.maxTokenBudget ?? ContextComposerService.DEFAULT_MAX_TOKEN_BUDGET,
      slices: input.slices,
    });
  }

  public async dispatch(input: OrchestratorDispatchInput): Promise<OrchestratorDispatchResult> {
    const specialist = this.specialists.get(input.targetRole);
    if (!specialist) {
      throw new InvariantViolationException(
        'AI-01',
        `Unknown specialist agent role '${input.targetRole}'.`,
      );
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

    let systemInstruction: string;
    let effectiveAllowedTools: ReadonlyArray<string>;

    if (input.skills.length === 0 && !input.requestedSkillIds) {
      systemInstruction = antiSpoilerInstruction ?? baseSystemInstruction;
      effectiveAllowedTools = ToolExecutionGuard.ALLOWED_TOOLS.filter(
        (tool) => !(spoilerProtectionActive && ORCHESTRATOR_SPOILER_RESTRICTED_TOOLS.has(tool)),
      );
    } else {
      const composed = SkillCompositionPolicy.compose({
        baseSystemInstruction,
        skills: input.skills,
        requestedSkillIds: input.requestedSkillIds,
        spoilerProtectionActive,
        spoilerRestrictedTools: ORCHESTRATOR_SPOILER_RESTRICTED_TOOLS,
        antiSpoilerInstruction,
      });
      systemInstruction = composed.composedSystemInstruction;
      effectiveAllowedTools = composed.effectiveAllowedTools;
    }

    const contextBundle = this.composeContext({
      requestedContexts: specialist.defaultRequestedContexts,
      maxTokenBudget: input.maxTokenBudget,
      slices: input.slices,
    });

    const response = await specialist.invoke({
      prompt: input.prompt,
      systemInstruction,
      contextBundle,
      modelId: input.modelId,
      provider: input.provider,
      ollamaBaseUrl: input.ollamaBaseUrl,
      fallbackToOllamaOnQuota: input.fallbackToOllamaOnQuota,
      ollamaFallbackModel: input.ollamaFallbackModel,
      ollamaOptions: input.ollamaOptions,
    });

    return {
      ...response,
      spoilerProtectionActive,
      effectiveAllowedTools,
      contextBundle,
    };
  }

  public async gradeOpenAnswer(input: OpenAnswerGradingInput): Promise<OpenAnswerGradingResult> {
    return this.openAnswerGrader.gradeOpenAnswer(input);
  }
}
