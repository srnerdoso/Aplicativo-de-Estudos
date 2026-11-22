export const DEFAULT_CONVERSATION_TITLE = 'Nova conversa';
export const SAFE_SPOILER_FALLBACK_TITLE = 'Dúvida sobre questão';
export const MAX_CONVERSATION_TITLE_LENGTH = 60;

const SPOILER_PATTERNS: ReadonlyArray<RegExp> = [
  /\bgabarito\b/i,
  /\bresposta\s+correta\b/i,
  /\balternativa\s+(correta|[a-e])\b/i,
  /\bop[cç][aã]o\s+(correta|[a-e])\b/i,
  /\bletra\s+[a-e]\b/i,
];

function hasSpoilerSignal(text: string): boolean {
  return SPOILER_PATTERNS.some((pattern) => pattern.test(text));
}

function stripMarkdownAndWhitespace(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_~#>]+/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sliceWithoutSplittingSurrogates(text: string, maxUnits: number): string {
  if (text.length <= maxUnits) {
    return text;
  }
  let end = maxUnits;
  // If the last code unit is a high surrogate (0xD800-0xDBFF), back up by 1
  if (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, end);
}

export function truncateConversationTitle(
  text: string,
  maxLength: number = MAX_CONVERSATION_TITLE_LENGTH,
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  if (maxLength <= 1) {
    return '…';
  }
  const budget = maxLength - 1;
  let candidate = sliceWithoutSplittingSurrogates(normalized, budget);
  const lastSpace = candidate.lastIndexOf(' ');
  if (lastSpace >= Math.floor(budget * 0.4)) {
    candidate = candidate.slice(0, lastSpace);
  }
  candidate = candidate.replace(/[\s,;:!?-]+$/u, '').trim();
  if (!candidate) {
    candidate = sliceWithoutSplittingSurrogates(normalized, budget).trim();
  }
  return `${candidate}…`;
}

function stripLeadingGreetings(text: string): string {
  let current = text;
  const greetingPatterns = [
    /^(?:ol[aá]|oi|e\s+a[ií]|bom\s+dia|boa\s+tarde|boa\s+noite|fala|salve|hello|hi)(?=$|[\s,!?.:-])[\s,!?.:-]*/i,
    /^(?:tudo\s+bem|tudo\s+bom|como\s+vai)\??[\s,!?.:-]*/i,
    /^(?:por\s+favor|pfv)(?=$|[\s,!?.:-])[\s,!?.:-]*/i,
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of greetingPatterns) {
      const next = current.replace(pattern, '').trim();
      if (next !== current) {
        current = next;
        changed = true;
      }
    }
  }
  return current;
}

function hasAlphanumericContent(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

function capitalizeFirstLetter(text: string): string {
  if (!text) return text;
  const chars = Array.from(text);
  chars[0] = chars[0].toLocaleUpperCase('pt-BR');
  return chars.join('');
}

export function deriveProvisionalTitle(
  firstUserMessage: string,
  options?: { maxLength?: number; spoilerProtectionActive?: boolean },
): string {
  const maxLength = options?.maxLength ?? MAX_CONVERSATION_TITLE_LENGTH;
  const spoilerProtectionActive = options?.spoilerProtectionActive ?? false;

  const cleaned = stripMarkdownAndWhitespace(firstUserMessage);
  if (!cleaned || !hasAlphanumericContent(cleaned)) {
    return DEFAULT_CONVERSATION_TITLE;
  }

  if (spoilerProtectionActive && hasSpoilerSignal(cleaned)) {
    return SAFE_SPOILER_FALLBACK_TITLE;
  }

  let withoutGreeting = stripLeadingGreetings(cleaned);
  // Strip trailing standalone emoji/symbol clusters and trailing punctuation
  withoutGreeting = withoutGreeting
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+$/gu, '')
    .replace(/^[\s,;:!?.-]+|[\s,;:!?.-]+$/g, '')
    .trim();

  if (!withoutGreeting || !hasAlphanumericContent(withoutGreeting)) {
    const fallbackCleaned = cleaned
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+$/gu, '')
      .trim();
    if (!fallbackCleaned || !hasAlphanumericContent(fallbackCleaned)) {
      return DEFAULT_CONVERSATION_TITLE;
    }
    withoutGreeting = fallbackCleaned;
  }

  if (spoilerProtectionActive && hasSpoilerSignal(withoutGreeting)) {
    return SAFE_SPOILER_FALLBACK_TITLE;
  }

  return truncateConversationTitle(capitalizeFirstLetter(withoutGreeting), maxLength);
}

export function sanitizeAiGeneratedTitle(
  rawTitle: string,
  options?: {
    maxLength?: number;
    spoilerProtectionActive?: boolean;
    fallbackTitle?: string;
  },
): string {
  const maxLength = options?.maxLength ?? MAX_CONVERSATION_TITLE_LENGTH;
  const spoilerProtectionActive = options?.spoilerProtectionActive ?? false;
  const fallbackTitle = options?.fallbackTitle ?? SAFE_SPOILER_FALLBACK_TITLE;

  const stripped = stripMarkdownAndWhitespace(rawTitle)
    .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '')
    .replace(/^t[ií]tulo\s*:\s*/i, '')
    .trim();

  if (!stripped || !hasAlphanumericContent(stripped)) {
    return options?.fallbackTitle ?? DEFAULT_CONVERSATION_TITLE;
  }

  if (spoilerProtectionActive && hasSpoilerSignal(stripped)) {
    return truncateConversationTitle(fallbackTitle, maxLength);
  }

  return truncateConversationTitle(stripped, maxLength);
}
