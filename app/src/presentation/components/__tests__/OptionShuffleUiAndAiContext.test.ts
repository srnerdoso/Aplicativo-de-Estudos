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
  it('renders clean positional letters [A], [B] without numeric prefix based on displayed order rather than opt.id', () => {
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
    expect(html).toContain('[A]');
    expect(html).toContain('[B]');
    expect(html).not.toContain('[1 / A]');
    expect(html).not.toContain('[2 / B]');
  });

  it('renders clean labels without numeric prefix for multiple_choice and true_false (Issue #39)', () => {
    const mcSnapshot = QuestionSnapshot.create({
      questionId: 'q-ui-mc',
      version: 1,
      questionType: 'multiple_choice',
      statement: 'Escolha várias',
      statementFormat: 'PLAIN_TEXT',
      difficulty: 'MEDIUM',
      options: [
        { id: 'opt-1', text: 'Primeira' },
        { id: 'opt-2', text: 'Segunda' },
        { id: 'opt-3', text: 'Terceira' },
      ],
      optionOrder: ['opt-1', 'opt-2', 'opt-3'],
      correctOptionIds: ['opt-1'],
      contentData: {},
      classifications: [],
      capturedAt: new Date().toISOString(),
    });

    const mcHtml = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot: mcSnapshot,
        response: null,
        onSubmitAnswer: () => {},
      })
    );

    expect(mcHtml).toContain('[A]');
    expect(mcHtml).toContain('[B]');
    expect(mcHtml).toContain('[C]');
    expect(mcHtml).not.toContain('[1 / A]');
    expect(mcHtml).not.toContain('[2 / B]');
    expect(mcHtml).not.toContain('[3 / C]');

    const tfSnapshot = QuestionSnapshot.create({
      questionId: 'q-ui-tf',
      version: 1,
      questionType: 'true_false',
      statement: 'Afirmativa verdadeira?',
      statementFormat: 'PLAIN_TEXT',
      difficulty: 'EASY',
      options: [],
      correctBoolean: true,
      contentData: {},
      classifications: [],
      capturedAt: new Date().toISOString(),
    });

    const tfHtml = renderToStaticMarkup(
      React.createElement(SimulationQuestionOptions, {
        snapshot: tfSnapshot,
        response: null,
        onSubmitAnswer: () => {},
      })
    );

    expect(tfHtml).toContain('Certo (Verdadeiro)');
    expect(tfHtml).toContain('Errado (Falso)');
    expect(tfHtml).not.toContain('[1 / A]');
    expect(tfHtml).not.toContain('[2 / B]');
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
