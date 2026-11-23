import React, { FormEvent, useEffect, useRef } from 'react';
import { ChatMessage, StagedOperation } from '../../domain/ai/AiDomainModels';
import { AgentActivityStep, formatToolActivityLabel } from '../../application/ai/AiUseCases';
import { MarkdownMessage } from './MarkdownMessage';
import { StagedOperationsPanel } from './StagedOperationsPanel';
import { parseFriendlyAiError } from '../features/ai/toFriendlyAiError';

export interface TutorChatPanelProps {
  readonly messages: ReadonlyArray<ChatMessage>;
  readonly stagedOperations: ReadonlyArray<StagedOperation>;
  readonly activitySteps?: ReadonlyArray<AgentActivityStep>;
  readonly input: string;
  readonly isProcessing?: boolean;
  readonly error?: string | null;
  readonly hasConfiguredAiKey?: boolean;
  readonly onInputChange: (value: string) => void;
  readonly onSendMessage: (message: string) => void | Promise<void>;
  readonly onNewConversation?: () => void;
  readonly onOpenMaterials?: () => void;
  readonly onOpenSettings?: () => void;
  readonly onRetry?: () => void;
  readonly onApproveStagedOperation: (operationId: string) => void | Promise<void>;
  readonly onRejectStagedOperation: (operationId: string) => void | Promise<void>;
}

function TutorAvatar(): React.ReactElement {
  return (
    <div
      aria-hidden="true"
      className="w-8 h-8 rounded-full border shrink-0 flex items-center justify-center font-bold text-sm mt-0.5 select-none"
      style={{
        borderColor: 'color-mix(in srgb, var(--accent-primary) 45%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
        color: 'var(--accent-primary)',
      }}
    >
      S
    </div>
  );
}

function UserAvatar(): React.ReactElement {
  return (
    <div
      aria-hidden="true"
      className="w-8 h-8 rounded-full border shrink-0 flex items-center justify-center mt-0.5 select-none"
      style={{
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-secondary)',
      }}
    >
      <svg
        className="w-4 h-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    </div>
  );
}

function mapStagedOperationsToMessages(
  messages: ReadonlyArray<ChatMessage>,
  stagedOperations: ReadonlyArray<StagedOperation>,
): {
  operationsByMessageIndex: Map<number, StagedOperation[]>;
  unlinkedOperations: StagedOperation[];
} {
  const operationsByMessageIndex = new Map<number, StagedOperation[]>();
  const unlinkedOperations: StagedOperation[] = [];

  if (stagedOperations.length === 0) {
    return { operationsByMessageIndex, unlinkedOperations };
  }

  const assistantEntries = messages
    .map((msg, idx) => ({ msg, idx, timestampMs: Date.parse(msg.timestamp) }))
    .filter((entry) => entry.msg.role !== 'user');

  const assistantIndexById = new Map<string, number>();
  for (const entry of assistantEntries) {
    if (entry.msg.id) {
      assistantIndexById.set(entry.msg.id, entry.idx);
    }
  }

  const lastAssistantIndex =
    assistantEntries.length > 0 ? assistantEntries[assistantEntries.length - 1].idx : -1;

  for (const op of stagedOperations) {
    let targetIndex: number | undefined;

    if (op.messageId) {
      targetIndex = assistantIndexById.get(op.messageId);
    }

    if (targetIndex === undefined && assistantEntries.length > 0 && !op.messageId) {
      const opCreatedMs = Date.parse(op.createdAt);
      if (!Number.isNaN(opCreatedMs)) {
        const matched = assistantEntries.find(
          (entry) => !Number.isNaN(entry.timestampMs) && entry.timestampMs >= opCreatedMs,
        );
        if (matched) {
          targetIndex = matched.idx;
        }
      }

      if (targetIndex === undefined && lastAssistantIndex !== -1) {
        targetIndex = lastAssistantIndex;
      }
    }

    if (targetIndex !== undefined && targetIndex !== -1) {
      const list = operationsByMessageIndex.get(targetIndex) ?? [];
      list.push(op);
      operationsByMessageIndex.set(targetIndex, list);
    } else {
      unlinkedOperations.push(op);
    }
  }

  return { operationsByMessageIndex, unlinkedOperations };
}

export const TutorChatPanel: React.FC<TutorChatPanelProps> = ({
  messages,
  stagedOperations,
  activitySteps = [],
  input,
  isProcessing = false,
  error = null,
  hasConfiguredAiKey = true,
  onInputChange,
  onSendMessage,
  onNewConversation,
  onOpenMaterials,
  onOpenSettings,
  onRetry,
  onApproveStagedOperation,
  onRejectStagedOperation,
}) => {
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastActivityStep = activitySteps[activitySteps.length - 1];

  useEffect(() => {
    const anchor = scrollAnchorRef.current;
    if (anchor && typeof anchor.scrollIntoView === 'function') {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [
    messages.length,
    stagedOperations.length,
    isProcessing,
    activitySteps.length,
    lastActivityStep?.id,
    lastActivityStep?.status,
  ]);

  const { operationsByMessageIndex, unlinkedOperations } = mapStagedOperationsToMessages(
    messages,
    stagedOperations,
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isProcessing) {
      return;
    }
    Promise.resolve(onSendMessage(trimmed)).catch(() => {});
  };

  return (
    <div className="flex flex-col h-[calc(100vh-13.5rem)] min-h-[440px]">
      <div
        role="log"
        aria-label="Mensagens da conversa com o Tutor IA"
        className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-2 pb-4"
      >
        {messages.length === 0 &&
        stagedOperations.length === 0 &&
        !isProcessing &&
        activitySteps.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-3">
            <TutorAvatar />
            <div className="space-y-1 max-w-md">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Inicie uma conversa pedagógica com o Tutor IA.
              </p>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Peça explicações conceituais, analise seu desempenho ou solicite rascunhos de questões e simulados baseados nos seus materiais RAG.
              </p>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg, index) => {
              const isUser = msg.role === 'user';
              const messageOperations = !isUser ? operationsByMessageIndex.get(index) ?? [] : [];

              if (isUser) {
                return (
                  <div key={msg.id || `msg-${index}`} className="flex items-start justify-end gap-3">
                    <div
                      className="rounded-2xl px-4 py-2.5 text-sm font-medium max-w-xl shadow-sm whitespace-pre-wrap leading-relaxed"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-primary-fg)',
                      }}
                    >
                      {msg.content}
                    </div>
                    <UserAvatar />
                  </div>
                );
              }

              return (
                <div key={msg.id || `msg-${index}`} className="flex items-start gap-3">
                  <TutorAvatar />
                  <div
                    className="rounded-2xl border px-5 py-4 max-w-3xl flex-1 min-w-0 space-y-4 text-sm"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <MarkdownMessage content={msg.content} />
                    {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                      <details
                        className="rounded-xl border px-3 py-2 text-xs"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <summary className="cursor-pointer select-none font-medium">
                          {msg.toolsUsed.length}{' '}
                          {msg.toolsUsed.length === 1
                            ? 'ferramenta utilizada'
                            : 'ferramentas utilizadas'}
                        </summary>
                        <ul className="mt-2 space-y-1">
                          {msg.toolsUsed.map((toolName) => (
                            <li
                              key={toolName}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span>{formatToolActivityLabel(toolName, 'done')}</span>
                              <code
                                className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {toolName}
                              </code>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {messageOperations.length > 0 && (
                      <StagedOperationsPanel
                        embedded
                        operations={messageOperations}
                        isProcessing={isProcessing}
                        onApprove={onApproveStagedOperation}
                        onReject={onRejectStagedOperation}
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {unlinkedOperations.length > 0 && (
              <div className="flex items-start gap-3">
                <TutorAvatar />
                <div
                  className="rounded-2xl border px-5 py-4 max-w-3xl flex-1 min-w-0 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <StagedOperationsPanel
                    embedded
                    operations={unlinkedOperations}
                    isProcessing={isProcessing}
                    onApprove={onApproveStagedOperation}
                    onReject={onRejectStagedOperation}
                  />
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="flex items-start gap-3" aria-live="polite">
                <TutorAvatar />
                <div
                  className="rounded-2xl border px-4 py-3 text-xs font-medium max-w-2xl flex-1 min-w-0"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {activitySteps.length === 0 ? (
                    'Pensando...'
                  ) : (
                    <ul className="space-y-1.5" aria-label="Progresso do Tutor IA">
                      {activitySteps.map((step) => {
                        const statusColor =
                          step.status === 'done'
                            ? 'var(--status-success)'
                            : step.status === 'error'
                              ? 'var(--status-danger)'
                              : 'var(--accent-primary)';
                        return (
                          <li
                            key={step.id}
                            className="flex items-center gap-2 text-xs leading-snug"
                            style={{
                              color:
                                step.status === 'running'
                                  ? 'var(--text-primary)'
                                  : 'var(--text-muted)',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="inline-flex items-center justify-center w-3.5 h-3.5 shrink-0"
                              style={{ color: statusColor }}
                            >
                              {step.status === 'running' ? (
                                <svg
                                  className="w-3.5 h-3.5 animate-spin"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                >
                                  <path d="M12 2a10 10 0 0 1 10 10" />
                                </svg>
                              ) : step.status === 'done' ? (
                                <svg
                                  className="w-3.5 h-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.6"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg
                                  className="w-3.5 h-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <circle cx="12" cy="12" r="10" />
                                  <line x1="12" y1="8" x2="12" y2="12" />
                                  <line x1="12" y1="16" x2="12.01" y2="16" />
                                </svg>
                              )}
                            </span>
                            <span className="truncate">{step.label}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        <div ref={scrollAnchorRef} />
      </div>

      {error && (() => {
        const parsedError = parseFriendlyAiError(error);
        const showSettingsAction = (parsedError.isInvalidKey || !hasConfiguredAiKey) && Boolean(onOpenSettings);
        const canRetry = !showSettingsAction && !isProcessing && (Boolean(onRetry) || input.trim().length > 0);
        return (
          <div
            role="alert"
            className="mb-2.5 px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <span>
              {error}
              {!hasConfiguredAiKey && !error.includes('Sync & Ajustes') && ' — Configure sua chave de API Gemini em Sync & Ajustes.'}
            </span>
            {showSettingsAction ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-2.5 py-1 rounded-lg border text-xs font-semibold shrink-0 cursor-pointer"
                style={{
                  borderColor: 'var(--status-danger)',
                  color: 'var(--status-danger)',
                  backgroundColor: 'transparent',
                }}
              >
                Abrir Sync & Ajustes
              </button>
            ) : canRetry ? (
              <button
                type="button"
                onClick={() => {
                  if (onRetry) {
                    onRetry();
                  } else if (input.trim()) {
                    Promise.resolve(onSendMessage(input.trim())).catch(() => {});
                  }
                }}
                className="px-2.5 py-1 rounded-lg border text-xs font-semibold shrink-0 cursor-pointer"
                style={{
                  borderColor: 'var(--status-danger)',
                  color: 'var(--status-danger)',
                  backgroundColor: 'transparent',
                }}
              >
                Tentar novamente
              </button>
            ) : null}
          </div>
        );
      })()}

      <form onSubmit={handleSubmit} className="pt-2 shrink-0">
        <div
          className="rounded-2xl border px-2.5 py-2 flex items-center gap-2.5 shadow-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            disabled={isProcessing || !onNewConversation}
            onClick={onNewConversation}
            aria-label="Nova conversa"
            title="Nova conversa"
            className="w-9 h-9 rounded-full border flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <svg
              aria-hidden="true"
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>

          <input
            type="text"
            aria-label="Mensagem para o Tutor IA"
            placeholder="Envie uma mensagem para o Tutor IA..."
            value={input}
            disabled={isProcessing}
            onChange={(e) => onInputChange(e.target.value)}
            className="flex-1 min-w-0 bg-transparent border-0 text-sm focus:outline-none px-1.5 py-1 disabled:opacity-60"
            style={{ color: 'var(--text-primary)' }}
          />

          {onOpenMaterials && (
            <button
              type="button"
              onClick={onOpenMaterials}
              aria-label="Abrir Materiais RAG"
              title="Gerenciar Materiais RAG usados como contexto"
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-opacity hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
            >
              <svg
                aria-hidden="true"
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
          )}

          <button
            type="submit"
            disabled={isProcessing || !input.trim()}
            aria-label={isProcessing ? 'Pensando...' : 'Enviar mensagem'}
            title={isProcessing ? 'Pensando...' : 'Enviar mensagem'}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-opacity hover:opacity-95"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            {isProcessing ? (
              <svg
                aria-hidden="true"
                className="w-4 h-4 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M12 2a10 10 0 0 1 10 10" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
