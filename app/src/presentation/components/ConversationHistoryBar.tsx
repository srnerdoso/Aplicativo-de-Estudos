import React, { useMemo, useState } from 'react';
import { Conversation } from '../../domain/ai/AiDomainModels';
import { truncateConversationTitle } from '../../domain/ai/ConversationTitleGenerator';

export interface ConversationHistoryBarProps {
  conversations: ReadonlyArray<Conversation>;
  activeConversationId: string | null;
  isLoadingConversations: boolean;
  isAiProcessing: boolean;
  now?: Date;
  onSelectConversation: (conversationId: string) => void;
  onStartNewConversation: () => void;
  onRenameConversation: (conversationId: string, newTitle: string) => Promise<void> | void;
  onCancelProcessing?: () => void;
}

export function formatRelativeConversationDate(isoDate: string, now: Date = new Date()): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const targetDayUtc = Date.UTC(
    parsed.getUTCFullYear(),
    parsed.getUTCMonth(),
    parsed.getUTCDate(),
  );
  const nowDayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.round((nowDayUtc - targetDayUtc) / 86_400_000);

  if (diffDays === 0) {
    return 'hoje';
  }
  if (diffDays === 1) {
    return 'ontem';
  }

  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

export function truncateConversationOptionTitle(title: string, maxLength: number = 42): string {
  return truncateConversationTitle(title, maxLength);
}

export const ConversationHistoryBar: React.FC<ConversationHistoryBarProps> = ({
  conversations,
  activeConversationId,
  isLoadingConversations,
  isAiProcessing,
  now,
  onSelectConversation,
  onStartNewConversation,
  onRenameConversation,
  onCancelProcessing,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [isSavingRename, setIsSavingRename] = useState(false);

  const sortedConversations = useMemo(
    () =>
      [...conversations].sort((a, b) =>
        b.syncMetadata.updatedAt.localeCompare(a.syncMetadata.updatedAt),
      ),
    [conversations],
  );

  const activeConversation = useMemo(
    () => sortedConversations.find((c) => c.id === activeConversationId) ?? null,
    [sortedConversations, activeConversationId],
  );

  const referenceNow = now ?? new Date();

  const handleOpenRename = () => {
    if (!activeConversation) return;
    setDraftTitle(activeConversation.title);
    setIsRenaming(true);
  };

  const handleCancelRename = () => {
    setIsRenaming(false);
    setDraftTitle('');
  };

  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversation) return;
    const trimmed = draftTitle.trim();
    if (!trimmed) return;
    setIsSavingRename(true);
    try {
      await onRenameConversation(activeConversation.id, trimmed);
      setIsRenaming(false);
    } finally {
      setIsSavingRename(false);
    }
  };

  const activeOptionTitle = activeConversation
    ? `${activeConversation.title} · ${formatRelativeConversationDate(activeConversation.syncMetadata.updatedAt, referenceNow)}`
    : 'Nova conversa';

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {isRenaming && activeConversation ? (
        <form
          onSubmit={(e) => void handleSubmitRename(e)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs"
          style={{
            borderColor: 'var(--accent-primary)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <input
            type="text"
            aria-label="Novo título da conversa"
            value={draftTitle}
            maxLength={60}
            disabled={isSavingRename}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                handleCancelRename();
              }
            }}
            className="bg-transparent border-0 text-xs font-medium focus:outline-none w-48"
            style={{ color: 'var(--text-primary)' }}
            autoFocus
          />
          <button
            type="submit"
            disabled={isSavingRename || !draftTitle.trim()}
            className="px-2 py-0.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--bg-surface)',
            }}
          >
            Salvar
          </button>
          <button
            type="button"
            disabled={isSavingRename}
            onClick={handleCancelRename}
            className="px-2 py-0.5 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            Cancelar
          </button>
        </form>
      ) : (
        <div
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <svg
            aria-hidden="true"
            className="w-4 h-4 shrink-0"
            style={{ color: 'var(--text-muted)' }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <select
            id="tutor-conversation-select"
            aria-label="Selecionar conversa salva"
            title={activeOptionTitle}
            value={activeConversationId ?? ''}
            disabled={isLoadingConversations || isAiProcessing}
            onChange={(e) => {
              const selectedId = e.target.value;
              if (selectedId) {
                onSelectConversation(selectedId);
              } else {
                onStartNewConversation();
              }
            }}
            className="bg-transparent border-0 text-xs font-medium focus:outline-none cursor-pointer pr-1 max-w-[260px]"
            style={{ backgroundColor: 'transparent', color: 'var(--text-primary)' }}
          >
            <option value="">
              {isLoadingConversations ? 'Carregando conversas...' : 'Nova conversa'}
            </option>
            {sortedConversations.map((conv) => {
              const relDate = formatRelativeConversationDate(
                conv.syncMetadata.updatedAt,
                referenceNow,
              );
              const fullLabel = relDate ? `${conv.title} · ${relDate}` : conv.title;
              const truncatedTitle = truncateConversationOptionTitle(conv.title);
              const displayLabel = relDate ? `${truncatedTitle} · ${relDate}` : truncatedTitle;

              return (
                <option
                  key={conv.id}
                  value={conv.id}
                  title={fullLabel}
                  aria-label={fullLabel}
                >
                  {displayLabel}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {activeConversation && !isRenaming && (
        <button
          type="button"
          aria-label="Renomear conversa"
          title="Renomear conversa"
          disabled={isAiProcessing}
          onClick={handleOpenRename}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors hover:opacity-90"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <svg
            aria-hidden="true"
            className="w-3.5 h-3.5"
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
          <span>Renomear</span>
        </button>
      )}

      <button
        type="button"
        disabled={isAiProcessing}
        onClick={onStartNewConversation}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors hover:opacity-90"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
        }}
      >
        <svg
          aria-hidden="true"
          className="w-3.5 h-3.5"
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
        <span>Nova conversa</span>
      </button>

      {isAiProcessing && onCancelProcessing && (
        <button
          type="button"
          onClick={onCancelProcessing}
          aria-label="Cancelar geração"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap cursor-pointer transition-colors hover:opacity-90"
          style={{
            borderColor: 'var(--status-danger)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--status-danger)',
          }}
        >
          <span>Cancelar geração</span>
        </button>
      )}
    </div>
  );
};
