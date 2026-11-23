import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FRIENDLY_AI_ERROR,
  parseFriendlyAiError,
  toFriendlyAiError,
} from '../toFriendlyAiError';

describe('toFriendlyAiError', () => {
  it('maps typed Rust AiCommandError objects without leaking raw JSON', () => {
    expect(
      parseFriendlyAiError({
        code: 'InvalidKey',
        message: 'Chave de API Gemini inválida. Verifique em Sync & Ajustes.',
      }),
    ).toEqual({
      code: 'InvalidKey',
      message: 'Chave de API Gemini inválida. Verifique em Sync & Ajustes.',
      isInvalidKey: true,
    });

    expect(
      toFriendlyAiError({
        code: 'RateLimited',
        message: '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}',
      }),
    ).toBe('Muitas solicitações em pouco tempo. Aguarde alguns instantes e tente novamente.');
  });

  it('maps raw Google API JSON strings and HTTP error patterns to friendly PT-BR messages', () => {
    const raw429 = new Error(
      'Erro na API Gemini (HTTP 429): {"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED"}}',
    );
    const friendly429 = toFriendlyAiError(raw429);
    expect(friendly429).not.toContain('RESOURCE_EXHAUSTED');
    expect(friendly429).toContain('Muitas solicitações');

    const timeout = parseFriendlyAiError(new Error('Gemini timeout'));
    expect(timeout.code).toBe('Timeout');
    expect(timeout.message).toContain('demorou');

    const invalidKey = parseFriendlyAiError(new Error('HTTP 401 Unauthorized'));
    expect(invalidKey.code).toBe('InvalidKey');
    expect(invalidKey.isInvalidKey).toBe(true);

    const unavailable = parseFriendlyAiError(new Error('HTTP 503 Service Unavailable'));
    expect(unavailable.code).toBe('ServerUnavailable');
  });

  it('returns default fallback for unknown errors', () => {
    expect(toFriendlyAiError(new Error('something completely unexpected'))).toBe(
      DEFAULT_FRIENDLY_AI_ERROR,
    );
    expect(toFriendlyAiError(null)).toBe(DEFAULT_FRIENDLY_AI_ERROR);
  });
});
