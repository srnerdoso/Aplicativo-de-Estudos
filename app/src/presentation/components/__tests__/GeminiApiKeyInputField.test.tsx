import React from 'react';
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

    expect(html).toContain('id="gemini-api-key-input"');
    expect(html).toContain('type="password"');
    expect(html).toMatch(/autocomplete="off"/i);
    expect(html).toContain(`placeholder="${EMPTY_GEMINI_KEY_PLACEHOLDER}"`);
    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
    expect(html).toContain('disabled=""');
    expect(html).toContain('Salvar Chave no Cofre Local');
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

    expect(html).toContain('type="password"');
    expect(html).toContain(`placeholder="${CONFIGURED_GEMINI_KEY_PLACEHOLDER}"`);
    expect(html).not.toContain('••••••••••••••••');
    expect(html).not.toContain('Mostrar');
    expect(html).not.toContain('Ocultar');
    expect(html).toContain('disabled=""');
    expect(html).toContain('Remover Chave');
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Remover Chave<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Remover Chave<\/button>/);
  });

  it('mantém submit disabled para whitespace-only e habilita para valor não vazio', () => {
    const whitespaceHtml = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value="   "
        hasConfiguredAiKey={false}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(whitespaceHtml).toContain('disabled=""');

    const validHtml = renderToStaticMarkup(
      <GeminiApiKeyInputField
        value="AIzaSyReplacementKey12345"
        hasConfiguredAiKey={true}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

    expect(validHtml).toContain('type="password"');
    expect(validHtml).not.toContain('Mostrar');
    expect(validHtml).not.toContain('Ocultar');
    expect(validHtml).not.toContain('disabled=""');
    expect(validHtml).toContain('Salvar Chave no Cofre Local');
  });
});
