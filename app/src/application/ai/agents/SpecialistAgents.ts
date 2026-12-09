import { SpecialistAgentRole } from '../../../domain/ai/AiDomainModels';
import { ContextBundle, RequestedContextKind } from '../../../domain/ai/ContextComposerService';
import { IAiProviderPort, OllamaInferenceOptions } from '../../../domain/ai/IAiRepositories';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

export interface SpecialistAgentRequest {
  readonly prompt: string;
  readonly systemInstruction: string;
  readonly contextBundle: ContextBundle;
  readonly modelId?: string;
  readonly provider?: 'gemini' | 'ollama';
  readonly ollamaBaseUrl?: string;
  readonly fallbackToOllamaOnQuota?: boolean;
  readonly ollamaFallbackModel?: string;
  readonly ollamaOptions?: OllamaInferenceOptions;
}

export interface SpecialistAgentResponse {
  readonly role: SpecialistAgentRole;
  readonly text: string;
  readonly modelUsed: string;
}

export interface OpenAnswerGradingInput {
  readonly questionStatement: string;
  readonly referenceAnswer: string;
  readonly userAnswer: string;
  readonly expectedKeywords?: ReadonlyArray<string>;
  readonly modelId?: string;
  readonly provider?: 'gemini' | 'ollama';
  readonly ollamaOptions?: OllamaInferenceOptions;
}

export interface OpenAnswerGradingResult {
  readonly score: number;
  readonly feedback: string;
  readonly aiModel: string;
  readonly reviewStatus: 'pending_review';
}

export interface ISpecialistAgent {
  readonly role: SpecialistAgentRole;
  readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind>;
  readonly defaultInstruction: string;
  invoke(request: SpecialistAgentRequest): Promise<SpecialistAgentResponse>;
}

abstract class BaseSpecialistAgent implements ISpecialistAgent {
  public abstract readonly role: SpecialistAgentRole;
  public abstract readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind>;
  public abstract readonly defaultInstruction: string;

  constructor(protected readonly aiProvider: IAiProviderPort) {}

  public async invoke(request: SpecialistAgentRequest): Promise<SpecialistAgentResponse> {
    const mergedSystemInstruction = [this.defaultInstruction, request.systemInstruction]
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n\n');

    const text = await this.aiProvider.generateResponse(request.prompt, {
      systemInstruction: mergedSystemInstruction,
      ...(request.modelId ? { modelId: request.modelId } : {}),
      ...(request.provider ? { provider: request.provider } : {}),
      ...(request.ollamaBaseUrl ? { ollamaBaseUrl: request.ollamaBaseUrl } : {}),
      ...(request.fallbackToOllamaOnQuota
        ? { fallbackToOllamaOnQuota: request.fallbackToOllamaOnQuota }
        : {}),
      ...(request.ollamaFallbackModel
        ? { ollamaFallbackModel: request.ollamaFallbackModel }
        : {}),
      ...(request.ollamaOptions ? { ollamaOptions: request.ollamaOptions } : {}),
      ...(request.contextBundle.conversationWindow.length > 0
        ? { history: request.contextBundle.conversationWindow }
        : {}),
      ...(request.contextBundle.ragChunks.length > 0
        ? { ragContext: request.contextBundle.ragChunks }
        : {}),
    });

    return {
      role: this.role,
      text,
      modelUsed: request.modelId ?? 'default',
    };
  }
}

/**
 * 1. QuestionGeneratorAgent (DA-01, AI-02, RN-06)
 * Generates draft questions exclusively in staging (`Draft`).
 */
export class QuestionGeneratorAgent extends BaseSpecialistAgent {
  public readonly role: SpecialistAgentRole = 'question_generator';
  public readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind> = [
    'rag_chunks',
    'performance_summary',
    'conversation_window',
  ];
  public readonly defaultInstruction =
    'Você é o QuestionGeneratorAgent. Toda questão proposta nasce obrigatoriamente como rascunho (Draft/staging) aguardando aprovação explícita do usuário.';
}

/**
 * 2. OpenAnswerGraderAgent (DA-01, AI-03, RN-05, RF-75)
 * Grades open-ended answers recording `aiModel` and always starting with `reviewStatus = 'pending_review'`.
 */
export class OpenAnswerGraderAgent extends BaseSpecialistAgent {
  public readonly role: SpecialistAgentRole = 'open_answer_grader';
  public readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind> = [
    'question',
    'user_answer',
    'rag_chunks',
  ];
  public readonly defaultInstruction =
    'Você é o OpenAnswerGraderAgent. Avalie a resposta dissertativa do estudante com base no gabarito de referência, retornando pontuação de 0 a 100 e feedback pedagógico objetivo.';

  public async gradeOpenAnswer(input: OpenAnswerGradingInput): Promise<OpenAnswerGradingResult> {
    if (!input.userAnswer.trim()) {
      throw new InvariantViolationException(
        'AI-03',
        'Cannot grade an empty open-ended user answer.',
      );
    }

    const keywordsBlock =
      input.expectedKeywords && input.expectedKeywords.length > 0
        ? `\nPalavras-chave esperadas: ${input.expectedKeywords.join(', ')}`
        : '';

    const prompt = [
      `Enunciado: ${input.questionStatement}`,
      `Resposta de referência: ${input.referenceAnswer}${keywordsBlock}`,
      `Resposta do estudante: ${input.userAnswer}`,
      'Responda em JSON no formato: {"score": <0..100>, "feedback": "<texto>"}.',
    ].join('\n\n');

    const raw = await this.aiProvider.generateResponse(prompt, {
      systemInstruction: this.defaultInstruction,
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.ollamaOptions ? { ollamaOptions: input.ollamaOptions } : {}),
    });

    const aiModel = input.modelId?.trim() || 'gemini-default';
    let score = 0;
    let feedback = raw.trim();

    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { score?: unknown; feedback?: unknown };
        if (typeof parsed.score === 'number' && Number.isFinite(parsed.score)) {
          score = Math.max(0, Math.min(100, Math.round(parsed.score)));
        }
        if (typeof parsed.feedback === 'string' && parsed.feedback.trim().length > 0) {
          feedback = parsed.feedback.trim();
        }
      }
    } catch {
      // Keep raw feedback and score 0 when model does not emit strict JSON
    }

    return {
      score,
      feedback,
      aiModel,
      reviewStatus: 'pending_review',
    };
  }
}

/**
 * 3. TutorExplanationAgent (DA-01, RF-68)
 * Explains questions, options, and concepts while respecting AntiSpoilerPolicy.
 */
export class TutorExplanationAgent extends BaseSpecialistAgent {
  public readonly role: SpecialistAgentRole = 'tutor';
  public readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind> = [
    'question',
    'rag_chunks',
    'conversation_window',
  ];
  public readonly defaultInstruction =
    'Você é o TutorExplanationAgent. Explique conceitos, questões e alternativas com clareza pedagógica, respeitando estritamente a política anti-spoiler quando ativa.';
}

/**
 * 4. PerformanceAnalystAgent (DA-01, RF-48, RF-68)
 * Analyzes weak points, error patterns, and suggests study focus.
 */
export class PerformanceAnalystAgent extends BaseSpecialistAgent {
  public readonly role: SpecialistAgentRole = 'performance_analyst';
  public readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind> = [
    'performance_summary',
    'attempt_history',
    'conversation_window',
  ];
  public readonly defaultInstruction =
    'Você é o PerformanceAnalystAgent. Analise os pontos fracos determinísticos e padrões de erro do estudante para propor ações objetivas de revisão.';
}

/**
 * 5. RAGResearchAgent (DA-01, RF-72, RF-90)
 * Performs deep contextual research over locally indexed study materials.
 */
export class RAGResearchAgent extends BaseSpecialistAgent {
  public readonly role: SpecialistAgentRole = 'rag_researcher';
  public readonly defaultRequestedContexts: ReadonlyArray<RequestedContextKind> = [
    'rag_chunks',
    'conversation_window',
  ];
  public readonly defaultInstruction =
    'Você é o RAGResearchAgent. Pesquise nos materiais locais indexados e fundamente todas as respostas citando título do material e seção correspondente.';
}
