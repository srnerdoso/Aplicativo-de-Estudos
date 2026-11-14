import { AiModelDescriptor } from './AiModelDescriptor';

export interface AiModelCatalogResult {
  readonly provider: string;
  readonly models: ReadonlyArray<AiModelDescriptor>;
  readonly fetchedAtEpochSecs: number | null;
  readonly stale: boolean;
  readonly warning: string | null;
}

export interface IAiModelCatalogPort {
  getCatalog(forceRefresh?: boolean): Promise<AiModelCatalogResult>;
  clearCatalogCache(): Promise<void>;
}
