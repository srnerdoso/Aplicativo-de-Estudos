import { invoke } from '@tauri-apps/api/core';
import type { TauriInvokeFn } from '../security/TauriCredentialVault';
import { IAiModelCatalogPort, AiModelCatalogResult } from '../../domain/ai/IAiModelCatalogPort';
import { createAiModelDescriptor } from '../../domain/ai/AiModelDescriptor';

interface RustAiModelInfo {
  readonly id: string;
  readonly name?: string;
  readonly displayName: string;
  readonly description: string;
  readonly inputTokenLimit: number;
  readonly outputTokenLimit: number;
  readonly supportedGenerationMethods?: string[];
}

interface RustAiModelCatalogResponse {
  readonly provider: string;
  readonly models: RustAiModelInfo[];
  readonly fetchedAtEpochSecs?: number | null;
  readonly stale: boolean;
  readonly warning?: string | null;
}

export class TauriAiModelCatalogAdapter implements IAiModelCatalogPort {
  constructor(private readonly invokeFn: TauriInvokeFn = invoke) {}

  public async getCatalog(forceRefresh = false): Promise<AiModelCatalogResult> {
    const raw = await this.invokeFn<RustAiModelCatalogResponse>('ai_get_model_catalog', { forceRefresh });
    const models = (raw.models || []).map((m) =>
      createAiModelDescriptor({
        id: m.id,
        displayName: m.displayName,
        description: m.description,
        inputTokenLimit: m.inputTokenLimit,
        outputTokenLimit: m.outputTokenLimit,
      }),
    );
    return {
      provider: raw.provider,
      models,
      fetchedAtEpochSecs: raw.fetchedAtEpochSecs ?? null,
      stale: Boolean(raw.stale),
      warning: raw.warning ?? null,
    };
  }

  public async clearCatalogCache(): Promise<void> {
    await this.invokeFn<void>('ai_clear_model_catalog');
  }
}
