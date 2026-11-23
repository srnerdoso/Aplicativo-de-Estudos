import { describe, it, expect } from 'vitest';
import { AccessibleAnalyticsPresenter } from '../AccessibleAnalyticsPresenter';
import { WeakPointRecord } from '../../../../domain/analytics/WeakPointModels';
import { KnowledgeNodeRef } from '../../../../domain/shared/KnowledgeNodeRef';

function makeWeakPoint(id: string, nodeRef: KnowledgeNodeRef): WeakPointRecord {
  return {
    id,
    nodeRef,
    severityScore: 0.78,
    severityLevel: 'critical',
    recoveryStatus: 'active',
    sampleSize: 12,
    errorRate: 0.65,
    factorsBreakdown: {
      accuracyFactor: 0.65,
      errorVolumeFactor: 0.5,
      recencyFactor: 0.4,
      difficultyPenaltyFactor: 0.3,
      timePressureFactor: 0.2,
    },
    lastEvaluatedAt: '2026-04-01T12:00:00.000Z',
  } as unknown as WeakPointRecord;
}

describe('AccessibleAnalyticsPresenter — Friendly Knowledge Node Names (Issue #41)', () => {
  const lookup = {
    disciplines: [{ id: 'disc-const', name: 'Direito Constitucional' }],
    subjects: [{ id: 'subj-dir-fund', name: 'Direitos Fundamentais' }],
    subtopics: [{ id: 'sub-art-5', name: 'Artigo 5º — Garantias Individuais' }],
  };

  it('resolves discipline, subject, and subtopic nodeKeys to friendly names in table rows and ariaRowLabel', () => {
    const records = [
      makeWeakPoint('wp-1', KnowledgeNodeRef.forDiscipline('disc-const')),
      makeWeakPoint('wp-2', KnowledgeNodeRef.forSubject('disc-const', 'subj-dir-fund')),
      makeWeakPoint('wp-3', KnowledgeNodeRef.forSubtopic('disc-const', 'subj-dir-fund', 'sub-art-5')),
    ];

    const rows = AccessibleAnalyticsPresenter.toAccessibleTableRows(records, lookup);

    expect(rows[0].nodeKey).toBe('discipline:disc-const');
    expect(rows[0].nodeLabel).toBe('Direito Constitucional');
    expect(rows[0].ariaRowLabel).toContain('Tópico Direito Constitucional: severidade');
    expect(rows[0].ariaRowLabel).not.toContain('discipline:disc-const');

    expect(rows[1].nodeKey).toBe('subject:subj-dir-fund');
    expect(rows[1].nodeLabel).toBe('Direitos Fundamentais');
    expect(rows[1].ariaRowLabel).toContain('Tópico Direitos Fundamentais: severidade');

    expect(rows[2].nodeKey).toBe('subtopic:sub-art-5');
    expect(rows[2].nodeLabel).toBe('Artigo 5º — Garantias Individuais');
    expect(rows[2].ariaRowLabel).toContain('Tópico Artigo 5º — Garantias Individuais: severidade');
  });

  it('falls back to raw nodeKey when node is not found or lookup is omitted', () => {
    const unknownRecord = makeWeakPoint('wp-unknown', KnowledgeNodeRef.forDiscipline('disc-missing'));

    const rowsWithLookup = AccessibleAnalyticsPresenter.toAccessibleTableRows([unknownRecord], lookup);
    expect(rowsWithLookup[0].nodeLabel).toBe('discipline:disc-missing');
    expect(rowsWithLookup[0].ariaRowLabel).toContain('Tópico discipline:disc-missing: severidade');

    const rowsWithoutLookup = AccessibleAnalyticsPresenter.toAccessibleTableRows([unknownRecord]);
    expect(rowsWithoutLookup[0].nodeLabel).toBe('discipline:disc-missing');
  });

  it('resolves friendly nodeLabel in toChartDiagnosticModel and falls back when missing', () => {
    const knownRecord = makeWeakPoint('wp-1', KnowledgeNodeRef.forDiscipline('disc-const'));
    const unknownRecord = makeWeakPoint('wp-2', KnowledgeNodeRef.forSubject('disc-const', 'subj-missing'));

    const knownModel = AccessibleAnalyticsPresenter.toChartDiagnosticModel(knownRecord, lookup);
    expect(knownModel.nodeKey).toBe('discipline:disc-const');
    expect(knownModel.nodeLabel).toBe('Direito Constitucional');

    const unknownModel = AccessibleAnalyticsPresenter.toChartDiagnosticModel(unknownRecord, lookup);
    expect(unknownModel.nodeKey).toBe('subject:subj-missing');
    expect(unknownModel.nodeLabel).toBe('subject:subj-missing');
  });
});
