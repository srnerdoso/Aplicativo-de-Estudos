import { describe, it, expect } from 'vitest';
import { createStudyAppCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

describe('RagChunksViewerStore & RagApplicationService.listMaterialChunks (#15)', () => {
  it('RagApplicationService.listMaterialChunks returns chunks ordered by chunkIndex and [] for material with no chunks', async () => {
    const root = createStudyAppCompositionRoot();
    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-ordered',
      title: 'Direito Constitucional',
      format: 'md',
      filePath: 'materials/constitucional.md',
      contentSha256: 'sha256-ordered-1',
      fileSizeBytes: 2048,
      associations: [],
      extractedText: [
        '# Capítulo 1 — Princípios Fundamentais',
        'A República Federativa do Brasil constitui-se em Estado Democrático de Direito. '.repeat(12),
        '# Capítulo 2 — Direitos e Garantias',
        'Todos são iguais perante a lei, sem distinção de qualquer natureza. '.repeat(12),
      ].join('\n\n'),
    });

    const chunks = await root.ragApp.listMaterialChunks('mat-ordered');
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].chunkIndex).toBeGreaterThan(chunks[i - 1].chunkIndex);
    }

    const emptyChunks = await root.ragApp.listMaterialChunks('mat-non-existent');
    expect(emptyChunks).toEqual([]);
  });

  it('openMaterialChunksViewer populates inspectedMaterial, inspectedMaterialChunks, and resets isLoadingMaterialChunks to false', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    await store.getState().indexStudyMaterial({
      id: 'mat-inspect',
      title: 'Resumo de Redes',
      extractedText: '# TCP/IP\n\nO protocolo TCP garante entrega confiável e ordenada de segmentos.',
      format: 'md',
    });

    await store.getState().openMaterialChunksViewer('mat-inspect');

    const state = store.getState();
    expect(state.inspectedMaterial?.id).toBe('mat-inspect');
    expect(state.inspectedMaterial?.title).toBe('Resumo de Redes');
    expect(state.inspectedMaterialChunks.length).toBeGreaterThan(0);
    expect(state.inspectedMaterialChunks[0].contentText).toContain('TCP');
    expect(state.isLoadingMaterialChunks).toBe(false);
    expect(state.inspectedChunksError).toBeNull();
  });

  it('closeMaterialChunksViewer clears inspectedMaterial, inspectedMaterialChunks, and inspectedChunksError', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    await store.getState().indexStudyMaterial({
      id: 'mat-close',
      title: 'Álgebra Linear',
      extractedText: '# Matrizes\n\nUma matriz identidade possui 1 na diagonal principal.',
      format: 'txt',
    });

    await store.getState().openMaterialChunksViewer('mat-close');
    expect(store.getState().inspectedMaterial).not.toBeNull();
    expect(store.getState().inspectedMaterialChunks.length).toBeGreaterThan(0);

    store.getState().closeMaterialChunksViewer();

    const state = store.getState();
    expect(state.inspectedMaterial).toBeNull();
    expect(state.inspectedMaterialChunks).toEqual([]);
    expect(state.inspectedChunksError).toBeNull();
    expect(state.isLoadingMaterialChunks).toBe(false);
  });

  it('openMaterialChunksViewer with unknown materialId sets a clear Portuguese error in inspectedChunksError', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    await store.getState().openMaterialChunksViewer('mat-desconhecido');

    const state = store.getState();
    expect(state.inspectedMaterial).toBeNull();
    expect(state.inspectedMaterialChunks).toEqual([]);
    expect(state.isLoadingMaterialChunks).toBe(false);
    expect(state.inspectedChunksError).toBeTruthy();
    expect(state.inspectedChunksError).toMatch(/não encontrado/i);
  });

  it('guards against race conditions when another material is opened while a previous load is in flight', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    await store.getState().indexStudyMaterial({
      id: 'mat-slow',
      title: 'Material Lento',
      extractedText: '# Lento\n\nConteúdo do material lento.',
      format: 'md',
    });
    await store.getState().indexStudyMaterial({
      id: 'mat-fast',
      title: 'Material Rápido',
      extractedText: '# Rápido\n\nConteúdo do material rápido.',
      format: 'md',
    });

    const originalListChunks = root.ragApp.listMaterialChunks.bind(root.ragApp);
    let resolveSlow!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      resolveSlow = resolve;
    });

    root.ragApp.listMaterialChunks = async (materialId: string) => {
      if (materialId === 'mat-slow') {
        await slowGate;
      }
      return originalListChunks(materialId);
    };

    const slowPromise = store.getState().openMaterialChunksViewer('mat-slow');
    const fastPromise = store.getState().openMaterialChunksViewer('mat-fast');

    await fastPromise;
    expect(store.getState().inspectedMaterial?.id).toBe('mat-fast');
    expect(store.getState().inspectedMaterialChunks[0]?.contentText).toContain('rápido');

    resolveSlow();
    await slowPromise;

    // Stale slow response must NOT overwrite the active 'mat-fast' selection
    expect(store.getState().inspectedMaterial?.id).toBe('mat-fast');
    expect(store.getState().inspectedMaterialChunks[0]?.contentText).toContain('rápido');
  });
});
