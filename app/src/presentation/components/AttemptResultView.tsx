import React from 'react';
import { AttemptDto } from '../../application/simulation/AttemptApplicationService';
import { QuestionSnapshot } from '../../domain/question/QuestionSnapshot';
import { SubmittedAnswer } from '../../domain/simulation/QuestionResponse';
import { SemanticStatusBadge } from '../design-system/SemanticStatusBadge';
import { resolveAttemptResponse } from '../stores/createCoreStudyStore';

export interface AttemptResultViewProps {
  readonly attempt: AttemptDto;
  readonly simulationTitle?: string;
  readonly onBackToSimulations: () => void;
  readonly onViewAnalytics: () => void;
  readonly onRetrySimulation: (simulationId: string) => void | Promise<void>;
}

function formatElapsedTime(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function formatSubmittedAnswer(
  snapshot: QuestionSnapshot,
  submitted: SubmittedAnswer | null
): string {
  if (!submitted) return 'Não respondida';

  if (snapshot.questionType === 'true_false' && submitted.kind === 'true_false') {
    return submitted.value ? 'Certo (Verdadeiro)' : 'Errado (Falso)';
  }

  if (snapshot.questionType === 'single_choice' && submitted.kind === 'single_choice') {
    const idx = snapshot.options.findIndex((opt) => opt.id === submitted.selectedOptionId);
    if (idx >= 0) {
      return `[${idx + 1}] ${snapshot.options[idx].text}`;
    }
    return submitted.selectedOptionId;
  }

  if (snapshot.questionType === 'multiple_choice' && submitted.kind === 'multiple_choice') {
    if (submitted.selectedOptionIds.length === 0) return 'Não respondida';
    return submitted.selectedOptionIds
      .map((id) => {
        const idx = snapshot.options.findIndex((opt) => opt.id === id);
        return idx >= 0 ? `[${idx + 1}] ${snapshot.options[idx].text}` : id;
      })
      .join(', ');
  }

  return 'Não respondida';
}

function formatCorrectAnswer(snapshot: QuestionSnapshot): string {
  if (snapshot.questionType === 'true_false') {
    return snapshot.trueFalseValue ? 'Certo (Verdadeiro)' : 'Errado (Falso)';
  }

  if (snapshot.questionType === 'single_choice') {
    const idx = snapshot.options.findIndex((opt) => opt.id === snapshot.correctOptionId);
    if (idx >= 0) {
      return `[${idx + 1}] ${snapshot.options[idx].text}`;
    }
    return snapshot.correctOptionId ?? '';
  }

  return (snapshot.correctOptionIds ?? [])
    .map((id) => {
      const idx = snapshot.options.findIndex((opt) => opt.id === id);
      return idx >= 0 ? `[${idx + 1}] ${snapshot.options[idx].text}` : id;
    })
    .join(', ');
}

export const AttemptResultView: React.FC<AttemptResultViewProps> = ({
  attempt,
  simulationTitle,
  onBackToSimulations,
  onViewAnalytics,
  onRetrySimulation,
}) => {
  const totalQuestions = attempt.totalQuestions ?? attempt.snapshots.length;
  const correctCount = attempt.correctCount ?? 0;
  const rawScore =
    typeof attempt.scorePercentage === 'number' && Number.isFinite(attempt.scorePercentage)
      ? attempt.scorePercentage
      : totalQuestions > 0
      ? (correctCount / totalQuestions) * 100
      : 0;
  const formattedScore = `${rawScore.toFixed(1)}%`;

  let incorrectCount = 0;
  let unansweredCount = 0;
  for (const snap of attempt.snapshots) {
    const resp = resolveAttemptResponse(attempt, snap.questionId);
    if (!resp || resp.submittedAnswer === null || resp.submittedAnswer === undefined) {
      unansweredCount += 1;
    } else if (resp.isCorrect === false) {
      incorrectCount += 1;
    }
  }

  return (
    <section
      aria-labelledby="attempt-result-heading"
      className="p-6 rounded-xl border bg-surface space-y-6"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 id="attempt-result-heading" className="text-lg font-bold">
            Resultado do Simulado{simulationTitle ? ` — ${simulationTitle}` : ''}
          </h3>
          <p className="text-xs opacity-75">
            Revisão congelada a partir do histórico imutável desta tentativa.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onBackToSimulations}
            className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Voltar aos simulados
          </button>
          <button
            type="button"
            onClick={onViewAnalytics}
            className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Ver pontos fracos
          </button>
          <button
            type="button"
            onClick={() => onRetrySimulation(attempt.simulationId)}
            className="px-3 py-1.5 rounded text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            Refazer simulado
          </button>
        </div>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Nota</div>
          <div className="text-xl font-extrabold">{formattedScore}</div>
        </div>
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Acertos</div>
          <div className="text-xl font-extrabold">
            {correctCount} / {totalQuestions}
          </div>
        </div>
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Erros</div>
          <div className="text-xl font-extrabold">{incorrectCount}</div>
        </div>
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Não respondidas</div>
          <div className="text-xl font-extrabold">{unansweredCount}</div>
        </div>
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Tempo decorrido</div>
          <div className="text-xl font-extrabold tabular-clock">
            {formatElapsedTime(attempt.elapsedSeconds)}
          </div>
        </div>
      </div>

      {/* Question-by-Question Frozen Snapshot Review */}
      <div className="space-y-4">
        <h4 className="text-sm font-bold uppercase tracking-wide opacity-80">
          Revisão por Questão
        </h4>
        {attempt.snapshots.map((snap, idx) => {
          const resp = resolveAttemptResponse(attempt, snap.questionId);
          const submitted = resp?.submittedAnswer ?? null;
          const isUnanswered = submitted === null || submitted === undefined;

          return (
            <article
              key={snap.questionId}
              className="p-4 rounded-lg border space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold opacity-75">
                  Questão {idx + 1} de {attempt.snapshots.length}
                </span>
                {isUnanswered ? (
                  <span
                    role="status"
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                    }}
                  >
                    Não respondida
                  </span>
                ) : (
                  <SemanticStatusBadge kind={resp?.isCorrect ? 'correct' : 'incorrect'} />
                )}
              </div>

              <p className="text-sm font-medium leading-relaxed">{snap.statement}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                <div
                  className="p-2.5 rounded border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <span className="font-bold block opacity-70 mb-0.5">Sua resposta</span>
                  <span>{formatSubmittedAnswer(snap, submitted)}</span>
                </div>
                <div
                  className="p-2.5 rounded border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <span className="font-bold block opacity-70 mb-0.5">Gabarito oficial</span>
                  <span>{formatCorrectAnswer(snap)}</span>
                </div>
              </div>

              {snap.explanation && (
                <div
                  className="p-2.5 rounded border text-xs leading-relaxed"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <span className="font-bold block opacity-70 mb-0.5">Explicação</span>
                  <p>{snap.explanation}</p>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
