import React, { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { ChatMessage, StagedOperation } from '../../domain/ai/AiDomainModels';
import { AgentActivityStep, formatToolActivityLabel } from '../../application/ai/AiUseCases';
import { MarkdownMessage } from './MarkdownMessage';
import { StagedOperationsPanel } from './StagedOperationsPanel';
import { parseFriendlyAiError } from '../features/ai/toFriendlyAiError';
import type { LocalAiProvider } from '../../domain/settings/LocalDeviceSettings';
import { OllamaToolsWarningPopover } from './OllamaToolsWarningPopover';

export interface TutorSkillOption {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly enabled?: boolean;
}

export interface TutorMaterialOption {
  readonly id: string;
  readonly title: string;
  readonly indexingStatus?: string;
}

export interface TutorSendMessageOptions {
  readonly skillIds?: ReadonlyArray<string>;
  readonly materialIds?: ReadonlyArray<string>;
}

export interface TutorChatPanelProps {
  readonly messages: ReadonlyArray<ChatMessage>;
  readonly stagedOperations: ReadonlyArray<StagedOperation>;
  readonly activitySteps?: ReadonlyArray<AgentActivityStep>;
  readonly availableSkills?: ReadonlyArray<TutorSkillOption>;
  readonly availableMaterials?: ReadonlyArray<TutorMaterialOption>;
  readonly input: string;
  readonly isProcessing?: boolean;
  readonly error?: string | null;
  readonly aiProvider?: LocalAiProvider;
  readonly ollamaModel?: string;
  readonly ollamaModelSupportsTools?: boolean | null;
  readonly hasConfiguredAiKey?: boolean;
  readonly onInputChange: (value: string) => void;
  readonly onSendMessage: (
    message: string,
    options?: TutorSendMessageOptions,
  ) => void | Promise<void>;
  readonly onCancelMessage?: () => void;
  readonly onEditMessage?: (
    messageId: string,
    nextContent: string,
    options?: TutorSendMessageOptions,
  ) => 'sent' | 'cancelled' | void | Promise<'sent' | 'cancelled' | void>;
  readonly initialEditingMessageId?: string | null;
  readonly conversationId?: string | null;
  readonly onNewConversation?: () => void;
  readonly onOpenMaterials?: () => void;
  readonly onOpenSettings?: () => void;
  readonly onRetry?: () => void;
  readonly onApproveStagedOperation: (operationId: string) => void | Promise<void>;
  readonly onRejectStagedOperation: (operationId: string) => void | Promise<void>;
  readonly onUpdateStagedOperationPayload?: (
    operationId: string,
    nextPayloadJson: string,
  ) => void | Promise<void>;
}

export function canEditUserMessage(
  msg: Pick<ChatMessage, 'id' | 'role'>,
  isProcessing: boolean,
): boolean {
  return (
    !isProcessing &&
    msg.role === 'user' &&
    Boolean(msg.id) &&
    !msg.id.startsWith('optimistic-')
  );
}

export function canSubmitEditedMessage(draft: string, originalContent: string): boolean {
  const trimmed = draft.trim();
  return trimmed.length > 0 && trimmed !== originalContent.trim();
}

export function resolveMessageEditKeyAction(e: {
  key: string;
  shiftKey?: boolean;
}): 'save' | 'cancel' | 'noop' {
  if (e.key === 'Escape') {
    return 'cancel';
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    return 'save';
  }
  return 'noop';
}

export interface ActiveMentionTrigger {
  readonly kind: 'skill' | 'material';
  readonly query: string;
  readonly startIndex: number;
}

export function detectActiveMentionTrigger(input: string): ActiveMentionTrigger | null {
  const match = input.match(/(?:^|\s)([/@])([^\s/@]*)$/);
  if (!match) return null;
  const triggerChar = match[1];
  const query = match[2] ?? '';
  const startIndex = input.length - query.length - 1;
  return {
    kind: triggerChar === '/' ? 'skill' : 'material',
    query,
    startIndex,
  };
}

export function shouldShowAnswerOrderQuickPills(
  messages: ReadonlyArray<ChatMessage>,
  input: string,
  selectedSkillSlugs: ReadonlyArray<string> = [],
): boolean {
  if (
    selectedSkillSlugs.includes('gerador-questoes') ||
    /(?:^|\s)\/gerador-questoes\b/i.test(input)
  ) {
    return true;
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  if (!lastAssistant) return false;
  return /(?:gabarito|ordem).*(?:aleat[oó]ri|fix)|embaralh/i.test(lastAssistant.content);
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
  availableSkills = [],
  availableMaterials = [],
  input,
  isProcessing = false,
  error = null,
  aiProvider = 'gemini',
  ollamaModel,
  ollamaModelSupportsTools,
  hasConfiguredAiKey = true,
  onInputChange,
  onSendMessage,
  onCancelMessage,
  onEditMessage,
  initialEditingMessageId = null,
  conversationId,
  onNewConversation,
  onOpenMaterials,
  onOpenSettings,
  onRetry,
  onApproveStagedOperation,
  onRejectStagedOperation,
  onUpdateStagedOperationPayload,
}) => {
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastActivityStep = activitySteps[activitySteps.length - 1];
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<string[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(initialEditingMessageId);
  const [editingDraft, setEditingDraft] = useState(() => {
    if (!initialEditingMessageId) return '';
    return messages.find((m) => m.id === initialEditingMessageId)?.content ?? '';
  });

  useEffect(() => {
    setEditingMessageId(null);
    setEditingDraft('');
  }, [conversationId]);
  const [popoverDismissed, setPopoverDismissed] = useState(false);
  const [manualMaterialPickerOpen, setManualMaterialPickerOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const enabledSkills = availableSkills.filter((s) => s.enabled !== false);
  const indexedMaterials = availableMaterials.filter(
    (m) => !m.indexingStatus || m.indexingStatus === 'indexed',
  );

  const detectedTrigger = popoverDismissed ? null : detectActiveMentionTrigger(input);
  const activePopoverKind: 'skill' | 'material' | null =
    detectedTrigger?.kind ?? (manualMaterialPickerOpen ? 'material' : null);
  const activeQuery = (detectedTrigger?.query ?? '').trim().toLowerCase();

  const filteredSkillOptions =
    activePopoverKind === 'skill'
      ? enabledSkills.filter(
          (s) =>
            !activeQuery ||
            s.slug.toLowerCase().includes(activeQuery) ||
            s.name.toLowerCase().includes(activeQuery),
        )
      : [];

  const filteredMaterialOptions =
    activePopoverKind === 'material'
      ? indexedMaterials.filter(
          (m) => !activeQuery || m.title.toLowerCase().includes(activeQuery),
        )
      : [];

  const activeItemsCount =
    activePopoverKind === 'skill'
      ? filteredSkillOptions.length
      : activePopoverKind === 'material'
        ? filteredMaterialOptions.length
        : 0;

  const selectedSkillObjects = enabledSkills.filter((s) => selectedSkillIds.includes(s.id));
  const selectedMaterialObjects = indexedMaterials.filter((m) =>
    selectedMaterialIds.includes(m.id),
  );

  const showQuickOrderPills = shouldShowAnswerOrderQuickPills(
    messages,
    input,
    selectedSkillObjects.map((s) => s.slug),
  );

  const selectSkillOption = (skill: TutorSkillOption): void => {
    setSelectedSkillIds((prev) => (prev.includes(skill.id) ? prev : [...prev, skill.id]));
    if (detectedTrigger) {
      const nextInput = `${input.slice(0, detectedTrigger.startIndex)}/${skill.slug} `;
      onInputChange(nextInput);
    }
    setPopoverDismissed(true);
    setHighlightedIndex(0);
  };

  const selectMaterialOption = (material: TutorMaterialOption): void => {
    setSelectedMaterialIds((prev) =>
      prev.includes(material.id) ? prev : [...prev, material.id],
    );
    const formattedMention = /\s/.test(material.title)
      ? `@"${material.title}"`
      : `@${material.title}`;
    if (detectedTrigger) {
      const nextInput = `${input.slice(0, detectedTrigger.startIndex)}${formattedMention} `;
      onInputChange(nextInput);
    }
    setManualMaterialPickerOpen(false);
    setPopoverDismissed(true);
    setHighlightedIndex(0);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (!activePopoverKind) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setPopoverDismissed(true);
      setManualMaterialPickerOpen(false);
      return;
    }
    if (activeItemsCount === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % activeItemsCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + activeItemsCount) % activeItemsCount);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const idx = Math.min(highlightedIndex, activeItemsCount - 1);
      if (activePopoverKind === 'skill') {
        selectSkillOption(filteredSkillOptions[idx]);
      } else {
        selectMaterialOption(filteredMaterialOptions[idx]);
      }
    }
  };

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
    const sendOptions: TutorSendMessageOptions | undefined =
      selectedSkillIds.length > 0 || selectedMaterialIds.length > 0
        ? {
            skillIds: selectedSkillIds.length > 0 ? [...selectedSkillIds] : undefined,
            materialIds: selectedMaterialIds.length > 0 ? [...selectedMaterialIds] : undefined,
          }
        : undefined;
    Promise.resolve(
      sendOptions ? onSendMessage(trimmed, sendOptions) : onSendMessage(trimmed),
    ).catch(() => {});
  };

  return (
    <div className="flex flex-col h-[calc(100vh-13.5rem)] min-h-[440px]">
      {aiProvider === 'ollama' && ollamaModelSupportsTools === false && (
        <div className="pb-2 shrink-0 flex items-center justify-between">
          <OllamaToolsWarningPopover
            compact
            modelName={ollamaModel}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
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
                const isEditingThis = editingMessageId === msg.id;
                const handleSaveEdit = async () => {
                  if (!onEditMessage || !canSubmitEditedMessage(editingDraft, msg.content)) {
                    return;
                  }
                  const nextText = editingDraft.trim();
                  try {
                    const outcome = await onEditMessage(msg.id, nextText);
                    if (outcome !== 'cancelled') {
                      setEditingMessageId(null);
                      setEditingDraft('');
                    }
                  } catch {
                    // Keep inline editor open with user's draft on error
                  }
                };

                return (
                  <div
                    key={msg.id || `msg-${index}`}
                    className="flex items-start justify-end gap-3 group"
                  >
                    {!isEditingThis && onEditMessage && canEditUserMessage(msg, isProcessing) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMessageId(msg.id);
                          setEditingDraft(msg.content);
                        }}
                        aria-label="Editar mensagem"
                        title="Editar mensagem"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-opacity self-center"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <svg
                          aria-hidden="true"
                          className="w-3 h-3"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                        </svg>
                        <span>Editar</span>
                      </button>
                    )}
                    {isEditingThis ? (
                      <div
                        role="region"
                        aria-label="Editar mensagem enviada"
                        className="rounded-2xl border p-3 max-w-xl w-full space-y-2 shadow-sm"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--accent-primary)',
                        }}
                      >
                        <textarea
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          onKeyDown={(e) => {
                            const action = resolveMessageEditKeyAction(e);
                            if (action === 'cancel') {
                              e.preventDefault();
                              setEditingMessageId(null);
                              setEditingDraft('');
                            } else if (action === 'save') {
                              e.preventDefault();
                              void handleSaveEdit();
                            }
                          }}
                          rows={3}
                          aria-label="Editar texto da mensagem"
                          className="w-full rounded-xl border px-3 py-2 text-sm resize-y focus:outline-none"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMessageId(null);
                              setEditingDraft('');
                            }}
                            className="px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={!canSubmitEditedMessage(editingDraft, msg.content)}
                            onClick={() => void handleSaveEdit()}
                            className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: 'var(--accent-primary)',
                              color: 'var(--accent-primary-fg)',
                            }}
                          >
                            Salvar e reenviar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className="rounded-2xl px-4 py-2.5 text-sm font-medium max-w-xl shadow-sm whitespace-pre-wrap leading-relaxed"
                        style={{
                          backgroundColor: 'var(--accent-primary)',
                          color: 'var(--accent-primary-fg)',
                        }}
                      >
                        {msg.content}
                      </div>
                    )}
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
                        onUpdatePayload={onUpdateStagedOperationPayload}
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
        const isMissingGeminiKey = aiProvider === 'gemini' && !hasConfiguredAiKey;
        const mentionsSettings = error.includes('Sync & Ajustes');
        const showSettingsAction =
          (parsedError.isInvalidKey || isMissingGeminiKey || mentionsSettings) &&
          Boolean(onOpenSettings);
        const canRetry =
          !showSettingsAction && !isProcessing && (Boolean(onRetry) || input.trim().length > 0);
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
              {isMissingGeminiKey && !mentionsSettings && ' — Configure sua chave de API Gemini em Sync & Ajustes.'}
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

      <form onSubmit={handleSubmit} className="pt-2 shrink-0 relative">
        {activePopoverKind && (
          <div
            role="listbox"
            aria-label={
              activePopoverKind === 'skill'
                ? 'Selecionar skills para invocar'
                : 'Selecionar materiais RAG para referenciar'
            }
            className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border shadow-lg p-1.5 max-h-52 overflow-y-auto z-20"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {activePopoverKind === 'skill' ? (
              filteredSkillOptions.length === 0 ? (
                <p className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Nenhuma skill habilitada encontrada.
                </p>
              ) : (
                filteredSkillOptions.map((skill, idx) => (
                  <button
                    key={skill.id}
                    type="button"
                    role="option"
                    aria-selected={idx === highlightedIndex}
                    onClick={() => selectSkillOption(skill)}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer"
                    style={{
                      backgroundColor:
                        idx === highlightedIndex
                          ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)'
                          : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="font-semibold">/{skill.slug}</span>
                    <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {skill.name}
                    </span>
                  </button>
                ))
              )
            ) : filteredMaterialOptions.length === 0 ? (
              <p className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Nenhum material indexado encontrado.
              </p>
            ) : (
              filteredMaterialOptions.map((mat, idx) => (
                <button
                  key={mat.id}
                  type="button"
                  role="option"
                  aria-selected={idx === highlightedIndex}
                  onClick={() => selectMaterialOption(mat)}
                  className="w-full text-left px-3 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer"
                  style={{
                    backgroundColor:
                      idx === highlightedIndex
                        ? 'color-mix(in srgb, var(--accent-primary) 14%, transparent)'
                        : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="truncate font-medium">@{mat.title}</span>
                </button>
              ))
            )}
          </div>
        )}

        {(selectedSkillObjects.length > 0 || selectedMaterialObjects.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-2" aria-label="Referências selecionadas">
            {selectedSkillObjects.map((skill) => (
              <span
                key={`chip-skill-${skill.id}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
                  color: 'var(--accent-primary)',
                }}
              >
                <span>/{skill.slug}</span>
                <button
                  type="button"
                  aria-label={`Remover skill ${skill.slug}`}
                  onClick={() =>
                    setSelectedSkillIds((prev) => prev.filter((id) => id !== skill.id))
                  }
                  className="cursor-pointer font-bold"
                >
                  ×
                </button>
              </span>
            ))}
            {selectedMaterialObjects.map((mat) => (
              <span
                key={`chip-mat-${mat.id}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>@{mat.title}</span>
                <button
                  type="button"
                  aria-label={`Remover material ${mat.title}`}
                  onClick={() =>
                    setSelectedMaterialIds((prev) => prev.filter((id) => id !== mat.id))
                  }
                  className="cursor-pointer font-bold"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {showQuickOrderPills && !isProcessing && (
          <div
            className="flex flex-wrap items-center gap-2 mb-2"
            role="group"
            aria-label="Opções rápidas de gabarito e ordem das alternativas"
          >
            <button
              type="button"
              onClick={() =>
                void onSendMessage(
                  'Quero gabarito e ordem das alternativas aleatórios (shuffleLocked: false).',
                )
              }
              className="px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-opacity hover:opacity-90"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent-primary) 45%, transparent)',
                backgroundColor: 'color-mix(in srgb, var(--accent-primary) 10%, transparent)',
                color: 'var(--accent-primary)',
              }}
            >
              🎲 Gabarito e Ordem Aleatórios
            </button>
            <button
              type="button"
              onClick={() =>
                void onSendMessage(
                  'Quero gabarito e ordem das alternativas fixos (shuffleLocked: true).',
                )
              }
              className="px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-opacity hover:opacity-90"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              📌 Gabarito e Ordem Fixos
            </button>
          </div>
        )}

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
            aria-autocomplete="list"
            aria-expanded={Boolean(activePopoverKind)}
            placeholder="Envie uma mensagem para o Tutor IA..."
            value={input}
            disabled={isProcessing}
            onKeyDown={handleInputKeyDown}
            onChange={(e) => {
              setPopoverDismissed(false);
              setHighlightedIndex(0);
              onInputChange(e.target.value);
            }}
            className="flex-1 min-w-0 bg-transparent border-0 text-sm focus:outline-none px-1.5 py-1 disabled:opacity-60"
            style={{ color: 'var(--text-primary)' }}
          />

          {availableMaterials.length > 0 && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => {
                setManualMaterialPickerOpen((prev) => !prev);
                setPopoverDismissed(false);
              }}
              aria-label="Anexar material RAG (@)"
              title="Referenciar material RAG (@)"
              className="px-2 py-1 rounded-full text-xs font-semibold border shrink-0 cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              @
            </button>
          )}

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

          {isProcessing && onCancelMessage ? (
            <button
              type="button"
              onClick={onCancelMessage}
              aria-label="Cancelar envio"
              title="Cancelar envio"
              className="px-3 h-9 rounded-full flex items-center justify-center gap-1.5 shrink-0 cursor-pointer text-xs font-semibold border transition-opacity hover:opacity-90"
              style={{
                borderColor: 'var(--status-danger)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--status-danger)',
              }}
            >
              <svg
                aria-hidden="true"
                className="w-3.5 h-3.5"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
              <span>Cancelar envio</span>
            </button>
          ) : (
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
          )}
        </div>
      </form>
    </div>
  );
};
