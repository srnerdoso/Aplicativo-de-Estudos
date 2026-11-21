import React from 'react';
import { StagedOperation, StagedOperationKind, StagedOperationStatus } from '../../domain/ai/AiDomainModels';

export interface StagedOperationsPanelProps {
  operations: ReadonlyArray<StagedOperation>;
  isProcessing?: boolean;
  embedded?: boolean;
  onApprove: (operationId: string) => void | Promise<void>;
  onReject: (operationId: string) => void | Promise<void>;
}

type AlternativeItem =
  | { id?: string; label?: string; text?: string; isCorrect?: boolean }
  | string;

interface ParsedDraftQuestionPayload {
  statement?: string;
  kind?: string;
  difficulty?: string;
  alternatives?: AlternativeItem[];
  options?: AlternativeItem[];
  correctAnswer?: string | boolean;
  answerKey?: string;
  correctOptionId?: string;
  correctOptionIds?: string[];
  trueFalseValue?: boolean;
  referenceAnswer?: string;
}

interface ParsedDraftSimulationPayload {
  title?: string;
  mode?: string;
  questionCount?: number;
  questionIds?: string[];
  criteria?: { count?: number };
  timeLimitMinutes?: number | null;
  timeLimitSeconds?: number | null;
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

function renderQuestionPreview(payload: ParsedDraftQuestionPayload) {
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

  return (
    <div className="space-y-3 text-sm">
      {payload.statement && (
        <p className="font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {payload.statement}
        </p>
      )}

      {alternatives.length > 0 && (
        <ul className="space-y-1.5 pl-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {alternatives.map((alt, idx) => {
            const { letter, text } = formatAlternativeDisplay(alt, idx);
            return (
              <li key={`${letter}-${idx}`} className="flex items-start gap-2.5 leading-relaxed">
                <span
                  aria-hidden="true"
                  className="mt-1 w-3 h-3 rounded-full border shrink-0"
                  style={{ borderColor: 'var(--text-muted)' }}
                />
                <span>
                  <span className="font-semibold">{letter})</span> {text}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div
        className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]"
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
      </div>
    </div>
  );
}

function renderSimulationPreview(payload: ParsedDraftSimulationPayload) {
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
    <div className="space-y-2 text-xs">
      {payload.title && (
        <p className="text-sm font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {payload.title}
        </p>
      )}
      <div
        className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]"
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
        <span>
          <strong>Tempo limite:</strong> {formattedTimeLimit}
        </span>
      </div>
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
}) => {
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
                renderQuestionPreview(parsed as ParsedDraftQuestionPayload)
              )}
              {parsed && op.kind === 'create_draft_simulation' && (
                renderSimulationPreview(parsed as ParsedDraftSimulationPayload)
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
                    <span>{getApprovedFooterText(op.kind)}</span>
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
