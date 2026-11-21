import { invoke } from '@tauri-apps/api/core';
import type { TauriInvokeFn } from '../security/TauriCredentialVault';
import type { AiProviderGenerateOptions, IAiProviderPort } from '../../domain/ai/IAiRepositories';
import { DEFAULT_CURATED_GEMINI_MODEL_ID } from '../../domain/ai/curatedGeminiModels';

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
}

interface RustGenerateContentResponse {
  readonly text: string;
  readonly modelId: string;
}

const DEFAULT_SYSTEM_INSTRUCTION = 'Você é um assistente pedagógico especializado.';
const DEFAULT_GEMINI_MODEL_ID = DEFAULT_CURATED_GEMINI_MODEL_ID;

export class TauriGeminiAiProvider implements IAiProviderPort {
  constructor(
    private readonly invokeFn: TauriInvokeFn = invoke,
    private readonly defaultModelId: string = DEFAULT_GEMINI_MODEL_ID,
  ) {}

  public async generateResponse(
    prompt: string,
    options?: AiProviderGenerateOptions,
  ): Promise<string> {
    const request: RustGenerateContentRequest = {
      modelId: options?.modelId || this.defaultModelId,
      systemInstruction: options?.systemInstruction || DEFAULT_SYSTEM_INSTRUCTION,
      userPrompt: prompt,
      history: options?.history ? [...options.history] : [],
      ragContext: options?.ragContext ? [...options.ragContext] : [],
    };

    try {
      const response = await this.invokeFn<RustGenerateContentResponse>('ai_generate_content', {
        request,
      });
      return response.text;
    } catch (error: unknown) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error(typeof error === 'string' ? error : String(error));
    }
  }
}
