export interface FolderPickerOptions {
  title?: string;
  defaultPath?: string;
}

export interface IFolderPickerPort {
  isSupported(): boolean;
  pickDirectory(options?: FolderPickerOptions): Promise<string | null>;
}

export interface DialogOpenOptions {
  directory: boolean;
  multiple: boolean;
  title?: string;
  defaultPath?: string;
}

export type DialogOpenFn = (
  options: DialogOpenOptions,
) => Promise<string | string[] | null>;

export interface TauriFolderPickerDeps {
  isTauri?: boolean;
  openFn?: DialogOpenFn;
}

function detectTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export class TauriFolderPicker implements IFolderPickerPort {
  private readonly isTauriOverride?: boolean;
  private readonly openFn?: DialogOpenFn;

  constructor(deps: TauriFolderPickerDeps = {}) {
    this.isTauriOverride = deps.isTauri;
    this.openFn = deps.openFn;
  }

  isSupported(): boolean {
    if (typeof this.isTauriOverride === 'boolean') {
      return this.isTauriOverride;
    }
    return detectTauriRuntime();
  }

  async pickDirectory(options?: FolderPickerOptions): Promise<string | null> {
    if (!this.isSupported()) {
      return null;
    }

    const openDialog = await this.resolveOpenFn();
    const result = await openDialog({
      directory: true,
      multiple: false,
      title: options?.title,
      defaultPath: options?.defaultPath,
    });

    if (Array.isArray(result)) {
      return result[0] ?? null;
    }

    return result ?? null;
  }

  private async resolveOpenFn(): Promise<DialogOpenFn> {
    if (this.openFn) {
      return this.openFn;
    }

    const mod = await import('@tauri-apps/plugin-dialog');
    return (opts) => mod.open(opts);
  }
}
