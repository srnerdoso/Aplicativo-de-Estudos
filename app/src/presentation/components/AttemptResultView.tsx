import React, { useMemo, useState } from 'react';
import { AttemptDto } from '../../application/simulation/AttemptApplicationService';
import { QuestionSnapshot } from '../../domain/question/QuestionSnapshot';
import { SubmittedAnswer } from '../../domain/simulation/QuestionResponse';
import { SemanticStatusBadge } from '../design-system/SemanticStatusBadge';
import { resolveAttemptResponse } from '../stores/createCoreStudyStore';

export interface AttemptResultViewProps {
  readonly attempt: AttemptDto;
  readonly simulationTitle?: string;
  readonly otherAttempts?: ReadonlyArray<AttemptDto>;
  readonly onAmendResponse?: (
    questionId: string,
    newIsCorrect: boolean,
    newScore: number,
    reason: string,
    newAnswer?: SubmittedAnswer | null
  ) => void | Promise<void>;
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

  if (snapshot.questionType === 'assertion_reasoning' && submitted.kind === 'assertion_reasoning') {
    return submitted.selectedRelation;
  }

  if (snapshot.questionType === 'open_ended' && submitted.kind === 'open_ended') {
    return submitted.text.trim() ? submitted.text : 'Não respondida';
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

  if (snapshot.questionType === 'assertion_reasoning') {
    return snapshot.assertionReasoning?.relationType ?? '';
  }

  if (snapshot.questionType === 'open_ended') {
    const keywords = snapshot.openEndedRubric?.expectedKeywords ?? [];
    return keywords.length > 0
      ? `Palavras-chave esperadas: ${keywords.join(', ')}`
      : 'Avaliação discursiva (rubrica livre)';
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
  otherAttempts = [],
  onAmendResponse,
  onBackToSimulations,
  onViewAnalytics,
  onRetrySimulation,
}) => {
  const [amendingQuestionId, setAmendingQuestionId] = useState<string | null>(null);
  const [amendIsCorrect, setAmendIsCorrect] = useState<boolean>(true);
  const [amendScore, setAmendScore] = useState<string>('1');
  const [amendReason, setAmendReason] = useState<string>('');
  const [compareBaselineId, setCompareBaselineId] = useState<string>('');

  const comparableAttempts = useMemo(
    () =>
      otherAttempts.filter(
        (a) =>
          a.id !== attempt.id &&
          a.simulationId === attempt.simulationId &&
          a.status === 'finished' &&
          a.lifecycleStatus === 'active'
      ),
    [otherAttempts, attempt.id, attempt.simulationId]
  );

  const selectedBaseline = useMemo(
    () => comparableAttempts.find((a) => a.id === compareBaselineId) ?? comparableAttempts[0] ?? null,
    [comparableAttempts, compareBaselineId]
  );

  const totalQuestions = attempt.totalQuestions ?? attempt.snapshots.length;
  const correctCount = attempt.correctCount ?? 0;
  const rawScore =
    typeof attempt.scorePercentage === 'number' && Number.isFinite(attempt.scorePercentage)
      ? attempt.scorePercentage
      : totalQuestions > 0
      ? (correctCount / totalQuestions) * 100
      : 0;
  const formattedScore = `${rawScore.toFixed(1)}%`;
  const averageSecondsPerQuestion =
    totalQuestions > 0 ? Math.round(attempt.elapsedSeconds / totalQuestions) : 0;

  let incorrectCount = 0;
  let unansweredCount = 0;
  const byDifficulty = new Map<string, { total: number; correct: number }>();
  const byTheme = new Map<string, { total: number; correct: number }>();

  for (const snap of attempt.snapshots) {
    const resp = resolveAttemptResponse(attempt, snap.questionId);
    const isCorrect = resp?.isCorrect === true;
    if (!resp || resp.submittedAnswer === null || resp.submittedAnswer === undefined) {
      unansweredCount += 1;
    } else if (resp.isCorrect === false) {
      incorrectCount += 1;
    }

    const diffKey = snap.difficulty || 'medium';
    const diffEntry = byDifficulty.get(diffKey) ?? { total: 0, correct: 0 };
    diffEntry.total += 1;
    if (isCorrect) diffEntry.correct += 1;
    byDifficulty.set(diffKey, diffEntry);

    const primaryClass = snap.classifications[0];
    const themeKey = primaryClass
      ? primaryClass.subjectId
        ? `${primaryClass.disciplineId} / ${primaryClass.subjectId}`
        : primaryClass.disciplineId
      : 'Sem classificação';
    const themeEntry = byTheme.get(themeKey) ?? { total: 0, correct: 0 };
    themeEntry.total += 1;
    if (isCorrect) themeEntry.correct += 1;
    byTheme.set(themeKey, themeEntry);
  }

  const comparisonSummary = useMemo(() => {
    if (!selectedBaseline) return null;
    const baseScore = selectedBaseline.scorePercentage ?? 0;
    const scoreDelta = rawScore - baseScore;
    const timeDelta = attempt.elapsedSeconds - selectedBaseline.elapsedSeconds;
    let improved = 0;
    let regressed = 0;
    for (const snap of attempt.snapshots) {
      const curr = resolveAttemptResponse(attempt, snap.questionId);
      const prev = resolveAttemptResponse(selectedBaseline, snap.questionId);
      if (prev?.isCorrect === false && curr?.isCorrect === true) improved += 1;
      if (prev?.isCorrect === true && curr?.isCorrect === false) regressed += 1;
    }
    return { scoreDelta, timeDelta, improved, regressed };
  }, [selectedBaseline, rawScore, attempt]);

  const handleSaveAmend = async (questionId: string) => {
    if (!onAmendResponse || !amendReason.trim()) return;
    const parsedScore = Number.parseFloat(amendScore);
    const safeScore = Number.isFinite(parsedScore)
      ? Math.max(0, Math.min(1, parsedScore))
      : amendIsCorrect
      ? 1
      : 0;
    await onAmendResponse(questionId, amendIsCorrect, safeScore, amendReason.trim());
    setAmendingQuestionId(null);
    setAmendReason('');
  };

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
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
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
        <div
          className="p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs opacity-70">Tempo médio/questão</div>
          <div className="text-xl font-extrabold tabular-clock">
            {formatElapsedTime(averageSecondsPerQuestion)}
          </div>
        </div>
      </div>

      {/* Breakdown by Theme & Difficulty (UC-19) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          className="p-4 rounded-lg border space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h4 className="text-xs font-bold uppercase tracking-wide opacity-80">
            Desempenho por Tema
          </h4>
          <ul className="space-y-1.5 text-xs">
            {[...byTheme.entries()].map(([theme, stats]) => {
              const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
              return (
                <li key={theme} className="flex items-center justify-between gap-2">
                  <span className="truncate">{theme}</span>
                  <span className="font-semibold shrink-0">
                    {stats.correct}/{stats.total} ({pct}%)
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div
          className="p-4 rounded-lg border space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h4 className="text-xs font-bold uppercase tracking-wide opacity-80">
            Desempenho por Dificuldade
          </h4>
          <ul className="space-y-1.5 text-xs">
            {[...byDifficulty.entries()].map(([diff, stats]) => {
              const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
              return (
                <li key={diff} className="flex items-center justify-between gap-2">
                  <span className="capitalize">{diff}</span>
                  <span className="font-semibold shrink-0">
                    {stats.correct}/{stats.total} ({pct}%)
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Attempt Comparison (UC-19) */}
      {comparableAttempts.length > 0 && selectedBaseline && comparisonSummary && (
        <div
          className="p-4 rounded-lg border space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wide opacity-80">
              Comparação entre Tentativas
            </h4>
            <select
              aria-label="Selecionar tentativa para comparação"
              value={selectedBaseline.id}
              onChange={(e) => setCompareBaselineId(e.target.value)}
              className="px-2 py-1 rounded border text-xs"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              {comparableAttempts.map((other) => (
                <option key={other.id} value={other.id}>
                  Tentativa {other.id} ({(other.scorePercentage ?? 0).toFixed(1)}%)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <div>
              <span className="opacity-70 block">Delta de nota</span>
              <span className="font-bold">
                {comparisonSummary.scoreDelta >= 0 ? '+' : ''}
                {comparisonSummary.scoreDelta.toFixed(1)}%
              </span>
            </div>
            <div>
              <span className="opacity-70 block">Delta de tempo</span>
              <span className="font-bold">
                {comparisonSummary.timeDelta >= 0 ? '+' : '-'}
                {formatElapsedTime(Math.abs(comparisonSummary.timeDelta))}
              </span>
            </div>
            <div>
              <span className="opacity-70 block">Melhorias</span>
              <span className="font-bold">{comparisonSummary.improved}</span>
            </div>
            <div>
              <span className="opacity-70 block">Regressões</span>
              <span className="font-bold">{comparisonSummary.regressed}</span>
            </div>
          </div>
        </div>
      )}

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

              {resp?.openEvaluation && (
                <div
                  className="p-2.5 rounded border text-xs leading-relaxed"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <span className="font-bold block opacity-70 mb-0.5">
                    Avaliação Discursiva (
                    {resp.openEvaluation.evaluatedBy === 'ai'
                      ? `IA: ${resp.openEvaluation.aiModel}`
                      : 'Usuário'}
                    )
                  </span>
                  <p>{resp.openEvaluation.feedback}</p>
                </div>
              )}

              {/* Post-completion revisions history & inline amendment (UC-18) */}
              {attempt.revisions.filter((r) => r.questionId === snap.questionId).length > 0 && (
                <div
                  className="p-2.5 rounded border text-xs space-y-1"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  <span className="font-bold block opacity-70">Histórico de revisões</span>
                  {attempt.revisions
                    .filter((r) => r.questionId === snap.questionId)
                    .map((rev) => (
                      <div key={rev.id} className="opacity-90">
                        {rev.amendedAt}: {rev.previousIsCorrect ? 'Acerto' : 'Erro'} →{' '}
                        {rev.newIsCorrect ? 'Acerto' : 'Erro'} ({rev.reason})
                      </div>
                    ))}
                </div>
              )}

              {onAmendResponse && (
                <div className="pt-1">
                  {amendingQuestionId === snap.questionId ? (
                    <div
                      className="p-3 rounded border space-y-2 text-xs"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 font-semibold">
                          <input
                            type="checkbox"
                            checked={amendIsCorrect}
                            onChange={(e) => {
                              setAmendIsCorrect(e.target.checked);
                              setAmendScore(e.target.checked ? '1' : '0');
                            }}
                          />
                          Marcar como correta
                        </label>
                        <label className="flex items-center gap-1.5">
                          <span>Nota (0..1):</span>
                          <input
                            type="number"
                            min="0"
                            max="1"
                            step="0.1"
                            value={amendScore}
                            onChange={(e) => setAmendScore(e.target.value)}
                            className="w-16 px-1.5 py-0.5 rounded border"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        value={amendReason}
                        onChange={(e) => setAmendReason(e.target.value)}
                        placeholder="Justificativa da revisão pós-finalização..."
                        className="w-full px-2 py-1 rounded border"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={!amendReason.trim()}
                          onClick={() => handleSaveAmend(snap.questionId)}
                          className="px-2.5 py-1 rounded font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary-fg)',
                          }}
                        >
                          Salvar revisão
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAmendingQuestionId(null);
                            setAmendReason('');
                          }}
                          className="px-2.5 py-1 rounded border cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAmendingQuestionId(snap.questionId);
                        setAmendIsCorrect(!(resp?.isCorrect ?? false));
                        setAmendScore(!(resp?.isCorrect ?? false) ? '1' : '0');
                        setAmendReason('');
                      }}
                      className="px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      Revisar / Alterar correção
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
