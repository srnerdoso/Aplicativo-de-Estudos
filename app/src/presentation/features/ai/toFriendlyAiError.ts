export type FriendlyAiErrorCode =
  | 'InvalidKey'
  | 'RateLimited'
  | 'Network'
  | 'Timeout'
  | 'ServerUnavailable'
  | 'BadRequest'
  | 'SafetyBlocked'
  | 'EmptyResponse'
  | 'MalformedResponse'
  | 'Cancelled'
  | 'Unknown';

export interface FriendlyAiErrorInfo {
  readonly code: FriendlyAiErrorCode;
  readonly message: string;
  readonly isInvalidKey: boolean;
}

export const DEFAULT_FRIENDLY_AI_ERROR =
  'Não foi possível obter resposta do Tutor agora. Tente novamente.';

const CODE_MESSAGES: Record<FriendlyAiErrorCode, string> = {
  InvalidKey: 'Chave de API inválida ou não configurada. Verifique em Sync & Ajustes.',
  RateLimited: 'Muitas solicitações em pouco tempo. Aguarde alguns instantes e tente novamente.',
  Network: 'Não foi possível conectar ao serviço de IA. Verifique sua conexão e tente novamente.',
  Timeout: 'O Tutor demorou mais do que o esperado para responder. Tente novamente.',
  ServerUnavailable:
    'O serviço de IA está temporariamente indisponível. Tente novamente em instantes.',
  BadRequest: 'Não foi possível processar sua solicitação. Tente reformular a mensagem.',
  SafetyBlocked:
    'A resposta foi bloqueada pelos filtros de segurança da IA. Reformule a pergunta.',
  EmptyResponse: 'O modelo de IA retornou uma resposta vazia. Tente novamente.',
  MalformedResponse: 'Recebemos uma resposta inesperada do serviço de IA. Tente novamente.',
  Cancelled: 'Geração cancelada pelo usuário.',
  Unknown: DEFAULT_FRIENDLY_AI_ERROR,
};

const VALID_CODES = new Set<string>(Object.keys(CODE_MESSAGES));

function looksLikeRawApiJson(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return true;
  }
  if (
    trimmed.includes('"error"') &&
    (trimmed.includes('"status"') || trimmed.includes('"code"') || trimmed.includes('googleapis'))
  ) {
    return true;
  }
  return false;
}

function extractStructuredError(
  err: unknown,
): { code?: string; message?: string } | null {
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.code === 'string' && VALID_CODES.has(record.code)) {
      return {
        code: record.code,
        message: typeof record.message === 'string' ? record.message : undefined,
      };
    }
    if (err instanceof Error && typeof err.message === 'string') {
      const trimmed = err.message.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          if (typeof parsed.code === 'string' && VALID_CODES.has(parsed.code)) {
            return {
              code: parsed.code,
              message: typeof parsed.message === 'string' ? parsed.message : undefined,
            };
          }
        } catch {
          // ignore JSON parse failure
        }
      }
    }
  }
  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (typeof parsed.code === 'string' && VALID_CODES.has(parsed.code)) {
          return {
            code: parsed.code,
            message: typeof parsed.message === 'string' ? parsed.message : undefined,
          };
        }
      } catch {
        // ignore JSON parse failure
      }
    }
  }
  return null;
}

function inferCodeFromText(text: string): FriendlyAiErrorCode {
  const lower = text.toLowerCase();

  if (
    lower.includes('invalidkey') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('chave de api') ||
    lower.includes('http 401') ||
    lower.includes('http 403') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden')
  ) {
    return 'InvalidKey';
  }
  if (
    lower.includes('ratelimited') ||
    lower.includes('resource_exhausted') ||
    lower.includes('http 429') ||
    lower.includes('too many requests') ||
    lower.includes('quota') ||
    lower.includes('limite de requisições')
  ) {
    return 'RateLimited';
  }
  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('demorou mais') ||
    lower.includes('http 408') ||
    lower.includes('http 504')
  ) {
    return 'Timeout';
  }
  if (
    lower.includes('serverunavailable') ||
    lower.includes('http 500') ||
    lower.includes('http 502') ||
    lower.includes('http 503') ||
    lower.includes('unavailable') ||
    lower.includes('indisponível')
  ) {
    return 'ServerUnavailable';
  }
  if (
    lower.includes('network') ||
    lower.includes('econnrefused') ||
    lower.includes('failed to fetch') ||
    lower.includes('falha de rede') ||
    lower.includes('conexão') ||
    lower.includes('ollama')
  ) {
    return 'Network';
  }
  if (
    lower.includes('safety') ||
    lower.includes('prohibited_content') ||
    lower.includes('blocklist') ||
    lower.includes('políticas de segurança') ||
    lower.includes('filtros de segurança')
  ) {
    return 'SafetyBlocked';
  }
  if (lower.includes('emptyresponse') || lower.includes('resposta vazia')) {
    return 'EmptyResponse';
  }
  if (lower.includes('malformed') || lower.includes('json inválido')) {
    return 'MalformedResponse';
  }
  if (lower.includes('badrequest') || lower.includes('invalid_argument') || lower.includes('http 400')) {
    return 'BadRequest';
  }

  return 'Unknown';
}

export function parseFriendlyAiError(err: unknown): FriendlyAiErrorInfo {
  const structured = extractStructuredError(err);
  if (structured?.code && VALID_CODES.has(structured.code)) {
    const code = structured.code as FriendlyAiErrorCode;
    const candidateMessage = structured.message?.trim();
    const message =
      candidateMessage && !looksLikeRawApiJson(candidateMessage)
        ? candidateMessage
        : CODE_MESSAGES[code];
    return {
      code,
      message,
      isInvalidKey: code === 'InvalidKey',
    };
  }

  const rawText =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : '';

  const code = inferCodeFromText(rawText);
  if (code !== 'Unknown') {
    // Preserve clean PT-BR Ollama/local messages if they don't look like raw JSON
    if (
      rawText.trim().length > 0 &&
      !looksLikeRawApiJson(rawText) &&
      (rawText.toLowerCase().includes('ollama') ||
        rawText.includes('Sync & Ajustes'))
    ) {
      return {
        code,
        message: rawText.trim(),
        isInvalidKey: code === 'InvalidKey',
      };
    }
    return {
      code,
      message: CODE_MESSAGES[code],
      isInvalidKey: code === 'InvalidKey',
    };
  }

  return {
    code: 'Unknown',
    message: DEFAULT_FRIENDLY_AI_ERROR,
    isInvalidKey: false,
  };
}

export function toFriendlyAiError(err: unknown): string {
  return parseFriendlyAiError(err).message;
}
