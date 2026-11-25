import { useState } from 'react';
import {
  DashboardSummaryDto,
  EvolutionBucketDto,
} from '../../application/analytics/AnalyticsApplicationService';
import {
  WeakPointFactorWeights,
  WeakPointFactorWeightsProps,
} from '../../domain/analytics/WeakPointFactorWeights';
import { WeakPointRecord } from '../../domain/analytics/WeakPointModels';
import {
  AccessibleAnalyticsPresenter,
  KnowledgeNodeNameLookup,
} from '../features/analytics/AccessibleAnalyticsPresenter';

export type EvolutionGranularity = 'day' | 'week';

export interface AnalyticsDashboardPanelProps {
  readonly summary: DashboardSummaryDto | null;
  readonly evolutionSeries: ReadonlyArray<EvolutionBucketDto>;
  readonly weakPoints: ReadonlyArray<WeakPointRecord>;
  readonly wrongQuestionIds: ReadonlyArray<string>;
  readonly currentWeights?: WeakPointFactorWeightsProps;
  readonly currentMinSampleSize?: number;
  readonly knowledgeLookup?: KnowledgeNodeNameLookup;
  readonly isLoading?: boolean;
  readonly error?: string | null;
  readonly onChangeEvolutionFilter?: (periodDays: number | undefined, granularity: EvolutionGranularity) => Promise<void> | void;
  readonly onApplyWeightsConfig?: (
    weights: WeakPointFactorWeightsProps,
    minSampleSize: number
  ) => Promise<void> | void;
  readonly onGenerateRecoverySimulation?: (targetWeakPointNodeId?: string) => Promise<void> | void;
  readonly onSelectWrongQuestion?: (questionId: string) => void;
}

export function getDefaultWeightsFormState(): WeakPointFactorWeightsProps {
  const defaults = WeakPointFactorWeights.defaultWeights();
  return {
    accuracyWeight: defaults.accuracyWeight,
    errorVolumeWeight: defaults.errorVolumeWeight,
    recencyWeight: defaults.recencyWeight,
    difficultyWeight: defaults.difficultyWeight,
    timePressureWeight: defaults.timePressureWeight,
  };
}

export function validateWeightsForm(
  weights: WeakPointFactorWeightsProps,
  minSampleSize: number
): { valid: boolean; sum: number; error: string | null } {
  const sum = Number(
    (
      weights.accuracyWeight +
      weights.errorVolumeWeight +
      weights.recencyWeight +
      weights.difficultyWeight +
      weights.timePressureWeight
    ).toFixed(4)
  );

  if (!Number.isInteger(minSampleSize) || minSampleSize < 1) {
    return {
      valid: false,
      sum,
      error: 'A amostra mínima (N_min) deve ser um número inteiro maior ou igual a 1.',
    };
  }

  try {
    new WeakPointFactorWeights(weights);
    return { valid: true, sum, error: null };
  } catch (err: unknown) {
    return {
      valid: false,
      sum,
      error: err instanceof Error ? err.message : 'Pesos inválidos (P-02).',
    };
  }
}

export function AnalyticsDashboardPanel({
  summary,
  evolutionSeries,
  weakPoints,
  wrongQuestionIds,
  currentWeights,
  currentMinSampleSize = 5,
  knowledgeLookup,
  isLoading = false,
  error = null,
  onChangeEvolutionFilter,
  onApplyWeightsConfig,
  onGenerateRecoverySimulation,
  onSelectWrongQuestion,
}: AnalyticsDashboardPanelProps) {
  const [periodDays, setPeriodDays] = useState<number | undefined>(30);
  const [granularity, setGranularity] = useState<EvolutionGranularity>('day');
  const [weightsForm, setWeightsForm] = useState<WeakPointFactorWeightsProps>(
    currentWeights ?? getDefaultWeightsFormState()
  );
  const [minSampleSize, setMinSampleSize] = useState<number>(currentMinSampleSize);
  const [configFeedback, setConfigFeedback] = useState<string | null>(null);

  const tableRows = AccessibleAnalyticsPresenter.toAccessibleTableRows(weakPoints, knowledgeLookup);
  const tableMeta = AccessibleAnalyticsPresenter.getTableMetadata();
  const validation = validateWeightsForm(weightsForm, minSampleSize);

  const handleEvolutionFilterChange = async (
    nextPeriod: number | undefined,
    nextGranularity: EvolutionGranularity
  ) => {
    setPeriodDays(nextPeriod);
    setGranularity(nextGranularity);
    if (onChangeEvolutionFilter) {
      await onChangeEvolutionFilter(nextPeriod, nextGranularity);
    }
  };

  const handleWeightFieldChange = (field: keyof WeakPointFactorWeightsProps, rawValue: string) => {
    const parsed = Number.parseFloat(rawValue);
    setWeightsForm((prev) => ({
      ...prev,
      [field]: Number.isNaN(parsed) ? 0 : parsed,
    }));
    setConfigFeedback(null);
  };

  const handleApplyConfig = async () => {
    if (!validation.valid) {
      setConfigFeedback(validation.error);
      return;
    }
    if (onApplyWeightsConfig) {
      await onApplyWeightsConfig(weightsForm, minSampleSize);
      setConfigFeedback('Configuração de pesos e amostra mínima aplicada.');
    }
  };

  const handleResetDefaults = async () => {
    const defaults = getDefaultWeightsFormState();
    setWeightsForm(defaults);
    setMinSampleSize(5);
    setConfigFeedback(null);
    if (onApplyWeightsConfig) {
      await onApplyWeightsConfig(defaults, 5);
      setConfigFeedback('Pesos padrão (DD-03) restaurados.');
    }
  };

  return (
    <section
      aria-label="Painel de Desempenho e Pontos Fracos"
      className="flex flex-col gap-6 p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Desempenho e Pontos Fracos (BC-03)</h2>
          <p className="text-sm opacity-80">
            Evolução temporal, diagnóstico de pontos fracos, pesos configuráveis e recuperação.
          </p>
        </div>
        {onGenerateRecoverySimulation && (
          <button
            type="button"
            disabled={isLoading || weakPoints.length === 0}
            onClick={() => onGenerateRecoverySimulation()}
            className="rounded px-3 py-2 text-sm font-medium bg-indigo-600 text-white disabled:opacity-50"
          >
            Gerar Simulado de Recuperação
          </button>
        )}
      </header>

      {error && (
        <div role="alert" className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Resumo Global (UC-21) */}
      {summary && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded border p-3">
            <div className="text-xs opacity-70">Acurácia Global</div>
            <div className="text-xl font-bold">{summary.globalAccuracyPercentage.toFixed(1)}%</div>
          </div>
          <div className="rounded border p-3">
            <div className="text-xs opacity-70">Questões Respondidas</div>
            <div className="text-xl font-bold">{summary.totalQuestionsAnswered}</div>
          </div>
          <div className="rounded border p-3">
            <div className="text-xs opacity-70">Tempo Médio / Questão</div>
            <div className="text-xl font-bold">
              {Math.round(summary.averageTimePerQuestionSeconds)}s
            </div>
          </div>
        </div>
      )}

      {/* Evolução Temporal (UC-22) */}
      <div className="rounded border p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Evolução Temporal</h3>
          <div className="flex items-center gap-2">
            <select
              aria-label="Período de evolução"
              value={periodDays ?? 'all'}
              onChange={(e) => {
                const val = e.target.value === 'all' ? undefined : Number(e.target.value);
                void handleEvolutionFilterChange(val, granularity);
              }}
              className="rounded border px-2 py-1 text-sm"
            >
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
              <option value="all">Todo o período</option>
            </select>
            <select
              aria-label="Granularidade da evolução"
              value={granularity}
              onChange={(e) =>
                void handleEvolutionFilterChange(periodDays, e.target.value as EvolutionGranularity)
              }
              className="rounded border px-2 py-1 text-sm"
            >
              <option value="day">Por Dia</option>
              <option value="week">Por Semana</option>
            </select>
          </div>
        </div>

        {evolutionSeries.length === 0 ? (
          <p className="text-sm opacity-75">Nenhuma tentativa finalizada no período selecionado.</p>
        ) : (
          <ul aria-label="Série temporal de evolução" className="flex flex-col gap-2">
            {evolutionSeries.map((bucket) => (
              <li
                key={bucket.bucketKey}
                className="flex items-center justify-between rounded border px-3 py-2 text-sm"
              >
                <span className="font-mono">{bucket.bucketKey}</span>
                <span>
                  {bucket.correctCount}/{bucket.questionsAnswered} acertos (
                  {bucket.accuracyPercentage.toFixed(1)}%)
                </span>
                <span className="opacity-75">
                  {Math.round(bucket.averageTimePerQuestionSeconds)}s/questão
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pontos Fracos & Simulado de Recuperação (UC-23, UC-25, UC-26) */}
      <div className="rounded border p-4">
        <h3 className="mb-3 text-base font-semibold">Pontos Fracos Detectados</h3>
        {tableRows.length === 0 ? (
          <p className="text-sm opacity-75">
            Nenhum ponto fraco ativo com amostra mínima de {minSampleSize} respostas.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              role={tableMeta.role}
              aria-label={tableMeta.ariaLabel}
              className="w-full border-collapse text-left text-sm"
            >
              <caption className="sr-only">{tableMeta.caption}</caption>
              <thead>
                <tr className="border-b">
                  {tableMeta.columns.map((col) => (
                    <th key={col.key} className="px-2 py-2 font-medium">
                      {col.header}
                    </th>
                  ))}
                  {onGenerateRecoverySimulation && <th className="px-2 py-2 font-medium">Ação</th>}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row, idx) => {
                  const wp = weakPoints[idx];
                  return (
                    <tr key={row.id} aria-label={row.ariaRowLabel} className="border-b">
                      <td className="px-2 py-2 font-medium">{row.nodeLabel}</td>
                      <td className="px-2 py-2">{row.severityLabel}</td>
                      <td className="px-2 py-2">{row.severityScoreFormatted}</td>
                      <td className="px-2 py-2">{row.dominantFactorLabel}</td>
                      <td className="px-2 py-2">{row.recoveryLabel}</td>
                      <td className="px-2 py-2">{row.sampleSize}</td>
                      {onGenerateRecoverySimulation && (
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            onClick={() => onGenerateRecoverySimulation(wp.nodeRefId)}
                            className="rounded border px-2 py-1 text-xs"
                          >
                            Recuperar
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Configuração de Pesos e Amostra Mínima (UC-24, DD-03, P-02) */}
      <div className="rounded border p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold">Configuração de Pesos (DD-03)</h3>
          <span className="text-xs">Soma atual: {validation.sum.toFixed(2)} (deve ser 1.00)</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col text-xs">
            Taxa de Erro (F_acc)
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={weightsForm.accuracyWeight}
              onChange={(e) => handleWeightFieldChange('accuracyWeight', e.target.value)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
          <label className="flex flex-col text-xs">
            Volume de Erros (F_err)
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={weightsForm.errorVolumeWeight}
              onChange={(e) => handleWeightFieldChange('errorVolumeWeight', e.target.value)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
          <label className="flex flex-col text-xs">
            Recência (F_rec)
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={weightsForm.recencyWeight}
              onChange={(e) => handleWeightFieldChange('recencyWeight', e.target.value)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
          <label className="flex flex-col text-xs">
            Dificuldade (F_diff)
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={weightsForm.difficultyWeight}
              onChange={(e) => handleWeightFieldChange('difficultyWeight', e.target.value)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
          <label className="flex flex-col text-xs">
            Pressão de Tempo (F_time)
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              value={weightsForm.timePressureWeight}
              onChange={(e) => handleWeightFieldChange('timePressureWeight', e.target.value)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
          <label className="flex flex-col text-xs">
            Amostra Mínima (N_min)
            <input
              type="number"
              step="1"
              min="1"
              value={minSampleSize}
              onChange={(e) => setMinSampleSize(Number.parseInt(e.target.value, 10) || 1)}
              className="mt-1 rounded border px-2 py-1 text-sm"
            />
          </label>
        </div>

        {configFeedback && (
          <p className="mt-2 text-xs" role="status">
            {configFeedback}
          </p>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={!validation.valid || isLoading}
            onClick={() => void handleApplyConfig()}
            className="rounded bg-indigo-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          >
            Aplicar Pesos
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleResetDefaults()}
            className="rounded border px-3 py-1.5 text-sm"
          >
            Restaurar Padrão (DD-03)
          </button>
        </div>
      </div>

      {/* Lista de Questões Erradas (UC-27) */}
      <div className="rounded border p-4">
        <h3 className="mb-2 text-base font-semibold">
          Questões Erradas ({wrongQuestionIds.length})
        </h3>
        {wrongQuestionIds.length === 0 ? (
          <p className="text-sm opacity-75">Nenhuma questão errada registrada.</p>
        ) : (
          <ul aria-label="Lista de questões erradas" className="flex flex-wrap gap-2">
            {wrongQuestionIds.map((qId) => (
              <li key={qId}>
                <button
                  type="button"
                  onClick={() => onSelectWrongQuestion?.(qId)}
                  className="rounded border px-2 py-1 font-mono text-xs"
                >
                  {qId}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
