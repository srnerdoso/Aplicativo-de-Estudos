import React from 'react';

export const CONFIGURED_GEMINI_KEY_PLACEHOLDER =
  'Chave configurada no cofre — digite uma nova para substituir';
export const EMPTY_GEMINI_KEY_PLACEHOLDER = 'AIza...';

export function canSubmitGeminiApiKey(rawInput: string): boolean {
  return rawInput.trim().length > 0;
}

export interface GeminiApiKeyInputFieldProps {
  readonly value: string;
  readonly hasConfiguredAiKey: boolean;
  readonly onChange: (value: string) => void;
  readonly onRemove: () => void | Promise<void>;
}

export function GeminiApiKeyInputField({
  value,
  hasConfiguredAiKey,
  onChange,
  onRemove,
}: GeminiApiKeyInputFieldProps): React.ReactElement {
  const canSubmit = canSubmitGeminiApiKey(value);

  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor="gemini-api-key-input" className="block text-xs font-semibold uppercase opacity-75">
          Chave de API Gemini (BYOK)
        </label>
        <input
          id="gemini-api-key-input"
          type="password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={hasConfiguredAiKey ? CONFIGURED_GEMINI_KEY_PLACEHOLDER : EMPTY_GEMINI_KEY_PLACEHOLDER}
          autoComplete="off"
          className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
          style={{ borderColor: 'var(--border-subtle)' }}
        />
      </div>
      <div className="md:col-span-2 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!canSubmit}
          className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
        >
          Salvar Chave no Cofre Local
        </button>
        {hasConfiguredAiKey && (
          <button
            type="button"
            onClick={onRemove}
            className="px-4 py-2 rounded-md border text-sm font-semibold cursor-pointer hover:bg-red-500/10"
            style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
          >
            Remover Chave
          </button>
        )}
      </div>
    </>
  );
}
