import { IAiModelCatalogPort, AiModelCatalogResult } from '../../domain/ai/IAiModelCatalogPort';
import { DEFAULT_STATIC_AI_MODELS } from '../../domain/ai/AiModelDescriptor';

export class StaticAiModelCatalog implements IAiModelCatalogPort {
  public async getCatalog(_forceRefresh = false): Promise<AiModelCatalogResult> {
    return {
      provider: 'gemini',
      models: DEFAULT_STATIC_AI_MODELS,
      fetchedAtEpochSecs: null,
      stale: false,
      warning: null,
    };
  }

  public async clearCatalogCache(): Promise<void> {
    // No-op for static catalog
  }
}
