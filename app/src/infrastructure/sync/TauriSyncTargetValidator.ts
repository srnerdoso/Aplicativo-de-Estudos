import {
  SyncProviderId,
  getSyncProviderDescriptor,
  isValidSyncTargetLabel,
} from './SyncProviderRegistry';

export interface SyncTargetValidationResult {
  readonly valid: boolean;
  readonly normalizedTarget?: string;
  readonly reason?: string;
}

export interface ISyncTargetValidatorPort {
  validate(providerId: SyncProviderId, targetLabel: string): Promise<SyncTargetValidationResult>;
}

interface RustSyncFolderValidationResult {
  valid: boolean;
  normalizedPath?: string | null;
  reason?: string | null;
}

type TauriInvokeFn = <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;

function detectTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export class TauriSyncTargetValidator implements ISyncTargetValidatorPort {
  private readonly isTauriFn: () => boolean;
  private readonly invokeFn?: TauriInvokeFn;

  constructor(deps?: {
    isTauri?: () => boolean;
    invokeFn?: TauriInvokeFn;
  }) {
    this.isTauriFn = deps?.isTauri ?? detectTauriRuntime;
    this.invokeFn = deps?.invokeFn;
  }

  public async validate(
    providerId: SyncProviderId,
    targetLabel: string
  ): Promise<SyncTargetValidationResult> {
    const trimmed = typeof targetLabel === 'string' ? targetLabel.trim() : '';
    if (trimmed.length === 0) {
      return {
        valid: false,
        reason: 'Informe a pasta ou conta de destino antes de conectar a sincronização.',
      };
    }

    if (!isValidSyncTargetLabel(providerId, trimmed)) {
      const descriptor = getSyncProviderDescriptor(providerId);
      return {
        valid: false,
        reason: descriptor
          ? `Informe um destino específico em vez do nome do provedor ("${descriptor.label}").`
          : 'Informe um destino válido para a sincronização.',
      };
    }

    if (providerId === 'local_folder' && this.isTauriFn()) {
      try {
        const invoke = await this.resolveInvokeFn();
        const result = await invoke<RustSyncFolderValidationResult>('sync_validate_local_folder', {
          path: trimmed,
        });
        if (!result.valid) {
          return {
            valid: false,
            reason:
              result.reason?.trim() ||
              'A pasta informada não é válida ou não possui permissão de escrita.',
          };
        }
        return {
          valid: true,
          normalizedTarget: result.normalizedPath?.trim() || trimmed,
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Falha ao validar a pasta local no sistema.';
        return {
          valid: false,
          reason: message,
        };
      }
    }

    return {
      valid: true,
      normalizedTarget: trimmed,
    };
  }

  private async resolveInvokeFn(): Promise<TauriInvokeFn> {
    if (this.invokeFn) {
      return this.invokeFn;
    }
    const mod = await import('@tauri-apps/api/core');
    return <T>(cmd: string, args: Record<string, unknown>) => mod.invoke<T>(cmd, args);
  }
}
