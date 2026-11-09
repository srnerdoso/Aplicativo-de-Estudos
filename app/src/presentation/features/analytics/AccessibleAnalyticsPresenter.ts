import {
  FactorBreakdown,
  WeakPointRecord,
  WeakPointSeverityLevel,
  WeakPointRecoveryStatus,
} from '../../../domain/analytics/WeakPointModels';

export interface AccessibleAnalyticsTableRow {
  readonly id: string;
  readonly nodeKey: string;
  readonly severityScoreFormatted: string;
  readonly severityScoreRaw: number;
  readonly severityLabel: string;
  readonly recoveryLabel: string;
  readonly dominantFactorLabel: string;
  readonly dominantFactorKey: keyof FactorBreakdown;
  readonly dominantFactorValue: number;
  readonly sampleSize: number;
  readonly errorRateFormatted: string;
  readonly ariaRowLabel: string;
}

export interface FactorDetailItem {
  readonly key: keyof FactorBreakdown;
  readonly label: string;
  readonly value: number;
  readonly valueFormatted: string;
  readonly weightDefault: number;
}

export interface ChartDiagnosticModel {
  readonly nodeKey: string;
  readonly severityScore: number;
  readonly severityLevel: WeakPointSeverityLevel;
  readonly factors: FactorDetailItem[];
}

export const SEVERITY_LABELS: Record<WeakPointSeverityLevel, string> = {
  normal: 'Estável',
  attention: 'Atenção Inicial',
  moderate: 'Ponto de Atenção Moderado',
  critical: 'Ponto Fraco Crítico',
};

export const RECOVERY_LABELS: Record<WeakPointRecoveryStatus, string> = {
  active: 'Ativo (Pendente de Recuperação)',
  in_recovery: 'Em Recuperação Progressiva',
  recovered: 'Dominado (3+ acertos e >= 3.0 pts)',
};

export const FACTOR_METADATA: Record<keyof FactorBreakdown, { label: string; weight: number }> = {
  accuracyFactor: { label: 'Taxa de Erro (Acurácia)', weight: 0.35 },
  errorVolumeFactor: { label: 'Frequência de Erros (Volume)', weight: 0.25 },
  recencyFactor: { label: 'Recência dos Erros', weight: 0.15 },
  difficultyPenaltyFactor: { label: 'Penalidade por Dificuldade', weight: 0.15 },
  timePressureFactor: { label: 'Pressão de Tempo', weight: 0.10 },
};

/**
 * Presenter transforming domain weak point analytics into WCAG AAA accessible tables
 * and structured chart visualization models.
 */
export class AccessibleAnalyticsPresenter {
  /**
   * Transforms domain WeakPointRecords into WCAG-accessible semantic table rows.
   */
  public static toAccessibleTableRows(
    records: ReadonlyArray<WeakPointRecord>
  ): AccessibleAnalyticsTableRow[] {
    return records.map((rec) => {
      const fb = rec.factorsBreakdown;
      const candidates: Array<{
        key: keyof FactorBreakdown;
        label: string;
        value: number;
      }> = [
        { key: 'accuracyFactor', label: FACTOR_METADATA.accuracyFactor.label, value: fb.accuracyFactor },
        { key: 'errorVolumeFactor', label: FACTOR_METADATA.errorVolumeFactor.label, value: fb.errorVolumeFactor },
        { key: 'recencyFactor', label: FACTOR_METADATA.recencyFactor.label, value: fb.recencyFactor },
        { key: 'difficultyPenaltyFactor', label: FACTOR_METADATA.difficultyPenaltyFactor.label, value: fb.difficultyPenaltyFactor },
        { key: 'timePressureFactor', label: FACTOR_METADATA.timePressureFactor.label, value: fb.timePressureFactor },
      ];

      // Sort descending by value to detect dominant factor; accuracyFactor has priority on ties
      candidates.sort((a, b) => b.value - a.value);
      const dominant = candidates[0];

      const severityScoreFormatted = `${Math.round(rec.severityScore * 100)}%`;
      const errorRateFormatted = `${Math.round(rec.errorRate * 100)}%`;
      const severityLabel = SEVERITY_LABELS[rec.severityLevel] || rec.severityLevel;
      const recoveryLabel = RECOVERY_LABELS[rec.recoveryStatus] || rec.recoveryStatus;
      const nodeKey =
        typeof (rec as any).nodeRef?.toKey === 'function'
          ? (rec as any).nodeRef.toKey()
          : (rec as any).nodeRefId || rec.id;

      const ariaRowLabel = `Tópico ${nodeKey}: severidade ${severityLabel} (${severityScoreFormatted}), status ${recoveryLabel}, fator principal: ${dominant.label} (${Math.round(dominant.value * 100)}%), com base em ${rec.sampleSize} questões avaliadas.`;

      return {
        id: rec.id,
        nodeKey,
        severityScoreFormatted,
        severityScoreRaw: rec.severityScore,
        severityLabel,
        recoveryLabel,
        dominantFactorLabel: dominant.label,
        dominantFactorKey: dominant.key,
        dominantFactorValue: dominant.value,
        sampleSize: rec.sampleSize,
        errorRateFormatted,
        ariaRowLabel,
      };
    });
  }

  /**
   * Transforms a single WeakPointRecord into a 5-factor diagnostic model for radar/bar charts.
   */
  public static toChartDiagnosticModel(record: WeakPointRecord): ChartDiagnosticModel {
    const fb = record.factorsBreakdown;
    const factorKeys: Array<keyof FactorBreakdown> = [
      'accuracyFactor',
      'errorVolumeFactor',
      'recencyFactor',
      'difficultyPenaltyFactor',
      'timePressureFactor',
    ];

    const factors: FactorDetailItem[] = factorKeys.map((key) => ({
      key,
      label: FACTOR_METADATA[key].label,
      value: fb[key],
      valueFormatted: `${Math.round(fb[key] * 100)}%`,
      weightDefault: FACTOR_METADATA[key].weight,
    }));

    const nodeKey =
      typeof (record as any).nodeRef?.toKey === 'function'
        ? (record as any).nodeRef.toKey()
        : (record as any).nodeRefId || record.id;

    return {
      nodeKey,
      severityScore: record.severityScore,
      severityLevel: record.severityLevel,
      factors,
    };
  }

  /**
   * Accessible table metadata for screen readers.
   */
  public static getTableMetadata() {
    return {
      role: 'table',
      ariaLabel: 'Tabela de Diagnóstico Analítico de Pontos Fracos',
      caption: 'Diagnóstico dos 5 fatores de desempenho por tópico do conhecimento',
      columns: [
        { key: 'nodeKey', header: 'Tópico de Conhecimento' },
        { key: 'severityLabel', header: 'Nível de Severidade' },
        { key: 'severityScoreFormatted', header: 'Índice de Severidade' },
        { key: 'dominantFactorLabel', header: 'Fator Crítico Dominante' },
        { key: 'recoveryLabel', header: 'Status de Recuperação' },
        { key: 'sampleSize', header: 'Amostra (Questões)' },
      ],
    };
  }
}
