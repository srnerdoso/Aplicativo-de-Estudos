import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StagedOperation } from '../../../domain/ai/AiDomainModels';
import { StagedOperationsPanel } from '../StagedOperationsPanel';

describe('StagedOperationsPanel', () => {
  it('renders accessible region and preview cards for pending question and simulation drafts', () => {
    const operations: StagedOperation[] = [
      {
        operationId: 'op-q-1',
        kind: 'create_draft_question',
        summary: 'Nova questão sobre Direito Constitucional',
        payloadJson: JSON.stringify({
          statement: 'Qual o princípio que veda o confisco tributário?',
          kind: 'multiple_choice',
          difficulty: 'medium',
          alternatives: [
            { label: 'A', text: 'Anterioridade', isCorrect: false },
            { label: 'B', text: 'Não confisco', isCorrect: true },
          ],
          correctAnswer: 'B',
        }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:00:00Z',
      },
      {
        operationId: 'op-s-1',
        kind: 'create_draft_simulation',
        summary: 'Simulado rápido de Direito Administrativo',
        payloadJson: JSON.stringify({
          title: 'Simulado Express — Atos Administrativos',
          mode: 'criteria',
          questionCount: 15,
          timeLimitMinutes: 45,
        }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:01:00Z',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(StagedOperationsPanel, {
        operations,
        isProcessing: false,
        onApprove: vi.fn(),
        onReject: vi.fn(),
      }),
    );

    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Propostas da IA aguardando aprovação"');
    expect(html).toContain('Rascunho de Questão');
    expect(html).toContain('Qual o princípio que veda o confisco tributário?');
    expect(html).toContain('Múltipla escolha');
    expect(html).toContain('Média');
    expect(html).toContain('Alternativas:');
    expect(html).toContain('Gabarito:');
    expect(html).toContain('Rascunho de Simulado');
    expect(html).toContain('Simulado Express — Atos Administrativos');
    expect(html).toContain('Por critérios');
    expect(html).toContain('15');
    expect(html).toContain('45 min');
    expect(html).toContain('Aprovar');
    expect(html).toContain('Rejeitar');
    expect(html).toContain('Aguardando aprovação');
  });

  it('renders status badges for approved and rejected operations without action buttons', () => {
    const operations: StagedOperation[] = [
      {
        operationId: 'op-approved',
        kind: 'create_draft_question',
        summary: 'Questão aprovada',
        payloadJson: JSON.stringify({ statement: 'Enunciado aprovado', kind: 'true_false', difficulty: 'easy' }),
        status: 'approved',
        createdAt: '2026-11-21T19:00:00Z',
        resolvedAt: '2026-11-21T19:05:00Z',
      },
      {
        operationId: 'op-rejected',
        kind: 'create_draft_simulation',
        summary: 'Simulado rejeitado',
        payloadJson: JSON.stringify({ title: 'Simulado descartado', mode: 'manual', questionIds: ['q1', 'q2'] }),
        status: 'rejected',
        createdAt: '2026-11-21T19:02:00Z',
        resolvedAt: '2026-11-21T19:06:00Z',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(StagedOperationsPanel, {
        operations,
        isProcessing: false,
        onApprove: vi.fn(),
        onReject: vi.fn(),
      }),
    );

    expect(html).toContain('Aprovado');
    expect(html).toContain('Rejeitado');
    expect(html).not.toContain('>Aprovar<');
    expect(html).not.toContain('>Rejeitar<');
  });

  it('disables Approve and Reject buttons when isProcessing is true and handles invalid JSON safely', () => {
    const operations: StagedOperation[] = [
      {
        operationId: 'op-invalid-json',
        kind: 'create_draft_question',
        summary: 'Proposta com payload parcial',
        payloadJson: '{invalid-json',
        status: 'pending_review',
        createdAt: '2026-11-21T19:10:00Z',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(StagedOperationsPanel, {
        operations,
        isProcessing: true,
        onApprove: vi.fn(),
        onReject: vi.fn(),
      }),
    );

    expect(html).toContain('Proposta com payload parcial');
    expect(html).toContain('disabled=""');
    expect(html).toContain('Aprovar');
    expect(html).toContain('Rejeitar');
  });

  it('aligns preview with canonical AI tool schema fields (single_choice, very_hard, correctOptionId, criteria.count, timeLimitSeconds) and button aria-labels', () => {
    const operations: StagedOperation[] = [
      {
        operationId: 'op-canon-q',
        kind: 'create_draft_question',
        summary: 'Questão canônica single_choice',
        payloadJson: JSON.stringify({
          statement: 'Qual comando invalida o controle difuso?',
          kind: 'single_choice',
          difficulty: 'very_hard',
          options: [
            { id: 'A', text: 'Opção A' },
            { id: 'B', text: 'Opção B' },
          ],
          correctOptionId: 'B',
        }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:20:00Z',
      },
      {
        operationId: 'op-canon-s',
        kind: 'create_draft_simulation',
        summary: 'Simulado canônico por critérios',
        payloadJson: JSON.stringify({
          title: 'Simulado Canônico',
          mode: 'criteria',
          criteria: { nodeRefIds: ['disc-1'], count: 12 },
          timeLimitSeconds: 1800,
        }),
        status: 'pending_review',
        createdAt: '2026-11-21T19:21:00Z',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(StagedOperationsPanel, {
        operations,
        onApprove: vi.fn(),
        onReject: vi.fn(),
      }),
    );

    expect(html).toContain('Escolha única');
    expect(html).toContain('Muito difícil');
    expect(html).toContain('Gabarito:');
    expect(html).toContain('12');
    expect(html).toContain('30 min');
    expect(html).toContain('aria-label="Aprovar Questão canônica single_choice"');
    expect(html).toContain('aria-label="Rejeitar Simulado canônico por critérios"');
  });

  it('returns empty markup when operations array is empty', () => {
    const html = renderToStaticMarkup(
      React.createElement(StagedOperationsPanel, {
        operations: [],
        onApprove: vi.fn(),
        onReject: vi.fn(),
      }),
    );

    expect(html).toBe('');
  });
});
