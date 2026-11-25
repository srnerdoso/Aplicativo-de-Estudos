import {
  FactorBreakdown,
  WeakPointRecord,
  WeakPointSeverityLevel,
  WeakPointRecoveryStatus,
} from '../../../domain/analytics/WeakPointModels';

export type KnowledgeNodeNameResolver = (nodeKey: string) => string | undefined;

export interface KnowledgeNodeNameLookup {
  readonly disciplines?: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly subjects?: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly subtopics?: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly resolveName?: KnowledgeNodeNameResolver;
}

export interface AccessibleAnalyticsTableRow {
  readonly id: string;
  readonly nodeKey: string;
  readonly nodeLabel: string;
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
  readonly nodeLabel: string;
  readonly severityScore: number;
  readonly severityLevel: WeakPointSeverityLevel;
  readonly factors: FactorDetailItem[];
}

export const SEVERITY_LABELS: Record<WeakPointSeverityLevel, string> = {
  normal: 'Estável',
  low: 'Ponto Fraco Leve',
  moderate: 'Ponto Fraco Moderado',
  high: 'Ponto Fraco Alto',
  critical: 'Ponto Fraco Crítico',
};

export const RECOVERY_LABELS: Record<WeakPointRecoveryStatus, string> = {
  active: 'Ativo (Pendente de Recuperação)',
  in_recovery: 'Em Recuperação Progressiva',
  recovered: 'Dominado (3+ acertos e >= 3.0 pts)',
};

export const FACTOR_METADATA: Record<keyof FactorBreakdown, { label: string; weight: number }> = {
  accuracyFactor: { label: 'Taxa de Erro (Acurácia)', weight: 0.35 },
  errorVolumeFactor: { label: 'Frequência de Erros (Volume)', weight: 0.20 },
  recencyFactor: { label: 'Recência dos Erros', weight: 0.20 },
  difficultyPenaltyFactor: { label: 'Penalidade por Dificuldade', weight: 0.15 },
  timePressureFactor: { label: 'Pressão de Tempo', weight: 0.10 },
};

/**
 * Presenter transforming domain weak point analytics into WCAG AAA accessible tables
 * and structured chart visualization models.
 */
export class AccessibleAnalyticsPresenter {
  /**
   * Resolves a technical KnowledgeNodeRef key (e.g. "discipline:disc-1") into a human-friendly name
   * using BC-01 knowledge entities, falling back to the raw nodeKey when not found.
   */
  public static resolveFriendlyNodeName(
    nodeKey: string,
    lookup?: KnowledgeNodeNameLookup | KnowledgeNodeNameResolver
  ): string {
    if (!lookup) return nodeKey;

    if (typeof lookup === 'function') {
      const resolved = lookup(nodeKey);
      return resolved && resolved.trim().length > 0 ? resolved : nodeKey;
    }

    if (lookup.resolveName) {
      const resolved = lookup.resolveName(nodeKey);
      if (resolved && resolved.trim().length > 0) {
        return resolved;
      }
    }

    const colonIndex = nodeKey.indexOf(':');
    if (colonIndex > 0) {
      const kind = nodeKey.slice(0, colonIndex);
      const id = nodeKey.slice(colonIndex + 1);
      if (kind === 'discipline') {
        const found = lookup.disciplines?.find((d) => d.id === id);
        if (found?.name?.trim()) return found.name;
      } else if (kind === 'subject') {
        const found = lookup.subjects?.find((s) => s.id === id);
        if (found?.name?.trim()) return found.name;
      } else if (kind === 'subtopic') {
        const found = lookup.subtopics?.find((st) => st.id === id);
        if (found?.name?.trim()) return found.name;
      }
    } else {
      const found =
        lookup.disciplines?.find((d) => d.id === nodeKey) ??
        lookup.subjects?.find((s) => s.id === nodeKey) ??
        lookup.subtopics?.find((st) => st.id === nodeKey);
      if (found?.name?.trim()) return found.name;
    }

    return nodeKey;
  }

  /**
   * Transforms domain WeakPointRecords into WCAG-accessible semantic table rows.
   */
  public static toAccessibleTableRows(
    records: ReadonlyArray<WeakPointRecord>,
    lookup?: KnowledgeNodeNameLookup | KnowledgeNodeNameResolver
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
      const nodeLabel = AccessibleAnalyticsPresenter.resolveFriendlyNodeName(nodeKey, lookup);

      const ariaRowLabel = `Tópico ${nodeLabel}: severidade ${severityLabel} (${severityScoreFormatted}), status ${recoveryLabel}, fator principal: ${dominant.label} (${Math.round(dominant.value * 100)}%), com base em ${rec.sampleSize} questões avaliadas.`;

      return {
        id: rec.id,
        nodeKey,
        nodeLabel,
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
  public static toChartDiagnosticModel(
    record: WeakPointRecord,
    lookup?: KnowledgeNodeNameLookup | KnowledgeNodeNameResolver
  ): ChartDiagnosticModel {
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
    const nodeLabel = AccessibleAnalyticsPresenter.resolveFriendlyNodeName(nodeKey, lookup);

    return {
      nodeKey,
      nodeLabel,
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
