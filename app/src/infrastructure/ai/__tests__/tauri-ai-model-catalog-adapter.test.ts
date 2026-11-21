import { describe, it, expect, vi } from 'vitest';
import { TauriAiModelCatalogAdapter } from '../TauriAiModelCatalogAdapter';
import { StaticAiModelCatalog } from '../StaticAiModelCatalog';
import {
  createStudyAppCompositionRoot,
  createTestingCompositionRoot,
} from '../../composition/CompositionRoot';
import { TauriCredentialVault, TauriInvokeFn } from '../../security/TauriCredentialVault';
import { InMemoryCredentialVault } from '../../security/InMemoryCredentialVault';
import {
  CURATED_GEMINI_MODELS,
  DEFAULT_CURATED_GEMINI_MODEL_ID,
  getCuratedGeminiModelsForTier,
} from '../../../domain/ai/curatedGeminiModels';
import { DEFAULT_STATIC_AI_MODELS } from '../../../domain/ai/AiModelDescriptor';

describe('TauriAiModelCatalogAdapter & CompositionRoot auto-detection', () => {
  describe('TauriAiModelCatalogAdapter', () => {
    it('1. getCatalog(false) invokes ai_get_model_catalog with forceRefresh: false and maps response', async () => {
      const mockInvoke = vi.fn().mockResolvedValue({
        provider: 'gemini',
        models: [
          {
            id: 'gemini-2.5-flash',
            name: 'models/gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            description: 'Fast model',
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
            supportedGenerationMethods: ['generateContent'],
          },
        ],
        fetchedAtEpochSecs: 1731500000,
        stale: false,
        warning: null,
      });

      const adapter = new TauriAiModelCatalogAdapter(mockInvoke as unknown as TauriInvokeFn);
      const result = await adapter.getCatalog(false);

      expect(mockInvoke).toHaveBeenCalledTimes(1);
      expect(mockInvoke).toHaveBeenCalledWith('ai_get_model_catalog', { forceRefresh: false });
      expect(result.provider).toBe('gemini');
      expect(result.stale).toBe(false);
      expect(result.warning).toBeNull();
      expect(result.fetchedAtEpochSecs).toBe(1731500000);
      expect(result.models).toHaveLength(1);
      expect(result.models[0]).toEqual({
        id: 'gemini-2.5-flash',
        displayName: 'Gemini 2.5 Flash',
        description: 'Fast model',
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
      });
      expect(Object.isFrozen(result.models[0])).toBe(true);
    });

    it('2. getCatalog(true) passes forceRefresh: true and correctly surfaces stale flag and warning', async () => {
      const mockInvoke = vi.fn().mockResolvedValue({
        provider: 'gemini',
        models: [],
        fetchedAtEpochSecs: null,
        stale: true,
        warning: 'Fallback warning message',
      });

      const adapter = new TauriAiModelCatalogAdapter(mockInvoke as unknown as TauriInvokeFn);
      const result = await adapter.getCatalog(true);

      expect(mockInvoke).toHaveBeenCalledWith('ai_get_model_catalog', { forceRefresh: true });
      expect(result.stale).toBe(true);
      expect(result.warning).toBe('Fallback warning message');
      expect(result.models).toEqual([]);
    });

    it('3. clearCatalogCache invokes ai_clear_model_catalog', async () => {
      const mockInvoke = vi.fn().mockResolvedValue(undefined);
      const adapter = new TauriAiModelCatalogAdapter(mockInvoke as unknown as TauriInvokeFn);

      await adapter.clearCatalogCache();

      expect(mockInvoke).toHaveBeenCalledTimes(1);
      expect(mockInvoke).toHaveBeenCalledWith('ai_clear_model_catalog');
    });
  });

  describe('Curated Gemini models catalog', () => {
    it('exports curated free and paid models with gemini-4-hydrogen as default', () => {
      expect(DEFAULT_CURATED_GEMINI_MODEL_ID).toBe('gemini-4-hydrogen');
      expect(CURATED_GEMINI_MODELS.free.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
      expect(CURATED_GEMINI_MODELS.paid.map((m) => m.id)).toEqual([
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-4-argon',
      ]);
      expect(DEFAULT_STATIC_AI_MODELS[0]?.id).toBe('gemini-4-hydrogen');
    });

    it('getCuratedGeminiModelsForTier returns free models for free tier and free + paid for paid tier', () => {
      const freeModels = getCuratedGeminiModelsForTier('free');
      const paidModels = getCuratedGeminiModelsForTier('paid');

      expect(freeModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
      expect(paidModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-4-argon',
      ]);
    });

    it('contains no imagen, nano, embedding, or veo models', () => {
      const allModels = getCuratedGeminiModelsForTier('paid');
      for (const model of allModels) {
        expect(model.id.toLowerCase()).not.toMatch(/imagen|nano|embedding|veo/);
      }
    });
  });

  describe('StaticAiModelCatalog', () => {
    it('returns default static models and clears cache as no-op', async () => {
      const staticCatalog = new StaticAiModelCatalog();
      const result = await staticCatalog.getCatalog(true);

      expect(result.provider).toBe('gemini');
      expect(result.models.length).toBeGreaterThanOrEqual(3);
      expect(result.stale).toBe(false);
      expect(result.warning).toBeNull();

      await expect(staticCatalog.clearCatalogCache()).resolves.toBeUndefined();
    });
  });

  describe('CompositionRoot runtime auto-detection', () => {
    it('without __TAURI_INTERNALS__, defaults to InMemoryCredentialVault and StaticAiModelCatalog', () => {
      const originalWindow = (globalThis as any).window;
      try {
        delete (globalThis as any).window;
        const root = createStudyAppCompositionRoot('node-runtime');

        expect(root.credentialVault).toBeInstanceOf(InMemoryCredentialVault);
        expect(root.modelCatalog).toBeInstanceOf(StaticAiModelCatalog);
      } finally {
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
      }
    });

    it('with __TAURI_INTERNALS__ present on window, auto-selects TauriCredentialVault and StaticAiModelCatalog', () => {
      const originalWindow = (globalThis as any).window;
      try {
        (globalThis as any).window = {
          __TAURI_INTERNALS__: {},
        };
        const root = createStudyAppCompositionRoot('desktop-runtime');

        expect(root.credentialVault).toBeInstanceOf(TauriCredentialVault);
        expect(root.modelCatalog).toBeInstanceOf(StaticAiModelCatalog);
      } finally {
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
      }
    });

    it('explicit overrides take precedence regardless of runtime environment', () => {
      const fakeVault = new InMemoryCredentialVault();
      const fakeCatalog = new StaticAiModelCatalog();

      const originalWindow = (globalThis as any).window;
      try {
        (globalThis as any).window = {
          __TAURI_INTERNALS__: {},
        };
        const root = createTestingCompositionRoot({
          deviceId: 'override-test',
          credentialVault: fakeVault,
          modelCatalog: fakeCatalog,
        });

        expect(root.credentialVault).toBe(fakeVault);
        expect(root.modelCatalog).toBe(fakeCatalog);
      } finally {
        if (originalWindow !== undefined) {
          (globalThis as any).window = originalWindow;
        } else {
          delete (globalThis as any).window;
        }
      }
    });
  });
});
