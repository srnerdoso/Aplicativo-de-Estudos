import { describe, expect, it } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

describe('SupportingFlowsStore — OllamaRuntimeOptions (Issue #69)', () => {
  it('merges partial ollamaOptions, preserves across unrelated mutations, and resets cleanly', () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-69' });
    const store = createSupportingFlowsStore(root);

    store.getState().setOllamaOptions({ numCtx: 8192, numGpu: 0 });
    expect(store.getState().deviceSettings.ollamaOptions).toEqual({
      numCtx: 8192,
      numPredict: 1024,
      numGpu: 0,
    });

    // Unrelated mutations must preserve ollamaOptions
    store.getState().setAiProvider('ollama');
    store.getState().setOllamaBaseUrl('http://127.0.0.1:11434');
    store.getState().setOllamaModel('qwen2.5:1.5b');
    store.getState().setOllamaFallbackOnQuota(true);
    store.getState().updateAccessibilityPreferences({ themeMode: 'dark' });

    expect(store.getState().deviceSettings.ollamaOptions).toEqual({
      numCtx: 8192,
      numPredict: 1024,
      numGpu: 0,
    });

    // Invalid option sets ollamaError without throwing
    store.getState().setOllamaOptions({ numCtx: 10 });
    expect(store.getState().ollamaError).toBeTruthy();

    // Reset clears ollamaError and restores defaults
    store.getState().resetOllamaOptions();
    expect(store.getState().ollamaError).toBeNull();
    expect(store.getState().deviceSettings.ollamaOptions).toEqual({
      numCtx: 4096,
      numPredict: 1024,
    });
  });
});
