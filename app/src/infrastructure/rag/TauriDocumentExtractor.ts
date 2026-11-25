import { StudyMaterialFormat } from '../../domain/rag/StudyMaterialModels';

export interface ExtractedDocument {
  readonly format: StudyMaterialFormat;
  readonly extractedText: string;
  readonly charCount: number;
}

export interface IDocumentExtractorPort {
  extractFromFile(file: { name: string; bytes: Uint8Array }): Promise<ExtractedDocument>;
}

interface TauriExtractResponse {
  format: StudyMaterialFormat;
  extractedText: string;
  contentSha256: string;
  fileSizeBytes: number;
}

type InvokeFn = <T>(
  cmd: string,
  args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
  options?: { headers?: Record<string, string> },
) => Promise<T>;

function defaultIsTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx < 0) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export class TauriDocumentExtractor implements IDocumentExtractorPort {
  private readonly isTauri: () => boolean;
  private readonly invokeFn?: InvokeFn;

  constructor(options?: { isTauri?: () => boolean; invokeFn?: InvokeFn }) {
    this.isTauri = options?.isTauri ?? defaultIsTauriRuntime;
    this.invokeFn = options?.invokeFn;
  }

  public async extractFromFile(file: {
    name: string;
    bytes: Uint8Array;
  }): Promise<ExtractedDocument> {
    const ext = getExtension(file.name);
    const supported = ['pdf', 'docx', 'epub', 'html', 'htm', 'webpage', 'md', 'txt'];
    if (!supported.includes(ext)) {
      throw new Error(
        `Formato não suportado (.${ext || 'desconhecido'}). Envie arquivos .pdf, .docx, .epub, .html, .md ou .txt.`,
      );
    }

    if (this.isTauri()) {
      const invoke = this.invokeFn ?? (await this.loadTauriInvoke());
      const res = await invoke<TauriExtractResponse>('rag_extract_document_text', file.bytes, {
        headers: {
          'x-file-name': encodeURIComponent(file.name),
        },
      });
      return {
        format: res.format,
        extractedText: res.extractedText,
        charCount: res.extractedText.length,
      };
    }

    if (ext === 'md' || ext === 'txt') {
      const extractedText = new TextDecoder('utf-8').decode(file.bytes);
      return {
        format: ext as StudyMaterialFormat,
        extractedText,
        charCount: extractedText.length,
      };
    }

    throw new Error(
      `A extração de arquivos .${ext} requer o aplicativo desktop (runtime Tauri). No modo navegador, envie arquivos .md ou .txt.`,
    );
  }

  private async loadTauriInvoke(): Promise<InvokeFn> {
    const mod = await import('@tauri-apps/api/core');
    return mod.invoke as InvokeFn;
  }
}
