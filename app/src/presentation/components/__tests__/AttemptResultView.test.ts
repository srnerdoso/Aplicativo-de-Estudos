import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { AttemptResultView } from '../AttemptResultView';
import {
  AttemptDto,
  QuestionResponseDto,
} from '../../../application/simulation/AttemptApplicationService';
import { QuestionSnapshot } from '../../../domain/question/QuestionSnapshot';

function makeFinishedAttempt(): AttemptDto {
  const snap1 = QuestionSnapshot.create({
    questionId: 'q-1',
    version: 1,
    questionType: 'single_choice',
    statement: 'Qual a complexidade de busca binária?',
    statementFormat: 'PLAIN_TEXT',
    options: [
      { id: 'o1', text: 'O(n)' },
      { id: 'o2', text: 'O(log n)' },
    ],
    correctOptionId: 'o2',
    explanation: 'Busca binária divide o espaço de busca pela metade a cada passo.',
    difficulty: 'EASY',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });

  const snap2 = QuestionSnapshot.create({
    questionId: 'q-2',
    version: 1,
    questionType: 'true_false',
    statement: 'SQLite suporta modo WAL.',
    statementFormat: 'PLAIN_TEXT',
    trueFalseValue: true,
    explanation: 'PRAGMA journal_mode = WAL habilita leitura e escrita concorrentes.',
    difficulty: 'EASY',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });

  const snap3 = QuestionSnapshot.create({
    questionId: 'q-3',
    version: 1,
    questionType: 'single_choice',
    statement: 'Qual estrutura segue LIFO?',
    statementFormat: 'PLAIN_TEXT',
    options: [
      { id: 'p1', text: 'Fila' },
      { id: 'p2', text: 'Pilha' },
    ],
    correctOptionId: 'p2',
    explanation: 'Pilha (Stack) é Last-In, First-Out.',
    difficulty: 'MEDIUM',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });

  const responses = new Map<string, QuestionResponseDto>([
    [
      'q-1',
      {
        questionId: 'q-1',
        positionIndex: 0,
        snapshot: snap1,
        submittedAnswer: { kind: 'single_choice', selectedOptionId: 'o2' },
        isCorrect: true,
        scoreAwarded: 1,
        elapsedSeconds: 30,
        timeSpentSeconds: 30,
        flaggedForReview: false,
        answeredAt: '2026-11-22T10:01:00.000Z',
      },
    ],
    [
      'q-2',
      {
        questionId: 'q-2',
        positionIndex: 1,
        snapshot: snap2,
        submittedAnswer: { kind: 'true_false', value: false },
        isCorrect: false,
        scoreAwarded: 0,
        elapsedSeconds: 25,
        timeSpentSeconds: 25,
        flaggedForReview: false,
        answeredAt: '2026-11-22T10:02:00.000Z',
      },
    ],
    [
      'q-3',
      {
        questionId: 'q-3',
        positionIndex: 2,
        snapshot: snap3,
        submittedAnswer: null,
        isCorrect: null,
        scoreAwarded: 0,
        elapsedSeconds: 0,
        timeSpentSeconds: 0,
        flaggedForReview: false,
        answeredAt: null,
      },
    ],
  ]);

  return {
    id: 'att-finished-1',
    simulationId: 'sim-1',
    status: 'finished',
    startedAt: '2026-11-22T10:00:00.000Z',
    finishedAt: '2026-11-22T10:02:05.000Z',
    elapsedSeconds: 125,
    scorePercentage: 66.6667,
    correctCount: 2,
    totalQuestions: 3,
    snapshots: [snap1, snap2, snap3],
    responses,
    revisions: [],
    lifecycleStatus: 'active',
  };
}

describe('AttemptResultView (#28)', () => {
  it('renders score summary, correct/total, incorrect/unanswered counts, and formatted tabular-clock elapsed time', () => {
    const attempt = makeFinishedAttempt();
    const html = renderToStaticMarkup(
      React.createElement(AttemptResultView, {
        attempt,
        simulationTitle: 'Simulado Algoritmos',
        onBackToSimulations: vi.fn(),
        onViewAnalytics: vi.fn(),
        onRetrySimulation: vi.fn(),
      })
    );

    expect(html).toContain('aria-labelledby="attempt-result-heading"');
    expect(html).toContain('Simulado Algoritmos');
    expect(html).toContain('66.7%');
    expect(html).toContain('2 / 3');
    expect(html).toContain('tabular-clock');
    expect(html).toContain('02:05');
  });

  it('renders question-by-question review exclusively from frozen QuestionSnapshot (Guardrail 4)', () => {
    const attempt = makeFinishedAttempt();
    const html = renderToStaticMarkup(
      React.createElement(AttemptResultView, {
        attempt,
        onBackToSimulations: vi.fn(),
        onViewAnalytics: vi.fn(),
        onRetrySimulation: vi.fn(),
      })
    );

    expect(html).toContain('Qual a complexidade de busca binária?');
    expect(html).toContain('[2] O(log n)');
    expect(html).toContain('Correta');
    expect(html).toContain('Incorreta');
    expect(html).toContain('Não respondida');
    expect(html).toContain('Busca binária divide o espaço de busca pela metade a cada passo.');
    expect(html).toContain('PRAGMA journal_mode = WAL habilita leitura e escrita concorrentes.');
    expect(html).toContain('Pilha (Stack) é Last-In, First-Out.');
  });

  it('handles 0 submitted answers cleanly without NaN or crash', () => {
    const base = makeFinishedAttempt();
    const emptyAttempt: AttemptDto = {
      ...base,
      scorePercentage: 0,
      correctCount: 0,
      totalQuestions: 2,
      snapshots: base.snapshots.slice(0, 2),
      responses: new Map(),
      elapsedSeconds: 0,
    };

    const html = renderToStaticMarkup(
      React.createElement(AttemptResultView, {
        attempt: emptyAttempt,
        onBackToSimulations: vi.fn(),
        onViewAnalytics: vi.fn(),
        onRetrySimulation: vi.fn(),
      })
    );

    expect(html).not.toContain('NaN');
    expect(html).not.toContain('undefined');
    expect(html).toContain('0.0%');
    expect(html).toContain('0 / 2');
    expect(html).toContain('Não respondida');
  });

  it('renders the 3 action buttons: Voltar aos simulados, Ver pontos fracos, and Refazer simulado', () => {
    const attempt = makeFinishedAttempt();
    const html = renderToStaticMarkup(
      React.createElement(AttemptResultView, {
        attempt,
        onBackToSimulations: vi.fn(),
        onViewAnalytics: vi.fn(),
        onRetrySimulation: vi.fn(),
      })
    );

    expect(html).toContain('Voltar aos simulados');
    expect(html).toContain('Ver pontos fracos');
    expect(html).toContain('Refazer simulado');
  });
});
