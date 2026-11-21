import React from 'react';
import { StagedOperation, StagedOperationKind, StagedOperationStatus } from '../../domain/ai/AiDomainModels';

export interface StagedOperationsPanelProps {
  operations: ReadonlyArray<StagedOperation>;
  isProcessing?: boolean;
  onApprove: (operationId: string) => void | Promise<void>;
  onReject: (operationId: string) => void | Promise<void>;
}

interface ParsedDraftQuestionPayload {
  statement?: string;
  kind?: string;
  difficulty?: string;
  alternatives?: Array<{ id?: string; label?: string; text?: string; isCorrect?: boolean } | string>;
  options?: Array<{ id?: string; label?: string; text?: string; isCorrect?: boolean } | string>;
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
} {
  switch (status) {
    case 'approved':
      return {
        label: 'Aprovado',
        borderColor: 'var(--status-success)',
        color: 'var(--status-success)',
      };
    case 'rejected':
      return {
        label: 'Rejeitado',
        borderColor: 'var(--status-danger)',
        color: 'var(--status-danger)',
      };
    case 'pending_review':
    default:
      return {
        label: 'Aguardando aprovação',
        borderColor: 'var(--accent-primary)',
        color: 'var(--accent-primary)',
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
    <div className="space-y-1.5 text-xs">
      {payload.statement && (
        <p className="font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {payload.statement}
        </p>
      )}
      <div className="flex flex-wrap gap-3 opacity-80">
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
    <div className="space-y-1.5 text-xs">
      {payload.title && (
        <p className="font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
          {payload.title}
        </p>
      )}
      <div className="flex flex-wrap gap-3 opacity-80">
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

export const StagedOperationsPanel: React.FC<StagedOperationsPanelProps> = ({
  operations,
  isProcessing = false,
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
      className="p-4 rounded-xl border space-y-3"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm">
          Propostas da IA ({pendingCount} pendente{pendingCount === 1 ? '' : 's'} / {orderedOperations.length} total)
        </h3>
      </div>

      <div className="space-y-3">
        {orderedOperations.map((op) => {
          const parsed = safeParsePayload(op.payloadJson);
          const badge = formatStatusBadge(op.status);
          const isPending = op.status === 'pending_review';

          return (
            <article
              key={op.operationId}
              className="p-3.5 rounded-lg border space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: isPending ? 'var(--accent-primary)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      {formatOperationKindLabel(op.kind)}
                    </span>
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border"
                      style={{
                        borderColor: badge.borderColor,
                        color: badge.color,
                      }}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <p className="font-semibold text-sm">{op.summary}</p>
                </div>

                {isPending && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isProcessing}
                      aria-label={`Aprovar ${op.summary}`}
                      onClick={() => onApprove(op.operationId)}
                      className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor: 'var(--status-success)',
                        color: 'var(--status-success-fg, #ffffff)',
                      }}
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      aria-label={`Rejeitar ${op.summary}`}
                      onClick={() => onReject(op.operationId)}
                      className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor: 'var(--status-danger)',
                        color: 'var(--status-danger-fg, #ffffff)',
                      }}
                    >
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>

              {parsed && op.kind === 'create_draft_question' && (
                renderQuestionPreview(parsed as ParsedDraftQuestionPayload)
              )}
              {parsed && op.kind === 'create_draft_simulation' && (
                renderSimulationPreview(parsed as ParsedDraftSimulationPayload)
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
