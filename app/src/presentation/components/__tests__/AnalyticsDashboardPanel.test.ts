import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import {
  AnalyticsDashboardPanel,
  getDefaultWeightsFormState,
  validateWeightsForm,
} from '../AnalyticsDashboardPanel';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { WeakPointRecord } from '../../../domain/analytics/WeakPointModels';

describe('AnalyticsDashboardPanel (BC-03 UC-22..UC-27)', () => {
  it('provides DD-03 default weights (0.35 / 0.20 / 0.20 / 0.15 / 0.10)', () => {
    const defaults = getDefaultWeightsFormState();
    expect(defaults).toEqual({
      accuracyWeight: 0.35,
      errorVolumeWeight: 0.20,
      recencyWeight: 0.20,
      difficultyWeight: 0.15,
      timePressureWeight: 0.10,
    });
    expect(validateWeightsForm(defaults, 5)).toEqual({
      valid: true,
      sum: 1,
      error: null,
    });
  });

  it('rejects invalid weight sums or minSampleSize < 1 (P-02)', () => {
    const badSum = validateWeightsForm(
      {
        accuracyWeight: 0.5,
        errorVolumeWeight: 0.5,
        recencyWeight: 0.5,
        difficultyWeight: 0,
        timePressureWeight: 0,
      },
      5
    );
    expect(badSum.valid).toBe(false);
    expect(badSum.error).toBeTruthy();

    const badSample = validateWeightsForm(getDefaultWeightsFormState(), 0);
    expect(badSample.valid).toBe(false);
  });

  it('renders evolution series, weak points, weights config, recovery button, and wrong questions', () => {
    const wp: WeakPointRecord = {
      id: 'wp-disc-const',
      nodeRef: KnowledgeNodeRef.forDiscipline('disc-const'),
      nodeRefId: 'disc-const',
      severityScore: 0.78,
      severityLevel: 'high',
      recoveryStatus: 'active',
      consecutiveCorrect: 1,
      weightedRecoveryPoints: 1.0,
      accumulatedPoints: 1.0,
      factorsBreakdown: {
        accuracyFactor: 0.8,
        errorVolumeFactor: 0.6,
        recencyFactor: 0.9,
        difficultyPenaltyFactor: 0.7,
        timePressureFactor: 0.5,
      },
      sampleSize: 6,
      errorRate: 0.8,
      lastEvaluatedAt: '2026-10-30T12:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      createElement(AnalyticsDashboardPanel, {
        summary: {
          globalAccuracyPercentage: 62.5,
          totalQuestionsAnswered: 16,
          totalTimeSpentSeconds: 960,
          averageTimePerQuestionSeconds: 60,
          byDiscipline: {},
          bySubject: {},
          byDifficulty: {},
          byQuestionType: {},
        },
        evolutionSeries: [
          {
            bucketKey: '2026-10-30',
            questionsAnswered: 8,
            correctCount: 5,
            accuracyPercentage: 62.5,
            averageTimePerQuestionSeconds: 60,
          },
        ],
        weakPoints: [wp],
        wrongQuestionIds: ['q-err-1', 'q-err-2'],
        knowledgeLookup: {
          disciplines: [{ id: 'disc-const', name: 'Direito Constitucional' }],
        },
        onGenerateRecoverySimulation: () => undefined,
      })
    );

    expect(html).toContain('Evolução Temporal');
    expect(html).toContain('2026-10-30');
    expect(html).toContain('Direito Constitucional');
    expect(html).toContain('Ponto Fraco Alto');
    expect(html).toContain('Configuração de Pesos (DD-03)');
    expect(html).toContain('Gerar Simulado de Recuperação');
    expect(html).toContain('q-err-1');
    expect(html).toContain('q-err-2');
  });
});
