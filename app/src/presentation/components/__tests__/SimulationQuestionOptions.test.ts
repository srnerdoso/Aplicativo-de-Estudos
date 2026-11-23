import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { SimulationQuestionOptions } from '../SimulationQuestionOptions';
import { QuestionSnapshot } from '../../../domain/question/QuestionSnapshot';
import { QuestionResponseDto } from '../../../application/simulation/AttemptApplicationService';

function makeSingleChoiceSnapshot(): QuestionSnapshot {
  return QuestionSnapshot.create({
    questionId: 'q-sc-1',
    version: 1,
    questionType: 'single_choice',
    statement: 'Qual é a capital do Brasil?',
    statementFormat: 'PLAIN_TEXT',
    options: [
      { id: 'opt-1', text: 'Rio de Janeiro' },
      { id: 'opt-2', text: 'Brasília' },
      { id: 'opt-3', text: 'Salvador' },
    ],
    correctOptionId: 'opt-2',
    explanation: 'Brasília foi inaugurada em 1960.',
    difficulty: 'EASY',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });
}

function makeTrueFalseSnapshot(): QuestionSnapshot {
  return QuestionSnapshot.create({
    questionId: 'q-tf-1',
    version: 1,
    questionType: 'true_false',
    statement: 'A água ferve a 100°C ao nível do mar.',
    statementFormat: 'PLAIN_TEXT',
    trueFalseValue: true,
    explanation: 'Ao nível do mar (1 atm), o ponto de ebulição da água é 100°C.',
    difficulty: 'EASY',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });
}

function makeMultipleChoiceSnapshot(): QuestionSnapshot {
  return QuestionSnapshot.create({
    questionId: 'q-mc-1',
    version: 1,
    questionType: 'multiple_choice',
    statement: 'Quais são números primos?',
    statementFormat: 'PLAIN_TEXT',
    options: [
      { id: 'opt-1', text: '2' },
      { id: 'opt-2', text: '4' },
      { id: 'opt-3', text: '5' },
    ],
    correctOptionIds: ['opt-1', 'opt-3'],
    explanation: '2 e 5 são primos.',
    difficulty: 'MEDIUM',
    contentData: {},
    classifications: [],
    capturedAt: '2026-11-22T10:00:00.000Z',
  });
}

function makeResponse(
  snapshot: QuestionSnapshot,
  overrides: Partial<QuestionResponseDto> = {}
): QuestionResponseDto {
  return {
    questionId: snapshot.questionId,
    positionIndex: 0,
    snapshot,
    submittedAnswer: null,
    isCorrect: null,
    scoreAwarded: 0,
    elapsedSeconds: 10,
    timeSpentSeconds: 10,
    flaggedForReview: false,
    answeredAt: null,
    ...overrides,
  };
}

describe('SimulationQuestionOptions (#28)', () => {
  it('renders single_choice with role="radiogroup", role="radio", aria-checked, Selecionada badge, and --accent-primary', () => {
    const snapshot = makeSingleChoiceSnapshot();
    const response = makeResponse(snapshot, {
      submittedAnswer: { kind: 'single_choice', selectedOptionId: 'opt-2' },
      isCorrect: true,
    });

    const html = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot,
        response,
        correctionTiming: 'on_finish',
        onSubmitAnswer: vi.fn(),
      })
    );

    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('role="radio"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('Selecionada');
    expect(html).toContain('--accent-primary');

    // Only opt-2 should have aria-checked="true"
    const checkedMatches = html.match(/aria-checked="true"/g) ?? [];
    const uncheckedMatches = html.match(/aria-checked="false"/g) ?? [];
    expect(checkedMatches.length).toBe(1);
    expect(uncheckedMatches.length).toBe(2);
  });

  it('renders true_false with Errado (Falso) checked when value is false', () => {
    const snapshot = makeTrueFalseSnapshot();
    const response = makeResponse(snapshot, {
      submittedAnswer: { kind: 'true_false', value: false },
      isCorrect: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot,
        response,
        correctionTiming: 'on_finish',
        onSubmitAnswer: vi.fn(),
      })
    );

    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Certo (Verdadeiro)');
    expect(html).toContain('Errado (Falso)');
    expect(html).toContain('Selecionada');

    // Verify Errado (Falso) button has aria-checked="true" and Certo has aria-checked="false"
    const certoIdx = html.indexOf('Certo (Verdadeiro)');
    const erradoIdx = html.indexOf('Errado (Falso)');
    const beforeCerto = html.slice(0, certoIdx);
    const betweenCertoAndErrado = html.slice(certoIdx, erradoIdx);
    expect(beforeCerto).toContain('aria-checked="false"');
    expect(betweenCertoAndErrado).toContain('aria-checked="true"');
  });

  it('renders multiple_choice with aria-pressed="true" for selected options and aria-pressed="false" for unselected', () => {
    const snapshot = makeMultipleChoiceSnapshot();
    const response = makeResponse(snapshot, {
      submittedAnswer: { kind: 'multiple_choice', selectedOptionIds: ['opt-1', 'opt-3'] },
      isCorrect: true,
    });

    const html = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot,
        response,
        correctionTiming: 'on_finish',
        onSubmitAnswer: vi.fn(),
      })
    );

    const pressedTrue = html.match(/aria-pressed="true"/g) ?? [];
    const pressedFalse = html.match(/aria-pressed="false"/g) ?? [];
    expect(pressedTrue.length).toBe(2);
    expect(pressedFalse.length).toBe(1);
    expect(html).toContain('Selecionada');
  });

  it('enforces anti-spoiler (AI-03 / DS-04) when correctionTiming is on_finish or undefined', () => {
    const snapshot = makeSingleChoiceSnapshot();
    const response = makeResponse(snapshot, {
      submittedAnswer: { kind: 'single_choice', selectedOptionId: 'opt-1' },
      isCorrect: false,
    });

    for (const timing of ['on_finish', undefined] as const) {
      const html = renderToStaticMarkup(
        React.createElement(SimulationQuestionOptions, {
          snapshot,
          response,
          correctionTiming: timing,
          onSubmitAnswer: vi.fn(),
        })
      );

      expect(html).not.toContain('Correta');
      expect(html).not.toContain('Incorreta');
      expect(html).not.toContain(snapshot.explanation!);
      expect(html).not.toContain('opt-2');
    }
  });

  it('renders immediate feedback badge and explanation when correctionTiming is after_each_question', () => {
    const snapshot = makeSingleChoiceSnapshot();
    const response = makeResponse(snapshot, {
      submittedAnswer: { kind: 'single_choice', selectedOptionId: 'opt-1' },
      isCorrect: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot,
        response,
        correctionTiming: 'after_each_question',
        onSubmitAnswer: vi.fn(),
      })
    );

    expect(html).toContain('Incorreta');
    expect(html).toContain(snapshot.explanation!);
  });
});
