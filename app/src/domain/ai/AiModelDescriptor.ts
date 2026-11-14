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
  createAiModelDescriptor({
    id: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash (Padrão Rápido)',
    description: 'Modelo padrão rápido para uso geral.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 65_536,
  }),
  createAiModelDescriptor({
    id: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro (Raciocínio Profundo)',
    description: 'Modelo avançado para raciocínio complexo.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 65_536,
  }),
  createAiModelDescriptor({
    id: 'gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash (Legado)',
    description: 'Modelo legado compatível.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 8_192,
  }),
]);
