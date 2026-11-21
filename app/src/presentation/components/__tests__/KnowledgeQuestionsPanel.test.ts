import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DisciplineDto } from '../../../application/knowledge/KnowledgeApplicationService';
import { QuestionDto } from '../../../application/question/QuestionApplicationService';
import {
  KnowledgeQuestionsPanel,
  UNASSIGNED_DISCIPLINE_FILTER,
} from '../KnowledgeQuestionsPanel';

function makeDiscipline(id: string, name: string): DisciplineDto {
  return {
    id,
    name,
    code: id.toUpperCase(),
    orderIndex: 0,
    description: '',
    prerequisiteIds: [],
    lifecycleStatus: 'ACTIVE',
    createdAt: '2026-11-21T12:00:00.000Z',
    updatedAt: '2026-11-21T12:00:00.000Z',
  };
}

function makeQuestion(overrides: Partial<QuestionDto> & { id: string; statement: string }): QuestionDto {
  return {
    id: overrides.id,
    version: 1,
    kind: overrides.kind ?? 'single_choice',
    statement: overrides.statement,
    statementFormat: 'markdown',
    difficulty: overrides.difficulty ?? 'MEDIUM',
    status: overrides.status ?? 'ACTIVE',
    publicationStatus: overrides.publicationStatus ?? 'published',
    isDraft: overrides.isDraft ?? false,
    originKind: overrides.originKind ?? 'manual',
    explanation: overrides.explanation ?? '',
    options: overrides.options,
    correctOptionId: overrides.correctOptionId,
    correctOptionIds: overrides.correctOptionIds,
    trueFalseValue: overrides.trueFalseValue,
    expectedKeywords: overrides.expectedKeywords,
    classifications: overrides.classifications ?? [],
    lifecycleStatus: 'ACTIVE',
    toSnapshot: (() => ({})) as unknown as QuestionDto['toSnapshot'],
    createdAt: '2026-11-21T12:00:00.000Z',
    updatedAt: '2026-11-21T12:00:00.000Z',
  };
}

describe('KnowledgeQuestionsPanel component', () => {
  const disciplines: DisciplineDto[] = [
    makeDiscipline('disc-dir', 'Direito Constitucional'),
    makeDiscipline('disc-mat', 'Matemática Financeira'),
  ];

  const questions: QuestionDto[] = [
    makeQuestion({
      id: 'q-1',
      statement: 'Qual o fundamento da República Federativa do Brasil?',
      kind: 'single_choice',
      difficulty: 'HARD',
      originKind: 'manual',
      explanation: 'Art. 1º da CF/88 enumera a soberania e a cidadania.',
      options: [
        { id: 'A', text: 'Soberania' },
        { id: 'B', text: 'Intervenção militar' },
      ],
      correctOptionId: 'A',
      classifications: [
        { disciplineId: 'disc-dir', subjectId: null, subtopicId: null, isPrimary: true },
      ],
    }),
    makeQuestion({
      id: 'q-2',
      statement: 'Juros compostos incidem sobre o montante acumulado.',
      kind: 'true_false',
      difficulty: 'EASY',
      originKind: 'ai_staged',
      trueFalseValue: true,
      classifications: [
        { disciplineId: 'disc-mat', subjectId: null, subtopicId: null, isPrimary: true },
      ],
    }),
    makeQuestion({
      id: 'q-3',
      statement: 'Rascunho de questão sem disciplina atribuída.',
      kind: 'open_ended',
      difficulty: 'MEDIUM',
      status: 'DRAFT',
      publicationStatus: 'draft',
      isDraft: true,
      originKind: 'imported',
      classifications: [],
    }),
  ];

  const baseCallbacks = {
    onSelectDiscipline: vi.fn(),
    onCreateDiscipline: vi.fn(async () => {}),
    onCreateQuestion: vi.fn(async () => questions[0]),
    onMoveQuestionToDiscipline: vi.fn(async () => questions[0]),
  };

  it('renders discipline filters with question counts including Todas and Sem disciplina', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        ...baseCallbacks,
      }),
    );

    expect(html).toContain('Adicionar Disciplina');
    expect(html).toContain('Todas as disciplinas (3)');
    expect(html).toContain('Direito Constitucional (1)');
    expect(html).toContain('Matemática Financeira (1)');
    expect(html).toContain('Sem disciplina (1)');
  });

  it('renders accessible question creation form with dark-mode select styling', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        ...baseCallbacks,
      }),
    );

    expect(html).toContain('Cadastrar Nova Questão');
    expect(html).toContain('for="kq-question-discipline"');
    expect(html).toContain('for="kq-question-kind"');
    expect(html).toContain('for="kq-question-difficulty"');
    expect(html).toContain('for="kq-question-statement"');
    expect(html).toContain('Alternativa A');
    expect(html).toContain('Alternativa D');
    expect(html).toContain('Alternativa correta');
    expect(html).toContain('background-color:var(--bg-surface)');
    expect(html).toContain('Cadastrar Questão');
  });

  it('renders existing questions with statement, badges, options, answer key, explanation, and move control', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        ...baseCallbacks,
      }),
    );

    // Question 1 (single_choice)
    expect(html).toContain('Qual o fundamento da República Federativa do Brasil?');
    expect(html).toContain('Escolha única');
    expect(html).toContain('Difícil');
    expect(html).toContain('Ativa');
    expect(html).toContain('Manual');
    expect(html).toContain('Soberania');
    expect(html).toContain('Gabarito');
    expect(html).toContain('Art. 1º da CF/88 enumera a soberania e a cidadania.');

    // Question 2 (true_false)
    expect(html).toContain('Juros compostos incidem sobre o montante acumulado.');
    expect(html).toContain('Certo/Errado');
    expect(html).toContain('Fácil');
    expect(html).toContain('Certo (Verdadeiro)');

    // Question 3 (draft open_ended)
    expect(html).toContain('Rascunho de questão sem disciplina atribuída.');
    expect(html).toContain('Discursiva');
    expect(html).toContain('Média');
    expect(html).toContain('Rascunho');
    expect(html).toContain('Importada');

    // Move controls (UC-09)
    expect(html).toContain('Mover para disciplina');
    expect(html).toContain('id="kq-move-select-q-1"');
    expect(html).toContain('>Mover</button>');
  });

  it('filters rendered questions by selectedDisciplineId without mutating the input list', () => {
    const htmlByDisc = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: 'disc-dir',
        ...baseCallbacks,
      }),
    );

    expect(htmlByDisc).toContain('Qual o fundamento da República Federativa do Brasil?');
    expect(htmlByDisc).not.toContain('Juros compostos incidem sobre o montante acumulado.');
    expect(htmlByDisc).not.toContain('Rascunho de questão sem disciplina atribuída.');

    const htmlUnassigned = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: UNASSIGNED_DISCIPLINE_FILTER,
        ...baseCallbacks,
      }),
    );

    expect(htmlUnassigned).toContain('Rascunho de questão sem disciplina atribuída.');
    expect(htmlUnassigned).not.toContain('Qual o fundamento da República Federativa do Brasil?');
  });
});
