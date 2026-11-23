import React from 'react';
import { StagedOperation, StagedOperationKind, StagedOperationStatus } from '../../domain/ai/AiDomainModels';

export interface StagedOperationsPanelProps {
  operations: ReadonlyArray<StagedOperation>;
  isProcessing?: boolean;
  embedded?: boolean;
  onApprove: (operationId: string) => void | Promise<void>;
  onReject: (operationId: string) => void | Promise<void>;
  onUpdatePayload?: (operationId: string, nextPayloadJson: string) => void | Promise<void>;
}

type AlternativeItem =
  | { id?: string; label?: string; text?: string; isCorrect?: boolean; pinned?: boolean }
  | string;

interface ParsedDraftQuestionPayload {
  statement?: string;
  kind?: string;
  difficulty?: string;
  explanation?: string;
  alternatives?: AlternativeItem[];
  options?: AlternativeItem[];
  shuffleLocked?: boolean;
  correctAnswer?: string | boolean;
  answerKey?: string;
  correctOptionId?: string;
  correctOptionIds?: string[];
  trueFalseValue?: boolean;
  referenceAnswer?: string;
  proposedDiscipline?: { name?: string; subjectName?: string };
}

interface ParsedDraftSimulationPayload {
  title?: string;
  mode?: string;
  questionCount?: number;
  questionIds?: string[];
  newQuestions?: ParsedDraftQuestionPayload[];
  proposedDiscipline?: { name?: string; subjectName?: string };
  criteria?: { count?: number };
  timeLimitMinutes?: number | null;
  timeLimitSeconds?: number | null;
}

export function normalizeEscapedText(text: string): string {
  return text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
}

export function toggleQuestionShuffleLockedInPayload(
  payloadJson: string,
  questionIndex?: number,
): string {
  const parsed = safeParsePayload(payloadJson);
  if (!parsed) return payloadJson;

  if (typeof questionIndex === 'number') {
    if (!Array.isArray(parsed.newQuestions)) return payloadJson;
    const nextNewQuestions = parsed.newQuestions.map((item, i) => {
      if (i !== questionIndex || !item || typeof item !== 'object') return item;
      const obj = item as Record<string, unknown>;
      return { ...obj, shuffleLocked: !Boolean(obj.shuffleLocked) };
    });
    return JSON.stringify({ ...parsed, newQuestions: nextNewQuestions });
  }

  return JSON.stringify({
    ...parsed,
    shuffleLocked: !Boolean(parsed.shuffleLocked),
  });
}

export function updateQuestionCorrectOptionInPayload(
  payloadJson: string,
  nextCorrectOptionId: string,
  questionIndex?: number,
): string {
  const parsed = safeParsePayload(payloadJson);
  if (!parsed) return payloadJson;

  if (typeof questionIndex === 'number') {
    if (!Array.isArray(parsed.newQuestions)) return payloadJson;
    const nextNewQuestions = parsed.newQuestions.map((item, i) => {
      if (i !== questionIndex || !item || typeof item !== 'object') return item;
      const obj = item as Record<string, unknown>;
      return { ...obj, correctOptionId: nextCorrectOptionId };
    });
    return JSON.stringify({ ...parsed, newQuestions: nextNewQuestions });
  }

  return JSON.stringify({
    ...parsed,
    correctOptionId: nextCorrectOptionId,
  });
}

export function removeNewQuestionFromSimulationPayload(
  payloadJson: string,
  index: number,
): string {
  const parsed = safeParsePayload(payloadJson);
  if (!parsed || !Array.isArray(parsed.newQuestions)) {
    return payloadJson;
  }
  const nextNewQuestions = parsed.newQuestions.filter((_, i) => i !== index);
  return JSON.stringify({
    ...parsed,
    newQuestions: nextNewQuestions,
  });
}

export function updateNewQuestionStatementInSimulationPayload(
  payloadJson: string,
  index: number,
  nextStatement: string,
): string {
  const parsed = safeParsePayload(payloadJson);
  if (!parsed || !Array.isArray(parsed.newQuestions)) {
    return payloadJson;
  }
  const nextNewQuestions = parsed.newQuestions.map((item, i) => {
    if (i !== index || !item || typeof item !== 'object') {
      return item;
    }
    return {
      ...(item as Record<string, unknown>),
      statement: nextStatement,
    };
  });
  return JSON.stringify({
    ...parsed,
    newQuestions: nextNewQuestions,
  });
}

function safeParsePayload(payloadJson: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(payloadJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function formatOperationKindLabel(kind: StagedOperationKind): string {
  switch (kind) {
    case 'create_draft_question':
      return 'Rascunho de Questão';
    case 'create_draft_simulation':
      return 'Rascunho de Simulado';
    case 'reorganize_knowledge_tree':
      return 'Reorganização Temática';
    case 'study_plan_recommendation':
      return 'Plano de Estudo';
  }
}

function formatStatusBadge(status: StagedOperationStatus): {
  label: string;
  borderColor: string;
  color: string;
  bgColor: string;
} {
  switch (status) {
    case 'approved':
      return {
        label: 'Aprovado',
        borderColor: 'color-mix(in srgb, var(--status-success) 55%, transparent)',
        color: 'var(--status-success)',
        bgColor: 'color-mix(in srgb, var(--status-success) 12%, transparent)',
      };
    case 'rejected':
      return {
        label: 'Rejeitado',
        borderColor: 'color-mix(in srgb, var(--status-danger) 55%, transparent)',
        color: 'var(--status-danger)',
        bgColor: 'color-mix(in srgb, var(--status-danger) 12%, transparent)',
      };
    case 'pending_review':
    default:
      return {
        label: 'Aguardando aprovação',
        borderColor: 'color-mix(in srgb, var(--accent-primary) 55%, transparent)',
        color: 'var(--accent-primary)',
        bgColor: 'color-mix(in srgb, var(--accent-primary) 12%, transparent)',
      };
  }
}

function formatQuestionKind(kind?: string): string {
  switch (kind) {
    case 'single_choice':
      return 'Escolha única';
    case 'multiple_choice':
      return 'Múltipla escolha';
    case 'true_false':
      return 'Certo/Errado';
    case 'open_ended':
    case 'discursive':
      return 'Discursiva';
    default:
      return kind || 'Não informado';
  }
}

function formatDifficulty(difficulty?: string): string {
  switch (difficulty) {
    case 'easy':
      return 'Fácil';
    case 'medium':
      return 'Média';
    case 'hard':
      return 'Difícil';
    case 'very_hard':
      return 'Muito difícil';
    default:
      return difficulty || 'Não informada';
  }
}

function formatSimulationMode(mode?: string): string {
  switch (mode) {
    case 'manual':
      return 'Manual';
    case 'criteria':
      return 'Por critérios';
    default:
      return mode || 'Automático';
  }
}

function formatAlternativeDisplay(item: AlternativeItem, index: number): {
  letter: string;
  text: string;
} {
  const fallbackLetter = String.fromCharCode(65 + index);
  if (typeof item === 'string') {
    const trimmed = item.trim();
    const prefixMatch = trimmed.match(/^([A-Za-z0-9]{1,3})[).:-]\s*(.+)$/);
    if (prefixMatch) {
      return { letter: prefixMatch[1].toUpperCase(), text: prefixMatch[2] };
    }
    return { letter: fallbackLetter, text: trimmed };
  }

  const rawLetter = (item.label ?? item.id ?? fallbackLetter).trim();
  const normalizedLetter = rawLetter.length > 0 ? rawLetter : fallbackLetter;
  const text = (item.text ?? '').trim();
  return { letter: normalizedLetter, text };
}

function renderOperationIcon(kind: StagedOperationKind): React.ReactElement {
  if (kind === 'create_draft_simulation') {
    return (
      <svg
        aria-hidden="true"
        className="w-4 h-4 shrink-0 opacity-80"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="8" r="6" />
        <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="w-4 h-4 shrink-0 opacity-80"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="7" y1="9" x2="17" y2="9" />
      <line x1="7" y1="13" x2="17" y2="13" />
      <line x1="7" y1="17" x2="12" y2="17" />
    </svg>
  );
}

function renderFormattedText(raw: string): React.ReactNode {
  const normalized = normalizeEscapedText(raw);
  const parts = normalized.split(/(```[\s\S]*?```)/g);
  if (parts.length === 1) {
    return normalized;
  }
  return (
    <span className="space-y-1.5 block">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
          return (
            <pre
              key={`code-${idx}`}
              className="p-2 rounded-md border text-[11px] font-mono overflow-x-auto whitespace-pre"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <code>{inner}</code>
            </pre>
          );
        }
        if (!part) return null;
        return (
          <span key={`txt-${idx}`} className="whitespace-pre-wrap block">
            {part}
          </span>
        );
      })}
    </span>
  );
}

interface QuestionPreviewOptions {
  hideStatement?: boolean;
  operationId?: string;
  payloadJson?: string;
  questionIndex?: number;
  canEdit?: boolean;
  isProcessing?: boolean;
  onUpdatePayload?: (operationId: string, nextPayloadJson: string) => void | Promise<void>;
}

function renderQuestionPreview(
  payload: ParsedDraftQuestionPayload,
  options?: QuestionPreviewOptions,
) {
  const alternatives = payload.alternatives ?? payload.options ?? [];
  const answerSummary =
    payload.answerKey ??
    payload.correctOptionId ??
    (Array.isArray(payload.correctOptionIds) && payload.correctOptionIds.length > 0
      ? payload.correctOptionIds.join(', ')
      : undefined) ??
    payload.referenceAnswer ??
    (typeof payload.trueFalseValue === 'boolean'
      ? payload.trueFalseValue
        ? 'Certo'
        : 'Errado'
      : undefined) ??
    (typeof payload.correctAnswer === 'boolean'
      ? payload.correctAnswer
        ? 'Certo'
        : 'Errado'
      : payload.correctAnswer);

  const isShuffleLocked = Boolean(payload.shuffleLocked);
  const shuffleBadgeLabel = isShuffleLocked
    ? '📌 Ordem/Gabarito Fixo (Shuffle Locked)'
    : '🎲 Alternativas Embaralháveis (Aleatório)';
  const canToggleShuffle = Boolean(
    options?.canEdit && options.onUpdatePayload && options.operationId && options.payloadJson,
  );

  return (
    <div className="space-y-3 text-sm">
      {!options?.hideStatement && payload.statement && (
        <div className="font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {renderFormattedText(payload.statement)}
        </div>
      )}

      {alternatives.length > 0 && (
        <ul className="space-y-1.5 pl-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {alternatives.map((alt, idx) => {
            const { letter, text } = formatAlternativeDisplay(alt, idx);
            const isPinned = typeof alt === 'object' && alt !== null && Boolean(alt.pinned);
            const optionId = typeof alt === 'object' && alt !== null ? alt.id ?? letter : letter;
            const isCorrect =
              (payload.correctOptionId && payload.correctOptionId === optionId) ||
              (typeof alt === 'object' && alt !== null && Boolean(alt.isCorrect));

            return (
              <li key={`${letter}-${idx}`} className="flex items-start gap-2.5 leading-relaxed">
                <span
                  aria-hidden="true"
                  className="mt-1 w-3 h-3 rounded-full border shrink-0"
                  style={{
                    borderColor: isCorrect ? 'var(--status-success)' : 'var(--text-muted)',
                    backgroundColor: isCorrect ? 'var(--status-success)' : 'transparent',
                  }}
                />
                <span className="flex-1 whitespace-pre-wrap">
                  <span className="font-semibold">{letter})</span> {renderFormattedText(text)}
                  {isPinned && (
                    <span
                      className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      📌 Fixada
                    </span>
                  )}
                </span>
                {canToggleShuffle && payload.kind === 'single_choice' && !isCorrect && (
                  <button
                    type="button"
                    disabled={options?.isProcessing}
                    aria-label={`Definir alternativa ${letter} como gabarito`}
                    onClick={() => {
                      const nextJson = updateQuestionCorrectOptionInPayload(
                        options!.payloadJson!,
                        optionId,
                        options?.questionIndex,
                      );
                      void options!.onUpdatePayload!(options!.operationId!, nextJson);
                    }}
                    className="px-1.5 py-0.5 rounded text-[10px] border cursor-pointer disabled:opacity-50 shrink-0"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    Marcar gabarito
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {payload.explanation && (
        <div
          className="p-2 rounded-lg border text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <strong className="block mb-0.5" style={{ color: 'var(--text-primary)' }}>
            Comentário / Explicação:
          </strong>
          {renderFormattedText(payload.explanation)}
        </div>
      )}

      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>
          <strong>Tipo:</strong> {formatQuestionKind(payload.kind)}
        </span>
        <span>
          <strong>Dificuldade:</strong> {formatDifficulty(payload.difficulty)}
        </span>
        {alternatives.length > 0 && (
          <span>
            <strong>Alternativas:</strong> {alternatives.length}
          </span>
        )}
        {answerSummary && (
          <span>
            <strong>Gabarito:</strong> {String(answerSummary)}
          </span>
        )}
        {alternatives.length > 0 &&
          (canToggleShuffle ? (
            <button
              type="button"
              disabled={options?.isProcessing}
              aria-pressed={isShuffleLocked}
              aria-label="Alternar ordem das alternativas entre aleatório e fixo"
              onClick={() => {
                const nextJson = toggleQuestionShuffleLockedInPayload(
                  options!.payloadJson!,
                  options?.questionIndex,
                );
                void options!.onUpdatePayload!(options!.operationId!, nextJson);
              }}
              className="px-2 py-0.5 rounded-full text-[10px] font-medium border cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-secondary)',
              }}
            >
              {shuffleBadgeLabel}
            </button>
          ) : (
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-medium border"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-secondary)',
              }}
            >
              {shuffleBadgeLabel}
            </span>
          ))}
      </div>
    </div>
  );
}

function renderSimulationPreview(
  payload: ParsedDraftSimulationPayload,
  options?: {
    operationId: string;
    payloadJson: string;
    canEdit: boolean;
    isProcessing: boolean;
    expandAll?: boolean;
    onToggleExpandAll?: () => void;
    onUpdatePayload?: (operationId: string, nextPayloadJson: string) => void | Promise<void>;
  },
) {
  const newQuestions = Array.isArray(payload.newQuestions) ? payload.newQuestions : [];
  const proposedDisciplineName = payload.proposedDiscipline?.name?.trim();
  const count =
    typeof payload.questionCount === 'number'
      ? payload.questionCount
      : typeof payload.criteria?.count === 'number'
        ? payload.criteria.count
        : Array.isArray(payload.questionIds)
          ? payload.questionIds.length
          : null;

  const formattedTimeLimit =
    typeof payload.timeLimitMinutes === 'number' && payload.timeLimitMinutes > 0
      ? `${payload.timeLimitMinutes} min`
      : typeof payload.timeLimitSeconds === 'number' && payload.timeLimitSeconds > 0
        ? payload.timeLimitSeconds >= 60
          ? `${Math.round(payload.timeLimitSeconds / 60)} min`
          : `${payload.timeLimitSeconds} s`
        : 'Sem limite';

  return (
    <div className="space-y-2.5 text-xs">
      {payload.title && (
        <p className="text-sm font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {payload.title}
        </p>
      )}
      {proposedDisciplineName && (
        <p
          className="text-xs font-medium px-2.5 py-1.5 rounded-lg border"
          style={{
            borderColor: 'color-mix(in srgb, var(--accent-primary) 40%, transparent)',
            backgroundColor: 'color-mix(in srgb, var(--accent-primary) 8%, transparent)',
            color: 'var(--accent-primary)',
          }}
        >
          Será criada a disciplina: {proposedDisciplineName}
        </p>
      )}
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>
          <strong>Modo:</strong> {formatSimulationMode(payload.mode)}
        </span>
        {count !== null && (
          <span>
            <strong>Questões:</strong> {count}
          </span>
        )}
        {newQuestions.length > 0 && (
          <span style={{ color: 'var(--accent-primary)' }}>
            <strong>+ {newQuestions.length} questão(ões) inédita(s)</strong>
          </span>
        )}
        <span>
          <strong>Tempo limite:</strong> {formattedTimeLimit}
        </span>
        {newQuestions.length > 0 && options?.onToggleExpandAll && (
          <button
            type="button"
            onClick={options.onToggleExpandAll}
            className="ml-auto px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {options.expandAll ? 'Recolher todas' : 'Expandir todas'}
          </button>
        )}
      </div>

      {newQuestions.length > 0 && (
        <ul
          aria-label="Questões inéditas propostas para este simulado"
          className="space-y-2 pt-1"
        >
          {newQuestions.map((q, idx) => (
            <li
              key={`new-q-${idx}`}
              className="p-2.5 rounded-lg border space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className="text-xs leading-relaxed flex-1"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span className="font-semibold">#{idx + 1}</span>{' '}
                  {q.statement ? renderFormattedText(q.statement) : 'Enunciado não informado'}
                </div>
                {options?.canEdit && options.onUpdatePayload && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={options.isProcessing}
                      aria-label={`Editar enunciado da questão ${idx + 1}`}
                      onClick={() => {
                        const next =
                          typeof window !== 'undefined' && typeof window.prompt === 'function'
                            ? window.prompt('Editar enunciado da questão:', q.statement ?? '')
                            : null;
                        if (next !== null && next.trim().length > 0) {
                          const nextJson = updateNewQuestionStatementInSimulationPayload(
                            options.payloadJson,
                            idx,
                            next.trim(),
                          );
                          void options.onUpdatePayload?.(options.operationId, nextJson);
                        }
                      }}
                      className="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={options.isProcessing}
                      aria-label={`Remover questão ${idx + 1}`}
                      onClick={() => {
                        const nextJson = removeNewQuestionFromSimulationPayload(
                          options.payloadJson,
                          idx,
                        );
                        void options.onUpdatePayload?.(options.operationId, nextJson);
                      }}
                      className="px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer disabled:opacity-50"
                      style={{
                        borderColor: 'color-mix(in srgb, var(--status-danger) 50%, transparent)',
                        color: 'var(--status-danger)',
                      }}
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
              <div
                className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>
                  <strong>Tipo:</strong> {formatQuestionKind(q.kind)}
                </span>
                <span>
                  <strong>Dificuldade:</strong> {formatDifficulty(q.difficulty)}
                </span>
              </div>
              <details
                open={options?.expandAll || undefined}
                className="pt-1 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <summary
                  className="cursor-pointer select-none text-[11px] font-medium"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Ver alternativas e gabarito
                </summary>
                <div className="mt-2">
                  {renderQuestionPreview(q, {
                    hideStatement: true,
                    operationId: options?.operationId,
                    payloadJson: options?.payloadJson,
                    questionIndex: idx,
                    canEdit: options?.canEdit,
                    isProcessing: options?.isProcessing,
                    onUpdatePayload: options?.onUpdatePayload,
                  })}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function getApprovedFooterText(kind: StagedOperationKind): string {
  switch (kind) {
    case 'create_draft_question':
      return 'Questão aprovada e adicionada ao banco';
    case 'create_draft_simulation':
      return 'Simulado aprovado e criado';
    case 'reorganize_knowledge_tree':
      return 'Reorganização aplicada à árvore de conhecimento';
    case 'study_plan_recommendation':
      return 'Plano de estudo aprovado';
  }
}

export const StagedOperationsPanel: React.FC<StagedOperationsPanelProps> = ({
  operations,
  isProcessing = false,
  embedded = false,
  onApprove,
  onReject,
  onUpdatePayload,
}) => {
  const [expandedAllByOp, setExpandedAllByOp] = React.useState<Record<string, boolean>>({});

  if (operations.length === 0) {
    return null;
  }

  const orderedOperations = [...operations].sort((a, b) => {
    const aPending = a.status === 'pending_review' ? 0 : 1;
    const bPending = b.status === 'pending_review' ? 0 : 1;
    return aPending - bPending;
  });

  const pendingCount = orderedOperations.filter((op) => op.status === 'pending_review').length;

  return (
    <section
      role="region"
      aria-label="Propostas da IA aguardando aprovação"
      className={embedded ? 'space-y-3' : 'p-4 rounded-xl border space-y-3'}
      style={
        embedded
          ? undefined
          : {
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }
      }
    >
      {!embedded && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-sm">
            Propostas da IA ({pendingCount} pendente{pendingCount === 1 ? '' : 's'} / {orderedOperations.length} total)
          </h3>
        </div>
      )}

      <div className="space-y-3">
        {orderedOperations.map((op) => {
          const parsed = safeParsePayload(op.payloadJson);
          const badge = formatStatusBadge(op.status);
          const isPending = op.status === 'pending_review';

          return (
            <article
              key={op.operationId}
              className="p-4 rounded-xl border space-y-3"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: isPending ? 'var(--accent-primary)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {renderOperationIcon(op.kind)}
                  </span>
                  <div className="min-w-0">
                    <p
                      className="font-semibold text-sm truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {op.summary}
                    </p>
                  </div>
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border shrink-0"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {formatOperationKindLabel(op.kind)}
                  </span>
                </div>

                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0"
                  style={{
                    borderColor: badge.borderColor,
                    color: badge.color,
                    backgroundColor: badge.bgColor,
                  }}
                >
                  {op.status === 'approved' && (
                    <svg
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <polyline points="8.5 12.5 11 15 15.5 9.5" />
                    </svg>
                  )}
                  <span>{badge.label}</span>
                </span>
              </div>

              {parsed && op.kind === 'create_draft_question' && (
                renderQuestionPreview(parsed as ParsedDraftQuestionPayload, {
                  operationId: op.operationId,
                  payloadJson: op.payloadJson,
                  canEdit: isPending,
                  isProcessing,
                  onUpdatePayload,
                })
              )}
              {parsed && op.kind === 'create_draft_simulation' && (
                renderSimulationPreview(parsed as ParsedDraftSimulationPayload, {
                  operationId: op.operationId,
                  payloadJson: op.payloadJson,
                  canEdit: isPending,
                  isProcessing,
                  expandAll: Boolean(expandedAllByOp[op.operationId]),
                  onToggleExpandAll: () =>
                    setExpandedAllByOp((prev) => ({
                      ...prev,
                      [op.operationId]: !prev[op.operationId],
                    })),
                  onUpdatePayload,
                })
              )}

              <div
                className="border-t pt-2.5 flex flex-wrap items-center justify-end gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {isPending ? (
                  <>
                    <button
                      type="button"
                      disabled={isProcessing}
                      aria-label={`Rejeitar ${op.summary}`}
                      onClick={() => onReject(op.operationId)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                      style={{
                        borderColor: 'color-mix(in srgb, var(--status-danger) 55%, transparent)',
                        color: 'var(--status-danger)',
                        backgroundColor: 'transparent',
                      }}
                    >
                      Rejeitar
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      aria-label={`Aprovar ${op.summary}`}
                      onClick={() => onApprove(op.operationId)}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                      style={{
                        backgroundColor: 'var(--status-success)',
                        color: 'var(--status-success-fg, #ffffff)',
                      }}
                    >
                      Aprovar
                    </button>
                  </>
                ) : op.status === 'approved' ? (
                  <p
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: 'var(--status-success)' }}
                  >
                    <svg
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>
                      {op.kind === 'create_draft_simulation' &&
                      (parsed as ParsedDraftSimulationPayload | null)?.proposedDiscipline?.name
                        ? `Disciplina ${(parsed as ParsedDraftSimulationPayload).proposedDiscipline!.name} criada e simulado adicionado a ela`
                        : getApprovedFooterText(op.kind)}
                    </span>
                  </p>
                ) : (
                  <p
                    className="text-xs font-medium"
                    style={{ color: 'var(--status-danger)' }}
                  >
                    Proposta rejeitada
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
