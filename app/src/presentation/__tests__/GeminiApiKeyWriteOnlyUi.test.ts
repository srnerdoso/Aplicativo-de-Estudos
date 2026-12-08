import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { createTestingCompositionRoot } from '../../infrastructure/composition/CompositionRoot';
import { canSubmitGeminiApiKey } from '../components/GeminiApiKeyInputField';

describe('App — Gemini API Key Write-Only UI (Issue #66)', () => {
  it('renderiza #gemini-api-key-input em sync_settings com type=password, autocomplete=off, submit disabled e sem Mostrar/Ocultar', () => {
    const compositionRoot = createTestingCompositionRoot({ deviceId: 'ui-gemini-key-66' });
    const html = renderToStaticMarkup(
      React.createElement<NonNullable<React.ComponentProps<typeof App>>>(App, {
        compositionRoot,
        initialSection: 'sync_settings',
      }),
    );

    expect(html).toMatch(/id="gemini-api-key-input"[^>]*type="password"/);
    expect(html).toMatch(/id="gemini-api-key-input"[^>]*autocomplete="off"/i);
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Salvar Chave no Cofre Local<\/button>/,
    );
    expect(html).not.toContain('>Mostrar</button>');
    expect(html).not.toContain('>Ocultar</button>');
  });

  it('App.tsx não contém estado showApiKey ou setShowApiKey e aplica guard canSubmitGeminiApiKey em handleSaveApiKey', () => {
    const appSource = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf-8');
    expect(appSource).not.toContain('showApiKey');
    expect(appSource).not.toContain('setShowApiKey');
    expect(appSource).toMatch(
      /handleSaveApiKey[\s\S]*?if\s*\(\s*!canSubmitGeminiApiKey\(apiKeyInput\)\s*\)\s*return;[\s\S]*?saveAiApiKey\(/,
    );
  });

  it('canSubmitGeminiApiKey bloqueia submissão com input vazio ou apenas espaços', () => {
    expect(canSubmitGeminiApiKey('')).toBe(false);
    expect(canSubmitGeminiApiKey('   \t\n  ')).toBe(false);
    expect(canSubmitGeminiApiKey('AIzaSyValidKey123456')).toBe(true);
  });
});
