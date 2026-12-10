import { describe, expect, it, vi } from 'vitest';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import type { OllamaModelDescriptor } from '../../../infrastructure/ai/TauriGeminiAiProvider';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

function makeModel(id: string, supportsTools: boolean | null): OllamaModelDescriptor {
  return {
    id,
    name: id,
    displayName: id,
    sizeBytes: 1000,
    parameterSize: '4B',
    family: 'test',
    supportsTools,
  };
}

describe('SupportingFlowsStore — Ollama capabilities & silent hydration (Issue #71)', () => {
  it('hydrates ollamaModels in silent mode without overwriting empty ollamaModel', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-71-a' });
    const listFn = vi.fn().mockResolvedValue([makeModel('gemma3:4b', false)]);
    const store = createSupportingFlowsStore(
      root,
      undefined,
      undefined,
      undefined,
      undefined,
      listFn,
    );

    expect(store.getState().deviceSettings.ollamaModel).toBe('');
    await store.getState().refreshOllamaModels({ silent: true });

    expect(listFn).toHaveBeenCalledTimes(1);
    expect(store.getState().ollamaModels).toHaveLength(1);
    expect(store.getState().ollamaModels[0].supportsTools).toBe(false);
    expect(store.getState().deviceSettings.ollamaModel).toBe('');
    expect(store.getState().ollamaError).toBeNull();
  });

  it('does not set ollamaError when Ollama is offline in silent mode', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-71-b' });
    const listFn = vi.fn().mockRejectedValue(new Error('Ollama offline'));
    const store = createSupportingFlowsStore(
      root,
      undefined,
      undefined,
      undefined,
      undefined,
      listFn,
    );

    await store.getState().refreshOllamaModels({ silent: true });

    expect(store.getState().ollamaError).toBeNull();
    expect(store.getState().isLoadingOllamaModels).toBe(false);
  });

  it('sets friendly ollamaError and clears ollamaModels when Ollama is offline in non-silent mode', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-71-c' });
    const listFn = vi.fn().mockRejectedValue(new Error('Ollama local offline'));
    const store = createSupportingFlowsStore(
      root,
      undefined,
      undefined,
      undefined,
      undefined,
      listFn,
    );

    await store.getState().refreshOllamaModels();

    expect(store.getState().ollamaModels).toEqual([]);
    expect(store.getState().ollamaError).toBeTruthy();
    expect(store.getState().isLoadingOllamaModels).toBe(false);
  });

  it('clears stale ollamaModels when normalized ollamaBaseUrl changes', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-71-d' });
    const listFn = vi.fn().mockResolvedValue([makeModel('qwen2.5:7b', true)]);
    const store = createSupportingFlowsStore(
      root,
      undefined,
      undefined,
      undefined,
      undefined,
      listFn,
    );

    await store.getState().refreshOllamaModels({ silent: true });
    expect(store.getState().ollamaModels).toHaveLength(1);

    // Same trimmed URL does not clear
    store.getState().setOllamaBaseUrl(' http://localhost:11434 ');
    expect(store.getState().ollamaModels).toHaveLength(1);

    // Different URL clears stale models
    store.getState().setOllamaBaseUrl('http://127.0.0.1:11435');
    expect(store.getState().ollamaModels).toEqual([]);
  });

  it('discards out-of-order stale responses using sequence guard', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-71-e' });
    let resolveFirst!: (models: OllamaModelDescriptor[]) => void;
    let resolveSecond!: (models: OllamaModelDescriptor[]) => void;

    const listFn = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<OllamaModelDescriptor[]>((res) => {
            resolveFirst = res;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<OllamaModelDescriptor[]>((res) => {
            resolveSecond = res;
          }),
      );

    const store = createSupportingFlowsStore(
      root,
      undefined,
      undefined,
      undefined,
      undefined,
      listFn,
    );

    const p1 = store.getState().refreshOllamaModels({ silent: true });
    const p2 = store.getState().refreshOllamaModels({ silent: true });

    resolveSecond([makeModel('fresh:latest', true)]);
    await p2;
    expect(store.getState().ollamaModels.map((m) => m.id)).toEqual(['fresh:latest']);

    resolveFirst([makeModel('stale:latest', false)]);
    await p1;
    expect(store.getState().ollamaModels.map((m) => m.id)).toEqual(['fresh:latest']);
  });
});
