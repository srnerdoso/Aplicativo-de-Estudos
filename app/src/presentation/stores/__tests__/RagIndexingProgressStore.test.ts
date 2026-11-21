import { describe, it, expect } from 'vitest';
import { createStudyAppCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import {
  createSupportingFlowsStore,
  RagIndexingProgress,
} from '../createSupportingFlowsStore';
import { IDocumentExtractorPort } from '../../../infrastructure/rag/TauriDocumentExtractor';

describe('RagIndexingProgress in createSupportingFlowsStore (#22)', () => {
  it('starts with ragIndexingProgress = null and transitions through chunking -> saving -> done on indexStudyMaterial', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    expect(store.getState().ragIndexingProgress).toBeNull();

    const stages: Array<{ stage: string; percent: number; active: boolean }> = [];
    const unsub = store.subscribe((state, prev) => {
      if (state.ragIndexingProgress !== prev.ragIndexingProgress && state.ragIndexingProgress) {
        stages.push({
          stage: state.ragIndexingProgress.stage,
          percent: state.ragIndexingProgress.percent,
          active: state.ragIndexingProgress.active,
        });
      }
    });

    await store.getState().indexStudyMaterial({
      id: 'mat-prog-1',
      title: 'Direito Penal — Parte Geral',
      extractedText: '# Teoria do Crime\n\nFato típico, ilícito e culpável.',
      format: 'md',
    });

    unsub();

    expect(stages).toEqual([
      { stage: 'chunking', percent: 55, active: true },
      { stage: 'saving', percent: 85, active: true },
      { stage: 'done', percent: 100, active: false },
    ]);

    const finalProgress = store.getState().ragIndexingProgress;
    expect(finalProgress).not.toBeNull();
    expect(finalProgress?.materialTitle).toBe('Direito Penal — Parte Geral');
    expect(finalProgress?.stage).toBe('done');
    expect(finalProgress?.percent).toBe(100);
    expect(finalProgress?.active).toBe(false);
  });

  it('transitions through extracting (25%) -> chunking (55%) -> saving (85%) -> done (100%) on indexStudyMaterialFile', async () => {
    const root = createStudyAppCompositionRoot();
    const stubExtractor: IDocumentExtractorPort = {
      extractFromFile: async ({ name }) => ({
        format: 'pdf',
        extractedText: `# ${name}\n\nConteúdo extraído do PDF para teste de progresso.`,
        charCount: 64,
      }),
    };
    const store = createSupportingFlowsStore(root, undefined, undefined, stubExtractor);

    const observed: RagIndexingProgress[] = [];
    const unsub = store.subscribe((state, prev) => {
      if (state.ragIndexingProgress !== prev.ragIndexingProgress && state.ragIndexingProgress) {
        observed.push(state.ragIndexingProgress);
      }
    });

    const fakeFile = new File(['%PDF-1.4 mock'], 'apostila-constitucional.pdf', {
      type: 'application/pdf',
    });

    await store.getState().indexStudyMaterialFile(fakeFile);
    unsub();

    expect(observed.map((p) => [p.stage, p.percent, p.active])).toEqual([
      ['extracting', 25, true],
      ['chunking', 55, true],
      ['saving', 85, true],
      ['done', 100, false],
    ]);
    expect(observed[0].materialTitle).toBe('apostila-constitucional');
  });

  it('sets stage = error and active = false when indexing fails and dismissRagIndexingToast clears state', async () => {
    const root = createStudyAppCompositionRoot();
    const store = createSupportingFlowsStore(root);

    await expect(
      store.getState().indexStudyMaterial({
        id: 'mat-err',
        title: 'Material Vazio',
        extractedText: '   ',
      }),
    ).rejects.toThrow();

    const errProgress = store.getState().ragIndexingProgress;
    expect(errProgress).not.toBeNull();
    expect(errProgress?.stage).toBe('error');
    expect(errProgress?.active).toBe(false);
    expect(errProgress?.percent).toBe(0);
    expect(errProgress?.materialTitle).toBe('Material Vazio');

    store.getState().dismissRagIndexingToast();
    expect(store.getState().ragIndexingProgress).toBeNull();
  });
});
