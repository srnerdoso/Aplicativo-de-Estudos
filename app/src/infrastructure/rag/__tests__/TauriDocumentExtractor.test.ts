import { describe, it, expect, vi } from 'vitest';
import { TauriDocumentExtractor } from '../TauriDocumentExtractor';
import { createStudyAppCompositionRoot } from '../../composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';

describe('TauriDocumentExtractor', () => {
  it('invokes rag_extract_document_text in Tauri runtime with raw Uint8Array body and URI-encoded x-file-name header', async () => {
    const invokeMock = vi.fn().mockResolvedValue({
      format: 'pdf',
      extractedText: 'Conteúdo extraído do PDF',
      contentSha256: 'abc123',
      fileSizeBytes: 4,
    });

    const extractor = new TauriDocumentExtractor({
      isTauri: () => true,
      invokeFn: invokeMock,
    });

    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const fileName = 'Direito_Constitucional_Revisão.pdf';
    const result = await extractor.extractFromFile({
      name: fileName,
      bytes,
    });

    expect(invokeMock).toHaveBeenCalledWith('rag_extract_document_text', bytes, {
      headers: {
        'x-file-name': encodeURIComponent(fileName),
      },
    });
    expect(invokeMock.mock.calls[0][1]).toBe(bytes);
    expect(result.format).toBe('pdf');
    expect(result.extractedText).toBe('Conteúdo extraído do PDF');
    expect(result.charCount).toBe(24);
  });

  it('extracts .md and .txt directly via TextDecoder outside Tauri runtime', async () => {
    const extractor = new TauriDocumentExtractor({
      isTauri: () => false,
    });

    const mdBytes = new TextEncoder().encode('# Artigo 5º\nTodos são iguais perante a lei.');
    const mdResult = await extractor.extractFromFile({
      name: 'resumo.md',
      bytes: mdBytes,
    });

    expect(mdResult.format).toBe('md');
    expect(mdResult.extractedText).toContain('Todos são iguais perante a lei.');
    expect(mdResult.charCount).toBeGreaterThan(0);

    const txtBytes = new TextEncoder().encode('Anotações de Direito Administrativo');
    const txtResult = await extractor.extractFromFile({
      name: 'notas.txt',
      bytes: txtBytes,
    });

    expect(txtResult.format).toBe('txt');
    expect(txtResult.extractedText).toBe('Anotações de Direito Administrativo');
  });

  it('rejects .pdf and .docx outside Tauri runtime with a clear message', async () => {
    const extractor = new TauriDocumentExtractor({
      isTauri: () => false,
    });

    await expect(
      extractor.extractFromFile({ name: 'apostila.pdf', bytes: new Uint8Array([1, 2, 3]) }),
    ).rejects.toThrow(/desktop|Tauri/i);

    await expect(
      extractor.extractFromFile({ name: 'resumo.docx', bytes: new Uint8Array([1, 2, 3]) }),
    ).rejects.toThrow(/desktop|Tauri/i);
  });
});

describe('SupportingFlowsStore RAG material indexing & file upload', () => {
  it('updates studyMaterials, ragSuccessMessage, and handles deduplication on indexStudyMaterial', async () => {
    const root = createStudyAppCompositionRoot('dev-test');
    const store = createSupportingFlowsStore(root);

    await store.getState().indexStudyMaterial({
      id: 'mat-1',
      title: 'Direito Constitucional',
      extractedText: 'Art. 5º Todos são iguais perante a lei.',
    });

    expect(store.getState().studyMaterials).toHaveLength(1);
    expect(store.getState().studyMaterials[0].title).toBe('Direito Constitucional');
    expect(store.getState().ragSuccessMessage).toContain('indexado');
    expect(store.getState().ragError).toBeNull();

    // Submitting identical content triggers deduplication friendly message
    await store.getState().indexStudyMaterial({
      id: 'mat-2',
      title: 'Direito Constitucional Duplicado',
      extractedText: 'Art. 5º Todos são iguais perante a lei.',
    });

    expect(store.getState().studyMaterials).toHaveLength(1);
    expect(store.getState().ragSuccessMessage).toContain('já estava indexado');
  });

  it('indexes a File via indexStudyMaterialFile and auto-derives title from filename', async () => {
    const root = createStudyAppCompositionRoot('dev-test');
    const extractor = new TauriDocumentExtractor({ isTauri: () => false });
    const store = createSupportingFlowsStore(root, undefined, undefined, extractor);

    const fileContent = '# Controle de Constitucionalidade\nADI e ADC no STF.';
    const fakeFile = {
      name: 'Controle_Constitucionalidade.md',
      size: fileContent.length,
      arrayBuffer: async () => new TextEncoder().encode(fileContent).buffer,
    } as unknown as File;

    await store.getState().indexStudyMaterialFile(fakeFile);

    const state = store.getState();
    expect(state.studyMaterials).toHaveLength(1);
    expect(state.studyMaterials[0].title).toBe('Controle_Constitucionalidade');
    expect(state.studyMaterials[0].format).toBe('md');
    expect(state.ragSuccessMessage).toContain('Controle_Constitucionalidade');
    expect(state.ragError).toBeNull();
  });

  it('hydrates studyMaterials via loadStudyMaterials', async () => {
    const root = createStudyAppCompositionRoot('dev-test');
    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-preloaded',
      title: 'Material Pré-carregado',
      format: 'txt',
      filePath: 'materials/pre.txt',
      contentSha256: 'sha-preloaded',
      fileSizeBytes: 30,
      associations: [],
      extractedText: 'Conteúdo pré-carregado no repositório.',
    });

    const store = createSupportingFlowsStore(root);
    expect(store.getState().studyMaterials).toHaveLength(0);

    await store.getState().loadStudyMaterials();
    expect(store.getState().studyMaterials).toHaveLength(1);
    expect(store.getState().studyMaterials[0].title).toBe('Material Pré-carregado');
  });
});
