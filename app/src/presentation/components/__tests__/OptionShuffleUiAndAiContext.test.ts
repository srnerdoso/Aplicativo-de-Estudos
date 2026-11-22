import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  formatOptionDisplayLetter,
  SimulationQuestionOptions,
} from '../SimulationQuestionOptions';
import { QuestionSnapshot } from '../../../domain/question/QuestionSnapshot';
import { AntiSpoilerPolicy } from '../../../domain/ai/AiDomainModels';
import { parseQuestionImportRecord } from '../../../domain/lifecycle/LifecycleDomainModels';
import { createStandaloneOptionOrder, orderOptionsByIds } from '../../../domain/question/OptionShuffler';

describe('Option Shuffling UI, AI Context & Import (Issue #27)', () => {
  it('renders positional letters [1 / A], [2 / B] based on displayed order rather than opt.id', () => {
    expect(formatOptionDisplayLetter(0)).toBe('A');
    expect(formatOptionDisplayLetter(1)).toBe('B');

    const snapshot = QuestionSnapshot.create({
      questionId: 'q-ui-1',
      version: 1,
      questionType: 'single_choice',
      statement: 'Qual vem primeiro?',
      statementFormat: 'PLAIN_TEXT',
      difficulty: 'EASY',
      options: [
        { id: 'A', text: 'Primeiro' },
        { id: 'B', text: 'Segundo' },
      ],
      optionOrder: ['B', 'A'],
      correctOptionId: 'A',
      contentData: {},
      classifications: [],
      capturedAt: new Date().toISOString(),
    });

    const html = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot,
        response: null,
        onSubmitAnswer: () => {},
      })
    );

    const idxSegundo = html.indexOf('Segundo');
    const idxPrimeiro = html.indexOf('Primeiro');
    expect(idxSegundo).toBeGreaterThan(-1);
    expect(idxPrimeiro).toBeGreaterThan(-1);
    expect(idxSegundo).toBeLessThan(idxPrimeiro);
    expect(html).toContain('[1 / A]');
    expect(html).toContain('[2 / B]');
  });

  it('orders standalone practice options deterministically with pinned items preserved', () => {
    const options = [
      { id: 'A', text: 'Alpha' },
      { id: 'B', text: 'Beta' },
      { id: 'C', text: 'Gamma' },
      { id: 'D', text: 'Todas as anteriores', pinned: true },
    ];
    const pinned = new Set(['D']);
    const order1 = createStandaloneOptionOrder(
      options.map((o) => o.id),
      pinned,
      'standalone-session-1'
    );
    const ordered = orderOptionsByIds(options, order1);
    expect(ordered[3].id).toBe('D');
    expect(ordered.map((o) => o.id)).toEqual(order1);
  });

  it('AntiSpoilerPolicy.buildSafePromptContext includes displayedOptions with positional labels and hides explanation when active', () => {
    const safeCtx = AntiSpoilerPolicy.buildSafePromptContext({
      hasActiveAttempt: true,
      activeAttemptQuestionIds: ['q-ai-1'],
      requestedQuestionId: 'q-ai-1',
      statement: 'Qual a regra?',
      officialAnswerExplanation: 'Gabarito secreto: alternativa A',
      displayedOptions: [
        { label: 'A', text: 'Texto exibido primeiro' },
        { label: 'B', text: 'Texto exibido segundo' },
      ],
    });

    expect(safeCtx.spoilerProtectionActive).toBe(true);
    expect(safeCtx.includedExplanation).toBeNull();
    expect(safeCtx.promptStatement).toContain('A) Texto exibido primeiro');
    expect(safeCtx.promptStatement).toContain('B) Texto exibido segundo');
    expect(safeCtx.promptStatement).not.toContain('Gabarito secreto');
  });

  it('parseQuestionImportRecord preserves pinned options and shuffleLocked flag', () => {
    const parsed = parseQuestionImportRecord({
      statement: 'Questão importada',
      kind: 'single_choice',
      difficulty: 'medium',
      shuffleLocked: true,
      correctOptionId: 'A',
      options: [
        { id: 'A', text: 'Op 1' },
        { id: 'B', text: 'Nenhuma das anteriores', pinned: true },
      ],
    });

    expect(parsed.shuffleLocked).toBe(true);
    expect(parsed.options?.[1].pinned).toBe(true);
    expect(parsed.options?.[0].pinned).toBeUndefined();
  });
});
