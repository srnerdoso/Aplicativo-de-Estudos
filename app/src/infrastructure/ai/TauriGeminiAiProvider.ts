import { invoke } from '@tauri-apps/api/core';
import type { TauriInvokeFn } from '../security/TauriCredentialVault';
import type {
  AiProviderGenerateOptions,
  AiProviderKind,
  AiProviderResponse,
  AiToolCall,
  AiToolDeclaration,
  AiToolTurn,
  IAiProviderPort,
  OllamaInferenceOptions,
} from '../../domain/ai/IAiRepositories';
import { DEFAULT_CURATED_GEMINI_MODEL_ID } from '../../domain/ai/curatedGeminiModels';
import {
  AiRequestCancelledError,
  isAiRequestCancelledError,
} from '../../domain/ai/AiDomainModels';

export interface OllamaModelDescriptor {
  readonly id: string;
  readonly name: string;
  readonly displayName: string;
  readonly sizeBytes: number;
  readonly parameterSize: string;
  readonly family: string;
  readonly capabilities?: ReadonlyArray<string>;
  readonly supportsTools?: boolean | null;
}

export function resolveOllamaModelSupportsTools(
  models: ReadonlyArray<Pick<OllamaModelDescriptor, 'id' | 'supportsTools'>>,
  selectedModelId: string,
): boolean | null {
  const trimmed = selectedModelId.trim();
  if (!trimmed) return null;

  let matched = models.find((m) => m.id === trimmed);
  if (!matched && !trimmed.includes(':')) {
    matched = models.find((m) => m.id === `${trimmed}:latest`);
  }
  return matched?.supportsTools ?? null;
}

interface RustGenerateContentRequest {
  readonly modelId: string;
  readonly systemInstruction: string;
  readonly userPrompt: string;
  readonly history: ReadonlyArray<{ readonly role: 'user' | 'assistant'; readonly content: string }>;
  readonly ragContext: ReadonlyArray<{
    readonly materialTitle: string;
    readonly headingPath: string;
    readonly excerpt: string;
  }>;
  readonly toolDeclarations?: ReadonlyArray<AiToolDeclaration>;
  readonly toolTurns?: ReadonlyArray<AiToolTurn>;
  readonly provider?: AiProviderKind;
  readonly ollamaBaseUrl?: string;
  readonly ollamaOptions?: OllamaInferenceOptions;
  readonly requestId?: string;
}

interface RustGenerateContentResponse {
  readonly text: string;
  readonly modelId: string;
  readonly toolCalls?: ReadonlyArray<AiToolCall>;
}

const DEFAULT_SYSTEM_INSTRUCTION = 'Você é um assistente pedagógico especializado.';
const DEFAULT_GEMINI_MODEL_ID = DEFAULT_CURATED_GEMINI_MODEL_ID;

function isQuotaOrUnavailableError(error: unknown): boolean {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'RateLimited' || code === 'ServerUnavailable') {
      return true;
    }
  }
  const msg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const lower = msg.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('503') ||
    lower.includes('ratelimited') ||
    lower.includes('serverunavailable') ||
    lower.includes('resource_exhausted')
  );
}

export async function listOllamaModels(
  baseUrl?: string,
  invokeFn: TauriInvokeFn = invoke,
): Promise<OllamaModelDescriptor[]> {
  return invokeFn<OllamaModelDescriptor[]>('ai_list_ollama_models', {
    baseUrl: baseUrl?.trim() || undefined,
  });
}

export async function cancelAiGeneration(
  requestId: string,
  invokeFn: TauriInvokeFn = invoke,
): Promise<boolean> {
  const trimmed = requestId.trim();
  if (!trimmed) {
    return false;
  }
  return invokeFn<boolean>('ai_cancel_generation', { requestId: trimmed });
}

export class TauriGeminiAiProvider implements IAiProviderPort {
  constructor(
    private readonly invokeFn: TauriInvokeFn = invoke,
    private readonly defaultModelId: string = DEFAULT_GEMINI_MODEL_ID,
  ) {}

  public async generateWithTools(
    prompt: string,
    options?: AiProviderGenerateOptions,
  ): Promise<AiProviderResponse> {
    const signal = options?.signal;
    if (signal?.aborted) {
      throw new AiRequestCancelledError();
    }

    let activeRequestId =
      options?.requestId?.trim() ||
      (signal ? globalThis.crypto.randomUUID() : undefined);

    const provider: AiProviderKind = options?.provider === 'ollama' ? 'ollama' : 'gemini';
    const request: RustGenerateContentRequest = {
      modelId: options?.modelId || this.defaultModelId,
      systemInstruction: options?.systemInstruction || DEFAULT_SYSTEM_INSTRUCTION,
      userPrompt: prompt,
      history: options?.history ? [...options.history] : [],
      ragContext: options?.ragContext ? [...options.ragContext] : [],
      ...(options?.provider ? { provider: options.provider } : {}),
      ...(options?.ollamaBaseUrl ? { ollamaBaseUrl: options.ollamaBaseUrl } : {}),
      ...(options?.ollamaOptions ? { ollamaOptions: options.ollamaOptions } : {}),
      ...(activeRequestId ? { requestId: activeRequestId } : {}),
      ...(options?.toolDeclarations && options.toolDeclarations.length > 0
        ? { toolDeclarations: [...options.toolDeclarations] }
        : {}),
      ...(options?.toolTurns && options.toolTurns.length > 0
        ? { toolTurns: [...options.toolTurns] }
        : {}),
    };

    const onAbort = () => {
      if (activeRequestId) {
        void cancelAiGeneration(activeRequestId, this.invokeFn).catch(() => {});
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await this.invokeFn<RustGenerateContentResponse>('ai_generate_content', {
        request,
      });
      return {
        text: response.text ?? '',
        toolCalls: response.toolCalls ? [...response.toolCalls] : [],
      };
    } catch (error: unknown) {
      if (signal?.aborted || isAiRequestCancelledError(error)) {
        throw new AiRequestCancelledError();
      }

      if (
        provider === 'gemini' &&
        options?.fallbackToOllamaOnQuota &&
        options?.ollamaFallbackModel?.trim() &&
        isQuotaOrUnavailableError(error)
      ) {
        if (signal?.aborted) {
          throw new AiRequestCancelledError();
        }
        activeRequestId = activeRequestId ? `${activeRequestId}-fallback` : undefined;
        const fallbackRequest: RustGenerateContentRequest = {
          ...request,
          provider: 'ollama',
          modelId: options.ollamaFallbackModel.trim(),
          ...(options.ollamaBaseUrl ? { ollamaBaseUrl: options.ollamaBaseUrl } : {}),
          ...(options.ollamaOptions ? { ollamaOptions: options.ollamaOptions } : {}),
          ...(activeRequestId ? { requestId: activeRequestId } : {}),
        };
        try {
          const fallbackResponse = await this.invokeFn<RustGenerateContentResponse>(
            'ai_generate_content',
            { request: fallbackRequest },
          );
          return {
            text: fallbackResponse.text ?? '',
            toolCalls: fallbackResponse.toolCalls ? [...fallbackResponse.toolCalls] : [],
          };
        } catch (fallbackError: unknown) {
          if (signal?.aborted || isAiRequestCancelledError(fallbackError)) {
            throw new AiRequestCancelledError();
          }
          if (fallbackError instanceof Error) {
            throw fallbackError;
          }
          if (
            fallbackError &&
            typeof fallbackError === 'object' &&
            'code' in fallbackError &&
            'message' in fallbackError
          ) {
            throw new Error(JSON.stringify(fallbackError));
          }
          throw new Error(
            typeof fallbackError === 'string' ? fallbackError : String(fallbackError),
          );
        }
      }

      if (error instanceof Error) {
        throw error;
      }
      if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
        const err = new Error(JSON.stringify(error));
        throw err;
      }
      throw new Error(typeof error === 'string' ? error : String(error));
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  public async generateResponse(
    prompt: string,
    options?: AiProviderGenerateOptions,
  ): Promise<string> {
    const res = await this.generateWithTools(prompt, options);
    return res.text;
  }
}
