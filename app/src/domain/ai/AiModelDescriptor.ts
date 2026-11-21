import { CURATED_GEMINI_MODELS } from './curatedGeminiModels';

export interface AiModelDescriptor {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly inputTokenLimit: number;
  readonly outputTokenLimit: number;
}

export function createAiModelDescriptor(input: AiModelDescriptor): AiModelDescriptor {
  return Object.freeze({
    id: input.id.trim(),
    displayName: (input.displayName || input.id).trim(),
    description: input.description ?? '',
    inputTokenLimit: input.inputTokenLimit,
    outputTokenLimit: input.outputTokenLimit,
  });
}

export const DEFAULT_STATIC_AI_MODELS: ReadonlyArray<AiModelDescriptor> = Object.freeze([
  ...CURATED_GEMINI_MODELS.free,
  ...CURATED_GEMINI_MODELS.paid,
]);
