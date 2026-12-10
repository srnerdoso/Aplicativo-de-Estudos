import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../../../App';
import { createTestingCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import {
  AiProviderSettingsPanel,
  AiProviderSettingsPanelProps,
  resolveAiProviderStatusBadge,
} from '../AiProviderSettingsPanel';

function createBaseProps(
  overrides: Partial<AiProviderSettingsPanelProps> = {},
): AiProviderSettingsPanelProps {
  return {
    aiProvider: 'gemini',
    ollamaBaseUrl: 'http://localhost:11434',
    ollamaModel: '',
    ollamaModels: [],
    isLoadingOllamaModels: false,
    ollamaError: null,
    ollamaFallbackOnQuota: false,
    aiApiTier: 'free',
    globalAiModel: 'gemini-2.5-flash',
    availableAiModels: [
      { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' },
    ],
    hasConfiguredAiKey: false,
    apiKeyInput: '',
    credentialError: null,
    apiKeyFeedback: null,
    onChangeAiProvider: vi.fn(),
    onChangeOllamaBaseUrl: vi.fn(),
    onChangeOllamaModel: vi.fn(),
    onRefreshOllamaModels: vi.fn(),
    onToggleOllamaFallback: vi.fn(),
    onChangeAiApiTier: vi.fn(),
    onChangeGlobalAiModel: vi.fn(),
    onChangeApiKeyInput: vi.fn(),
    onSaveApiKey: vi.fn((e) => e.preventDefault()),
    onRemoveApiKey: vi.fn(),
    ...overrides,
  };
}

describe('resolveAiProviderStatusBadge', () => {
  it('returns correct status for gemini with and without configured key', () => {
    expect(
      resolveAiProviderStatusBadge({
        aiProvider: 'gemini',
        hasConfiguredAiKey: true,
        ollamaModel: '',
      }),
    ).toEqual({
      kind: 'correct',
      label: 'Chave API configurada no cofre local',
    });

    expect(
      resolveAiProviderStatusBadge({
        aiProvider: 'gemini',
        hasConfiguredAiKey: false,
        ollamaModel: '',
      }),
    ).toEqual({
      kind: 'moderate_weak_point',
      label: 'Nenhuma chave configurada',
    });
  });

  it('returns correct status for ollama with valid model and moderate_weak_point for whitespace-only', () => {
    expect(
      resolveAiProviderStatusBadge({
        aiProvider: 'ollama',
        hasConfiguredAiKey: false,
        ollamaModel: '  llama3.2:latest  ',
      }),
    ).toEqual({
      kind: 'correct',
      label: 'Ollama local pronto (llama3.2:latest)',
    });

    expect(
      resolveAiProviderStatusBadge({
        aiProvider: 'ollama',
        hasConfiguredAiKey: true,
        ollamaModel: '   ',
      }),
    ).toEqual({
      kind: 'moderate_weak_point',
      label: 'Selecione um modelo Ollama local',
    });
  });
});

describe('AiProviderSettingsPanel — Conditional Rendering (#65)', () => {
  it('State 1 (ollama): renders Ollama fields and hides all Gemini/BYOK controls, fallback checkbox, and stale Gemini feedback', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'llama3.2:latest',
          ollamaModels: [{ id: 'llama3.2:latest', displayName: 'llama3.2:latest' }],
          ollamaError: 'Ollama offline',
          hasConfiguredAiKey: false,
          credentialError: 'Erro de chave Gemini stale',
          apiKeyFeedback: 'Feedback Gemini stale',
        })}
      />,
    );

    expect(html).toContain('id="ai-provider-select"');
    expect(html).toContain('id="ollama-base-url-input"');
    expect(html).toContain('id="ollama-model-select"');
    expect(html).toContain('Atualizar modelos locais');
    expect(html).toContain('Ollama local pronto (llama3.2:latest)');
    expect(html).toMatch(/<p[^>]*role="alert"[^>]*>Ollama offline<\/p>/);

    expect(html).not.toContain('Nenhuma chave configurada');
    expect(html).not.toContain('id="ai-api-tier-select"');
    expect(html).not.toContain('id="global-ai-model-select"');
    expect(html).not.toContain('id="gemini-api-key-input"');
    expect(html).not.toContain('Salvar Chave no Cofre Local');
    expect(html).not.toContain('Remover Chave');
    expect(html).not.toContain('Aviso de Segurança (RN-07 / SEC-01)');
    expect(html).not.toContain('id="ollama-fallback-checkbox"');
    expect(html).not.toContain('Erro de chave Gemini stale');
    expect(html).not.toContain('Feedback Gemini stale');
  });

  it('State 2 (gemini without fallback): renders Gemini write-only controls and unchecked fallback, hides Ollama fields and stale ollamaError', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'gemini',
          ollamaFallbackOnQuota: false,
          ollamaError: 'Erro Ollama stale',
        })}
      />,
    );

    expect(html).toContain('Nenhuma chave configurada');
    expect(html).toContain('id="ai-provider-select"');
    expect(html).toContain('id="ai-api-tier-select"');
    expect(html).toContain('id="global-ai-model-select"');
    expect(html).toContain('id="gemini-api-key-input"');
    expect(html).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(html).toContain('Salvar Chave no Cofre Local');
    expect(html).toContain('Aviso de Segurança (RN-07 / SEC-01)');
    expect(html).toContain('id="ollama-fallback-checkbox"');
    expect(html).not.toMatch(/id="ollama-fallback-checkbox"[^>]*checked=""/);

    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
    expect(html).not.toContain('id="ollama-base-url-input"');
    expect(html).not.toContain('id="ollama-model-select"');
    expect(html).not.toContain('Atualizar modelos locais');
    expect(html).not.toContain('Erro Ollama stale');
    expect(html).not.toContain(
      'Selecione um modelo Ollama local para ativar o fallback automático em erros 429/503.',
    );
  });

  it('State 3 (gemini with fallback): renders Ollama fields, ollamaError, and status callout when model is whitespace-only, hiding callout when model is set', () => {
    const htmlWithoutModel = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'gemini',
          ollamaFallbackOnQuota: true,
          ollamaModel: '   ',
          ollamaError: 'Falha ao conectar no Ollama',
        })}
      />,
    );

    expect(htmlWithoutModel).toMatch(/id="ollama-fallback-checkbox"[^>]*checked=""/);
    expect(htmlWithoutModel).toContain('id="ollama-base-url-input"');
    expect(htmlWithoutModel).toContain('id="ollama-model-select"');
    expect(htmlWithoutModel).toMatch(/<p[^>]*role="alert"[^>]*>Falha ao conectar no Ollama<\/p>/);
    expect(htmlWithoutModel).toMatch(
      /<p[^>]*role="status"[^>]*>Selecione um modelo Ollama local para ativar o fallback automático em erros 429\/503\.<\/p>/,
    );

    const htmlWithModel = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'gemini',
          ollamaFallbackOnQuota: true,
          ollamaModel: 'llama3.2:latest',
          ollamaModels: [{ id: 'llama3.2:latest', displayName: 'llama3.2:latest' }],
        })}
      />,
    );

    expect(htmlWithModel).toMatch(/id="ollama-fallback-checkbox"[^>]*checked=""/);
    expect(htmlWithModel).toContain('id="ollama-base-url-input"');
    expect(htmlWithModel).toContain('id="ollama-model-select"');
    expect(htmlWithModel).not.toContain(
      'Selecione um modelo Ollama local para ativar o fallback automático em erros 429/503.',
    );
  });

  it('preserves persisted ollamaModel as a selected option when absent from fetched ollamaModels list', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'qwen2.5:7b',
          ollamaModels: [
            { id: 'llama3.2:latest', displayName: 'llama3.2:latest' },
            { id: 'mistral:latest', displayName: 'mistral:latest' },
          ],
        })}
      />,
    );

    expect(html).toContain('<option value="qwen2.5:7b" selected="">qwen2.5:7b (salvo)</option>');
    expect(html).toContain('<option value="llama3.2:latest">llama3.2:latest</option>');
    expect(html).toContain('<option value="mistral:latest">mistral:latest</option>');
  });
});

describe('App sync_settings — AiProviderSettingsPanel integration (#65)', () => {
  it('renders conditional Gemini state by default with write-only key input and hides Ollama fields', () => {
    const root = createTestingCompositionRoot({ deviceId: 'ui-ai-provider-65' });
    const html = renderToStaticMarkup(<App compositionRoot={root} initialSection="sync_settings" />);

    expect(html).toContain('id="ai-provider-select"');
    expect(html).toContain('id="ollama-fallback-checkbox"');
    expect(html).not.toMatch(/id="ollama-fallback-checkbox"[^>]*checked=""/);

    expect(html).not.toContain('id="ollama-base-url-input"');
    expect(html).not.toContain('id="ollama-model-select"');

    expect(html).toContain('id="gemini-api-key-input"');
    expect(html).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
  });
});

import { parseOptionalOllamaInt } from '../AiProviderSettingsPanel';

describe('AiProviderSettingsPanel — Ollama Advanced Settings (Issue #69)', () => {
  const baseProps = {
    aiProvider: 'ollama' as const,
    ollamaBaseUrl: 'http://localhost:11434',
    ollamaModel: 'qwen2.5:1.5b',
    ollamaModels: [],
    isLoadingOllamaModels: false,
    ollamaError: null,
    ollamaFallbackOnQuota: false,
    ollamaOptions: { numCtx: 4096, numPredict: 1024, numGpu: 0 },
    aiApiTier: 'free' as const,
    globalAiModel: 'gemini-2.5-flash',
    availableAiModels: [],
    hasConfiguredAiKey: false,
    apiKeyInput: '',
    credentialError: null,
    apiKeyFeedback: null,
    onChangeAiProvider: () => {},
    onChangeOllamaBaseUrl: () => {},
    onChangeOllamaModel: () => {},
    onRefreshOllamaModels: () => {},
    onToggleOllamaFallback: () => {},
    onChangeAiApiTier: () => {},
    onChangeGlobalAiModel: () => {},
    onChangeApiKeyInput: () => {},
    onSaveApiKey: () => {},
    onRemoveApiKey: () => {},
  };

  it('renders collapsed <details id="ollama-advanced-settings"> in Ollama mode with numGpu=0', () => {
    const html = renderToStaticMarkup(<AiProviderSettingsPanel {...baseProps} />);
    expect(html).toContain('id="ollama-advanced-settings"');
    expect(html).not.toContain('<details id="ollama-advanced-settings" open');
    expect(html).toContain('Configurações avançadas do modelo local');
    expect(html).toContain('id="ollama-num-gpu-input"');
    expect(html).toContain('value="0"');
  });

  it('hides ollama-advanced-settings in Gemini mode without fallback', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...baseProps}
        aiProvider="gemini"
        ollamaFallbackOnQuota={false}
      />
    );
    expect(html).not.toContain('id="ollama-advanced-settings"');
  });

  it('parseOptionalOllamaInt parses valid integers and returns undefined for empty/invalid', () => {
    expect(parseOptionalOllamaInt('')).toBeUndefined();
    expect(parseOptionalOllamaInt('   ')).toBeUndefined();
    expect(parseOptionalOllamaInt('0')).toBe(0);
    expect(parseOptionalOllamaInt('8192')).toBe(8192);
  });
});

describe('AiProviderSettingsPanel — Ollama tools capability warning (Issue #71)', () => {
  it('shows warning popover and option suffix in ollama mode when selected model has supportsTools === false', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'gemma3:4b',
          ollamaModels: [
            { id: 'gemma3:4b', displayName: 'gemma3:4b (4B)', supportsTools: false },
            { id: 'qwen2.5:7b', displayName: 'qwen2.5:7b (7B)', supportsTools: true },
          ],
        })}
      />,
    );

    expect(html).toContain('Modelo sem suporte a ferramentas');
    expect(html).toContain('var(--status-warning)');
    expect(html).toContain('(sem suporte a ferramentas)');
  });

  it('shows warning popover in gemini mode with ollamaFallbackOnQuota enabled when selected model lacks tools', () => {
    const html = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'gemini',
          ollamaFallbackOnQuota: true,
          ollamaModel: 'gemma3:4b',
          ollamaModels: [
            { id: 'gemma3:4b', displayName: 'gemma3:4b (4B)', supportsTools: false },
          ],
        })}
      />,
    );

    expect(html).toContain('Modelo sem suporte a ferramentas');
  });

  it('does not show false warning when supportsTools is true, null, or model is absent', () => {
    const htmlTrue = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'qwen2.5:7b',
          ollamaModels: [{ id: 'qwen2.5:7b', displayName: 'qwen2.5:7b (7B)', supportsTools: true }],
        })}
      />,
    );
    expect(htmlTrue).not.toContain('Modelo sem suporte a ferramentas');

    const htmlNull = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'legacy:1b',
          ollamaModels: [{ id: 'legacy:1b', displayName: 'legacy:1b (1B)', supportsTools: null }],
        })}
      />,
    );
    expect(htmlNull).not.toContain('Modelo sem suporte a ferramentas');

    const htmlAbsent = renderToStaticMarkup(
      <AiProviderSettingsPanel
        {...createBaseProps({
          aiProvider: 'ollama',
          ollamaModel: 'custom:1b',
          ollamaModels: [{ id: 'gemma3:4b', displayName: 'gemma3:4b (4B)', supportsTools: false }],
        })}
      />,
    );
    expect(htmlAbsent).not.toContain('Modelo sem suporte a ferramentas');
  });
});
