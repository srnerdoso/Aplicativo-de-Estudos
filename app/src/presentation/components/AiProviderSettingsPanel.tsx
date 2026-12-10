import React, { FormEvent } from 'react';
import type {
  LocalAiProvider,
  OllamaRuntimeOptions,
  ResolvedOllamaRuntimeOptions,
} from '../../domain/settings/LocalDeviceSettings';
import {
  DEFAULT_OLLAMA_NUM_CTX,
  DEFAULT_OLLAMA_NUM_PREDICT,
  OLLAMA_NUM_CTX_MIN,
  OLLAMA_NUM_CTX_MAX,
  OLLAMA_NUM_PREDICT_MIN,
  OLLAMA_NUM_PREDICT_MAX,
  OLLAMA_NUM_THREAD_MIN,
  OLLAMA_NUM_THREAD_MAX,
  OLLAMA_NUM_GPU_MIN,
  OLLAMA_NUM_GPU_MAX,
} from '../../domain/settings/LocalDeviceSettings';
import type { AiApiTier } from '../../domain/ai/curatedGeminiModels';
import {
  SemanticStatusBadge,
  SemanticStatusKind,
} from '../design-system/SemanticStatusBadge';
import { GeminiApiKeyInputField } from './GeminiApiKeyInputField';
import { resolveOllamaModelSupportsTools } from '../../infrastructure/ai/TauriGeminiAiProvider';
import {
  formatOllamaModelOptionLabel,
  OllamaToolsWarningPopover,
} from './OllamaToolsWarningPopover';

export interface AiModelOption {
  readonly id: string;
  readonly displayName: string;
  readonly supportsTools?: boolean | null;
  readonly capabilities?: ReadonlyArray<string>;
}

export interface AiProviderStatusBadgeInfo {
  readonly kind: SemanticStatusKind;
  readonly label: string;
}

export function resolveAiProviderStatusBadge(params: {
  readonly aiProvider: LocalAiProvider;
  readonly hasConfiguredAiKey: boolean;
  readonly ollamaModel: string;
}): AiProviderStatusBadgeInfo {
  if (params.aiProvider === 'ollama') {
    const trimmed = params.ollamaModel.trim();
    if (trimmed.length > 0) {
      return {
        kind: 'correct',
        label: `Ollama local pronto (${trimmed})`,
      };
    }
    return {
      kind: 'moderate_weak_point',
      label: 'Selecione um modelo Ollama local',
    };
  }

  return params.hasConfiguredAiKey
    ? { kind: 'correct', label: 'Chave API configurada no cofre local' }
    : { kind: 'moderate_weak_point', label: 'Nenhuma chave configurada' };
}

export interface AiProviderSettingsPanelProps {
  readonly aiProvider: LocalAiProvider;
  readonly ollamaBaseUrl: string;
  readonly ollamaModel: string;
  readonly ollamaModels: readonly AiModelOption[];
  readonly isLoadingOllamaModels: boolean;
  readonly ollamaError: string | null;
  readonly ollamaFallbackOnQuota: boolean;
  readonly ollamaOptions?: ResolvedOllamaRuntimeOptions;
  readonly aiApiTier: AiApiTier;
  readonly globalAiModel: string;
  readonly availableAiModels: readonly AiModelOption[];
  readonly hasConfiguredAiKey: boolean;
  readonly apiKeyInput: string;
  readonly credentialError: string | null;
  readonly apiKeyFeedback: string | null;
  readonly onChangeAiProvider: (provider: LocalAiProvider) => void;
  readonly onChangeOllamaBaseUrl: (url: string) => void;
  readonly onChangeOllamaModel: (model: string) => void;
  readonly onRefreshOllamaModels: () => void | Promise<void>;
  readonly onToggleOllamaFallback: (enabled: boolean) => void;
  readonly onChangeOllamaOptions?: (options: OllamaRuntimeOptions) => void;
  readonly onResetOllamaOptions?: () => void;
  readonly onChangeAiApiTier: (tier: AiApiTier) => void;
  readonly onChangeGlobalAiModel: (model: string) => void;
  readonly onChangeApiKeyInput: (value: string) => void;
  readonly onSaveApiKey: (e: FormEvent) => void | Promise<void>;
  readonly onRemoveApiKey: () => void | Promise<void>;
}

export function parseOptionalOllamaInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '' || !/^-?\d+$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function AiProviderSettingsPanel({
  aiProvider,
  ollamaBaseUrl,
  ollamaModel,
  ollamaModels,
  isLoadingOllamaModels,
  ollamaError,
  ollamaFallbackOnQuota,
  ollamaOptions,
  aiApiTier,
  globalAiModel,
  availableAiModels,
  hasConfiguredAiKey,
  apiKeyInput,
  credentialError,
  apiKeyFeedback,
  onChangeAiProvider,
  onChangeOllamaBaseUrl,
  onChangeOllamaModel,
  onRefreshOllamaModels,
  onToggleOllamaFallback,
  onChangeOllamaOptions,
  onResetOllamaOptions,
  onChangeAiApiTier,
  onChangeGlobalAiModel,
  onChangeApiKeyInput,
  onSaveApiKey,
  onRemoveApiKey,
}: AiProviderSettingsPanelProps): React.ReactElement {
  const statusBadge = resolveAiProviderStatusBadge({
    aiProvider,
    hasConfiguredAiKey,
    ollamaModel,
  });

  const trimmedModel = ollamaModel.trim();
  const hasPersistedCustomModel =
    trimmedModel.length > 0 && !ollamaModels.some((m) => m.id === trimmedModel);

  const renderOllamaFields = (): React.ReactElement => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-1.5">
        <label
          htmlFor="ollama-base-url-input"
          className="block text-xs font-semibold uppercase opacity-75"
        >
          URL do Ollama Local (Loopback)
        </label>
        <input
          id="ollama-base-url-input"
          type="url"
          value={ollamaBaseUrl}
          onChange={(e) => onChangeOllamaBaseUrl(e.target.value)}
          placeholder="http://localhost:11434"
          className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
          style={{ borderColor: 'var(--border-subtle)' }}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="ollama-model-select"
            className="block text-xs font-semibold uppercase opacity-75"
          >
            Modelo Ollama Local
          </label>
          <button
            type="button"
            disabled={isLoadingOllamaModels}
            onClick={() => {
              void onRefreshOllamaModels();
            }}
            className="px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {isLoadingOllamaModels ? 'Buscando...' : 'Atualizar modelos locais'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id="ollama-model-select"
            value={trimmedModel}
            onChange={(e) => onChangeOllamaModel(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-md border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {ollamaModels.length === 0 ? (
              <option value={trimmedModel}>
                {trimmedModel || 'Clique em "Atualizar modelos locais"'}
              </option>
            ) : (
              <>
                {hasPersistedCustomModel && (
                  <option value={trimmedModel}>{trimmedModel} (salvo)</option>
                )}
                {ollamaModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatOllamaModelOptionLabel(m)}
                  </option>
                ))}
              </>
            )}
          </select>
          {resolveOllamaModelSupportsTools(ollamaModels, trimmedModel) === false && (
            <OllamaToolsWarningPopover modelName={trimmedModel} />
          )}
        </div>
        {ollamaError && (
          <p role="alert" className="text-xs" style={{ color: 'var(--status-danger)' }}>
            {ollamaError}
          </p>
        )}
      </div>

      <details
        id="ollama-advanced-settings"
        className="md:col-span-2 rounded-md border p-3 text-xs space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <summary className="cursor-pointer font-semibold select-none">
          Configurações avançadas do modelo local
        </summary>
        <div
          key={JSON.stringify(ollamaOptions ?? {})}
          className="grid grid-cols-2 gap-3 pt-2"
        >
          <div>
            <label htmlFor="ollama-num-ctx-input" className="block font-medium mb-1">
              Contexto (num_ctx)
            </label>
            <input
              id="ollama-num-ctx-input"
              type="number"
              min={OLLAMA_NUM_CTX_MIN}
              max={OLLAMA_NUM_CTX_MAX}
              defaultValue={ollamaOptions?.numCtx ?? DEFAULT_OLLAMA_NUM_CTX}
              onBlur={(e) => {
                const parsed = parseOptionalOllamaInt(e.target.value);
                if (parsed !== undefined) {
                  onChangeOllamaOptions?.({ ...ollamaOptions, numCtx: parsed });
                }
              }}
              className="w-full px-2 py-1.5 rounded border text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
          <div>
            <label htmlFor="ollama-num-predict-input" className="block font-medium mb-1">
              Máx. tokens (num_predict)
            </label>
            <input
              id="ollama-num-predict-input"
              type="number"
              min={OLLAMA_NUM_PREDICT_MIN}
              max={OLLAMA_NUM_PREDICT_MAX}
              defaultValue={ollamaOptions?.numPredict ?? DEFAULT_OLLAMA_NUM_PREDICT}
              onBlur={(e) => {
                const parsed = parseOptionalOllamaInt(e.target.value);
                if (parsed !== undefined) {
                  onChangeOllamaOptions?.({ ...ollamaOptions, numPredict: parsed });
                }
              }}
              className="w-full px-2 py-1.5 rounded border text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
          <div>
            <label htmlFor="ollama-num-thread-input" className="block font-medium mb-1">
              Threads CPU (num_thread, vazio = auto)
            </label>
            <input
              id="ollama-num-thread-input"
              type="number"
              min={OLLAMA_NUM_THREAD_MIN}
              max={OLLAMA_NUM_THREAD_MAX}
              placeholder="Automático"
              defaultValue={ollamaOptions?.numThread ?? ''}
              onBlur={(e) => {
                onChangeOllamaOptions?.({
                  ...ollamaOptions,
                  numThread: parseOptionalOllamaInt(e.target.value),
                });
              }}
              className="w-full px-2 py-1.5 rounded border text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
          <div>
            <label htmlFor="ollama-num-gpu-input" className="block font-medium mb-1">
              Camadas GPU (num_gpu, 0 = só CPU)
            </label>
            <input
              id="ollama-num-gpu-input"
              type="number"
              min={OLLAMA_NUM_GPU_MIN}
              max={OLLAMA_NUM_GPU_MAX}
              placeholder="Automático"
              defaultValue={ollamaOptions?.numGpu !== undefined ? ollamaOptions.numGpu : ''}
              onBlur={(e) => {
                onChangeOllamaOptions?.({
                  ...ollamaOptions,
                  numGpu: parseOptionalOllamaInt(e.target.value),
                });
              }}
              className="w-full px-2 py-1.5 rounded border text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
        </div>
        <div className="pt-1 flex justify-end">
          <button
            id="ollama-reset-options-btn"
            type="button"
            onClick={() => onResetOllamaOptions?.()}
            className="px-2.5 py-1 rounded border text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Restaurar padrões
          </button>
        </div>
      </details>
    </div>
  );

  return (
    <div
      className="md:col-span-2 p-5 rounded-xl border space-y-4"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-base">
            Credenciais de IA &amp; Cofre Nativo (BYOK — RF-54..RF-57 / RN-07)
          </h3>
          <p className="text-xs opacity-75 mt-0.5">
            Provedor ativo:{' '}
            {aiProvider === 'ollama'
              ? 'Ollama (Local — Offline)'
              : 'Google Gemini (Nuvem — BYOK)'}
            .
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SemanticStatusBadge kind={statusBadge.kind} />
          <span className="text-xs font-medium">{statusBadge.label}</span>
        </div>
      </div>

      <div
        className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-1.5">
          <label
            htmlFor="ai-provider-select"
            className="block text-xs font-semibold uppercase opacity-75"
          >
            Provedor de IA
          </label>
          <select
            id="ai-provider-select"
            value={aiProvider}
            onChange={(e) =>
              onChangeAiProvider(e.target.value === 'ollama' ? 'ollama' : 'gemini')
            }
            className="w-full px-3 py-2 rounded-md border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value="gemini">Google Gemini (Nuvem — BYOK)</option>
            <option value="ollama">Ollama (Local — Sem chave de API)</option>
          </select>
        </div>
      </div>

      {aiProvider === 'ollama' ? (
        renderOllamaFields()
      ) : (
        <>
          <form onSubmit={onSaveApiKey} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="ai-api-tier-select"
                  className="block text-xs font-semibold uppercase opacity-75"
                >
                  Plano da Chave API
                </label>
                <select
                  id="ai-api-tier-select"
                  value={aiApiTier}
                  onChange={(e) =>
                    onChangeAiApiTier(e.target.value === 'paid' ? 'paid' : 'free')
                  }
                  className="w-full px-3 py-2 rounded-md border text-sm"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <option value="free">Gratuito (Modelos Free)</option>
                  <option value="paid">Pago (Modelos Free + Paid)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="global-ai-model-select"
                  className="block text-xs font-semibold uppercase opacity-75"
                >
                  Modelo Global de IA (RF-57)
                </label>
                <select
                  id="global-ai-model-select"
                  value={globalAiModel}
                  disabled={!hasConfiguredAiKey}
                  onChange={(e) => onChangeGlobalAiModel(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border text-sm"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {availableAiModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.displayName !== model.id
                        ? `${model.displayName} (${model.id})`
                        : model.id}
                    </option>
                  ))}
                </select>

                {!hasConfiguredAiKey && (
                  <p className="text-xs opacity-75">
                    Configure a chave para selecionar o modelo de IA.
                  </p>
                )}
              </div>
            </div>

            <GeminiApiKeyInputField
              value={apiKeyInput}
              hasConfiguredAiKey={hasConfiguredAiKey}
              onChange={onChangeApiKeyInput}
              onRemove={onRemoveApiKey}
            />
          </form>

          <p className="text-xs opacity-75">
            Aviso de Segurança (RN-07 / SEC-01): Chaves de API nunca são gravadas no banco
            SQLite, em logs de telemetria ou na sincronização em nuvem.
          </p>

          {credentialError && (
            <p
              role="alert"
              className="text-xs font-semibold"
              style={{ color: 'var(--status-danger)' }}
            >
              {credentialError}
            </p>
          )}
          {apiKeyFeedback && !credentialError && (
            <p
              role="status"
              className="text-xs font-semibold"
              style={{ color: 'var(--status-success)' }}
            >
              {apiKeyFeedback}
            </p>
          )}

          <div
            className="border-t pt-4 space-y-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <input
                id="ollama-fallback-checkbox"
                type="checkbox"
                checked={ollamaFallbackOnQuota}
                onChange={(e) => onToggleOllamaFallback(e.target.checked)}
                className="w-4 h-4"
              />
              <label htmlFor="ollama-fallback-checkbox" className="text-xs">
                Usar Ollama local automaticamente em caso de erro 429/503 do Gemini
              </label>
            </div>

            {ollamaFallbackOnQuota && (
              <div
                className="p-3.5 rounded-lg border space-y-3"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                {renderOllamaFields()}
                {trimmedModel.length === 0 && (
                  <p
                    role="status"
                    className="text-xs px-3 py-2 rounded-md border"
                    style={{
                      borderColor: 'var(--status-warning)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Selecione um modelo Ollama local para ativar o fallback automático em erros
                    429/503.
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
