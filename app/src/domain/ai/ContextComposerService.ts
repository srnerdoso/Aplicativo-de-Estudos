import { InvariantViolationException } from '../shared/DomainException';

export type RequestedContextKind =
  | 'question'
  | 'user_answer'
  | 'attempt_history'
  | 'performance_summary'
  | 'rag_chunks'
  | 'conversation_window';

export const ALL_REQUESTED_CONTEXT_KINDS: ReadonlyArray<RequestedContextKind> = [
  'question',
  'user_answer',
  'attempt_history',
  'performance_summary',
  'rag_chunks',
  'conversation_window',
] as const;

export interface RagContextChunkSlice {
  readonly materialTitle: string;
  readonly headingPath: string;
  readonly excerpt: string;
}

export interface ConversationTurnSlice {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface ContextSliceInput {
  readonly question?: string;
  readonly userAnswer?: string;
  readonly attemptHistory?: string;
  readonly performanceSummary?: string;
  readonly ragChunks?: ReadonlyArray<RagContextChunkSlice>;
  readonly conversationWindow?: ReadonlyArray<ConversationTurnSlice>;
}

export interface ComposeContextInput {
  readonly requestedContexts: ReadonlyArray<RequestedContextKind>;
  readonly allowedContexts?: ReadonlySet<RequestedContextKind>;
  readonly maxTokenBudget: number;
  readonly maxConversationMessages?: number;
  readonly slices: ContextSliceInput;
}

export interface ContextBundle {
  readonly includedContexts: ReadonlyArray<RequestedContextKind>;
  readonly estimatedTokens: number;
  readonly maxTokenBudget: number;
  readonly truncated: boolean;
  readonly question?: string;
  readonly userAnswer?: string;
  readonly attemptHistory?: string;
  readonly performanceSummary?: string;
  readonly ragChunks: ReadonlyArray<RagContextChunkSlice>;
  readonly conversationWindow: ReadonlyArray<ConversationTurnSlice>;
}

export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

function truncateToTokenBudget(text: string, maxTokens: number): { text: string; truncated: boolean } {
  if (maxTokens <= 0) {
    return { text: '', truncated: text.trim().length > 0 };
  }
  const currentTokens = estimateTokenCount(text);
  if (currentTokens <= maxTokens) {
    return { text, truncated: false };
  }
  const maxChars = Math.max(0, maxTokens * 4);
  return {
    text: text.slice(0, maxChars).trimEnd(),
    truncated: true,
  };
}

/**
 * Domain service responsible for composing the minimal ContextBundle
 * respecting requested/allowed contexts and strict maxTokenBudget (DA-05, AI-08, RN-11, RNF-01).
 */
export class ContextComposerService {
  public static readonly DEFAULT_MAX_TOKEN_BUDGET = 4000;
  public static readonly DEFAULT_MAX_CONVERSATION_MESSAGES = 12;

  public compose(input: ComposeContextInput): ContextBundle {
    if (!Number.isFinite(input.maxTokenBudget) || input.maxTokenBudget <= 0) {
      throw new InvariantViolationException(
        'AI-08',
        `maxTokenBudget must be a positive number, received ${input.maxTokenBudget}`,
      );
    }

    const allowed = input.allowedContexts ?? new Set<RequestedContextKind>(ALL_REQUESTED_CONTEXT_KINDS);
    const effectiveRequested = new Set<RequestedContextKind>(
      input.requestedContexts.filter((kind) => allowed.has(kind)),
    );

    let remainingBudget = Math.floor(input.maxTokenBudget);
    let usedTokens = 0;
    let truncated = false;
    const includedContexts: RequestedContextKind[] = [];

    const tryIncludeText = (
      kind: 'question' | 'user_answer' | 'performance_summary' | 'attempt_history',
      raw: string | undefined,
    ): string | undefined => {
      if (!effectiveRequested.has(kind) || !raw || !raw.trim()) {
        return undefined;
      }
      if (remainingBudget <= 0) {
        truncated = true;
        return undefined;
      }
      const trimmed = raw.trim();
      const result = truncateToTokenBudget(trimmed, remainingBudget);
      if (!result.text) {
        truncated = true;
        return undefined;
      }
      const tokens = estimateTokenCount(result.text);
      usedTokens += tokens;
      remainingBudget = Math.max(0, remainingBudget - tokens);
      if (result.truncated) {
        truncated = true;
      }
      includedContexts.push(kind);
      return result.text;
    };

    const question = tryIncludeText('question', input.slices.question);
    const userAnswer = tryIncludeText('user_answer', input.slices.userAnswer);
    const performanceSummary = tryIncludeText(
      'performance_summary',
      input.slices.performanceSummary,
    );
    const attemptHistory = tryIncludeText('attempt_history', input.slices.attemptHistory);

    const ragChunks: RagContextChunkSlice[] = [];
    if (effectiveRequested.has('rag_chunks') && input.slices.ragChunks && input.slices.ragChunks.length > 0) {
      for (const chunk of input.slices.ragChunks) {
        const chunkText = `${chunk.materialTitle} ${chunk.headingPath} ${chunk.excerpt}`;
        const tokens = estimateTokenCount(chunkText);
        if (tokens === 0) continue;
        if (tokens <= remainingBudget) {
          ragChunks.push(chunk);
          usedTokens += tokens;
          remainingBudget -= tokens;
        } else if (remainingBudget > 16) {
          const headerTokens = estimateTokenCount(`${chunk.materialTitle} ${chunk.headingPath}`);
          const excerptBudget = remainingBudget - headerTokens;
          if (excerptBudget > 8) {
            const clipped = truncateToTokenBudget(chunk.excerpt, excerptBudget);
            if (clipped.text) {
              ragChunks.push({
                ...chunk,
                excerpt: clipped.text,
              });
              const actualTokens = estimateTokenCount(
                `${chunk.materialTitle} ${chunk.headingPath} ${clipped.text}`,
              );
              usedTokens += actualTokens;
              remainingBudget = Math.max(0, remainingBudget - actualTokens);
            }
          }
          truncated = true;
          break;
        } else {
          truncated = true;
          break;
        }
      }
      if (ragChunks.length > 0) {
        includedContexts.push('rag_chunks');
      }
    }

    const conversationWindow: ConversationTurnSlice[] = [];
    if (
      effectiveRequested.has('conversation_window') &&
      input.slices.conversationWindow &&
      input.slices.conversationWindow.length > 0
    ) {
      const maxMsgs =
        input.maxConversationMessages ?? ContextComposerService.DEFAULT_MAX_CONVERSATION_MESSAGES;
      const recent = input.slices.conversationWindow.slice(-Math.max(1, maxMsgs));
      if (recent.length < input.slices.conversationWindow.length) {
        truncated = true;
      }

      // Include most recent messages first so we preserve immediate conversational context
      const selectedReversed: ConversationTurnSlice[] = [];
      for (let i = recent.length - 1; i >= 0; i--) {
        const turn = recent[i];
        const tokens = estimateTokenCount(turn.content);
        if (tokens === 0) continue;
        if (tokens <= remainingBudget) {
          selectedReversed.push(turn);
          usedTokens += tokens;
          remainingBudget -= tokens;
        } else {
          truncated = true;
          break;
        }
      }
      selectedReversed.reverse();
      conversationWindow.push(...selectedReversed);
      if (conversationWindow.length > 0) {
        includedContexts.push('conversation_window');
      }
    }

    return {
      includedContexts,
      estimatedTokens: usedTokens,
      maxTokenBudget: Math.floor(input.maxTokenBudget),
      truncated,
      ...(question !== undefined ? { question } : {}),
      ...(userAnswer !== undefined ? { userAnswer } : {}),
      ...(attemptHistory !== undefined ? { attemptHistory } : {}),
      ...(performanceSummary !== undefined ? { performanceSummary } : {}),
      ragChunks,
      conversationWindow,
    };
  }
}
