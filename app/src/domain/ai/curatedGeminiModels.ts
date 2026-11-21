import type { AiModelDescriptor } from './AiModelDescriptor';

export type AiApiTier = 'free' | 'paid';

export const DEFAULT_CURATED_GEMINI_MODEL_ID = 'gemini-4-hydrogen';

const FREE_CURATED_GEMINI_MODELS: readonly AiModelDescriptor[] = Object.freeze([
  Object.freeze({
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen (Padrão)',
    description: 'Modelo padrão rápido e equilibrado disponível no plano gratuito.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 65_536,
  }),
  Object.freeze({
    id: 'gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    description: 'Modelo ágil para estudos e revisões rápidas no plano gratuito.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 65_536,
  }),
  Object.freeze({
    id: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite',
    description: 'Modelo ultraleve de baixa latência para tarefas simples.',
    inputTokenLimit: 1_048_576,
    outputTokenLimit: 32_768,
  }),
]);

const PAID_CURATED_GEMINI_MODELS: readonly AiModelDescriptor[] = Object.freeze([
  Object.freeze({
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    description: 'Modelo avançado de alta capacidade para análises aprofundadas.',
    inputTokenLimit: 2_097_152,
    outputTokenLimit: 65_536,
  }),
  Object.freeze({
    id: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    description: 'Modelo de raciocínio profundo para questões complexas.',
    inputTokenLimit: 2_097_152,
    outputTokenLimit: 65_536,
  }),
  Object.freeze({
    id: 'gemini-4-argon',
    displayName: 'Gemini 4 Argon',
    description: 'Modelo premium de máxima precisão para síntese e explicações.',
    inputTokenLimit: 2_097_152,
    outputTokenLimit: 65_536,
  }),
]);

export const CURATED_GEMINI_MODELS: {
  readonly free: readonly AiModelDescriptor[];
  readonly paid: readonly AiModelDescriptor[];
} = Object.freeze({
  free: FREE_CURATED_GEMINI_MODELS,
  paid: PAID_CURATED_GEMINI_MODELS,
});

const ALL_CURATED_GEMINI_MODELS: readonly AiModelDescriptor[] = Object.freeze([
  ...FREE_CURATED_GEMINI_MODELS,
  ...PAID_CURATED_GEMINI_MODELS,
]);

export function getCuratedGeminiModelsForTier(tier: AiApiTier): readonly AiModelDescriptor[] {
  return tier === 'paid' ? ALL_CURATED_GEMINI_MODELS : FREE_CURATED_GEMINI_MODELS;
}
