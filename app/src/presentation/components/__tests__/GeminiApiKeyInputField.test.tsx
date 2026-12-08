import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CONFIGURED_GEMINI_KEY_PLACEHOLDER,
  EMPTY_GEMINI_KEY_PLACEHOLDER,
  GeminiApiKeyInputField,
  canSubmitGeminiApiKey,
} from '../GeminiApiKeyInputField';

describe('canSubmitGeminiApiKey', () => {
  it('rejeita string vazia e apenas espaços em branco', () => {
    expect(canSubmitGeminiApiKey('')).toBe(false);
    expect(canSubmitGeminiApiKey('   \t\n  ')).toBe(false);
  });

  it('aceita chave não vazia com ou sem espaços nas bordas', () => {
    expect(canSubmitGeminiApiKey('AIzaSyValidKey123456')).toBe(true);
    expect(canSubmitGeminiApiKey('  AIzaSyValidKey123456  ')).toBe(true);
  });
});

describe('GeminiApiKeyInputField', () => {
  it('renderiza estado não configurado e vazio com type=password, placeholder vazio, submit disabled e sem Mostrar/Ocultar ou Remover', () => {
    const html = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value=""
        hasConfiguredAiKey={false}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(html).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(html).toMatch(/id="gemini-api-key-input"[^>]*autocomplete="off"/i);
    expect(html).toContain(`placeholder="${EMPTY_GEMINI_KEY_PLACEHOLDER}"`);
    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );
    expect(html).not.toContain('Remover Chave');
  });

  it('renderiza estado configurado e vazio com placeholder configurado, sem máscara falsa, submit disabled e Remover Chave habilitado', () => {
    const html = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value=""
        hasConfiguredAiKey={true}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(html).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(html).toMatch(/id="gemini-api-key-input"[^>]*autocomplete="off"/i);
    expect(html).toContain(`placeholder="${CONFIGURED_GEMINI_KEY_PLACEHOLDER}"`);
    expect(html).not.toContain('••••••••••••••••');
    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Remover Chave<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Remover Chave<\/button>/);
  });

  it('mantém submit disabled para whitespace-only (inclusive com chave configurada) e habilita para valor não vazio', () => {
    const whitespaceUnconfiguredHtml = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value="   "
        hasConfiguredAiKey={false}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(whitespaceUnconfiguredHtml).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );

    const whitespaceConfiguredHtml = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value={'   \t  '}
        hasConfiguredAiKey={true}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(whitespaceConfiguredHtml).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );
    expect(whitespaceConfiguredHtml).toMatch(/<button[^>]*type="button"[^>]*>Remover Chave<\/button>/);
    expect(whitespaceConfiguredHtml).not.toMatch(/<button[^>]*disabled=""[^>]*>Remover Chave<\/button>/);

    const validHtml = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value="AIzaSyReplacementKey12345"
        hasConfiguredAiKey={true}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(validHtml).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(validHtml).not.toContain('Mostrar');
    expect(validHtml).not.toContain('Ocultar');
    expect(validHtml).not.toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );
    expect(validHtml).toContain('Salvar Chave no Cofre Local');
  });
});
