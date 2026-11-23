import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DisciplineDto } from '../../../application/knowledge/KnowledgeApplicationService';
import { QuestionDto } from '../../../application/question/QuestionApplicationService';
import {
  DisciplineContextPopover,
  KnowledgeQuestionsPanel,
  LONG_PRESS_DELAY_MS,
  UNASSIGNED_DISCIPLINE_FILTER,
  createLongPressController,
  disciplinePopoverReducer,
  shouldClosePopoverOnKeyDown,
  shouldClosePopoverOnOutsideTarget,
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
    statementFormat: 'MARKDOWN',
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

  it('does NOT render a permanently visible Excluir button next to disciplines', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        ...baseCallbacks,
        onRenameDiscipline: vi.fn(async () => {}),
        onDeleteDiscipline: vi.fn(async () => {}),
      }),
    );

    expect(html).not.toContain('Excluir disciplina Direito Constitucional');
    expect(html).not.toContain('Excluir disciplina Matemática Financeira');
  });

  it('opens popover via right-click (contextmenu) and transitions through rename and delete confirmation states', () => {
    // 1. Open via context menu
    const opened = disciplinePopoverReducer(null, {
      type: 'OPEN_MENU',
      disciplineId: 'disc-dir',
      disciplineName: 'Direito Constitucional',
    });
    expect(opened).toEqual({
      disciplineId: 'disc-dir',
      mode: 'menu',
      renameValue: 'Direito Constitucional',
      error: null,
      isSubmitting: false,
    });

    // 2. Enter rename mode
    const renaming = disciplinePopoverReducer(opened, {
      type: 'START_RENAME',
      currentName: 'Direito Constitucional',
    });
    expect(renaming?.mode).toBe('rename');
    expect(renaming?.renameValue).toBe('Direito Constitucional');

    // 3. Edit rename input
    const edited = disciplinePopoverReducer(renaming, {
      type: 'SET_RENAME_VALUE',
      value: 'Direito Constitucional II',
    });
    expect(edited?.renameValue).toBe('Direito Constitucional II');

    // 4. Enter delete confirmation mode
    const confirming = disciplinePopoverReducer(opened, {
      type: 'START_DELETE_CONFIRM',
    });
    expect(confirming?.mode).toBe('confirm_delete');

    // 5. Close popover
    const closed = disciplinePopoverReducer(confirming, { type: 'CLOSE' });
    expect(closed).toBeNull();
  });

  it('opens popover via long press after delay and cancels if released early', () => {
    vi.useFakeTimers();
    try {
      const onLongPress = vi.fn();
      const controller = createLongPressController(onLongPress, LONG_PRESS_DELAY_MS);

      // Early release cancels long press
      controller.start('disc-dir');
      vi.advanceTimersByTime(LONG_PRESS_DELAY_MS - 100);
      controller.cancel();
      vi.advanceTimersByTime(200);
      expect(onLongPress).not.toHaveBeenCalled();
      expect(controller.consumeLongPressTriggered()).toBe(false);

      // Full hold triggers long press and flags click suppression
      controller.start('disc-dir');
      vi.advanceTimersByTime(LONG_PRESS_DELAY_MS);
      expect(onLongPress).toHaveBeenCalledTimes(1);
      expect(onLongPress).toHaveBeenCalledWith('disc-dir');
      expect(controller.consumeLongPressTriggered()).toBe(true);
      expect(controller.consumeLongPressTriggered()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes popover on Escape key and on outside click, but not on inside click or other keys', () => {
    expect(shouldClosePopoverOnKeyDown('Escape')).toBe(true);
    expect(shouldClosePopoverOnKeyDown('Enter')).toBe(false);
    expect(shouldClosePopoverOnKeyDown('a')).toBe(false);

    const insideNode = {} as Node;
    const outsideNode = {} as Node;
    const container = {
      contains: (node: Node | null) => node === insideNode,
    };

    expect(shouldClosePopoverOnOutsideTarget(container, insideNode)).toBe(false);
    expect(shouldClosePopoverOnOutsideTarget(container, outsideNode)).toBe(true);
    expect(shouldClosePopoverOnOutsideTarget(null, outsideNode)).toBe(false);
  });

  it('renders DisciplineContextPopover in menu, rename, and confirm_delete modes with theme tokens', () => {
    const basePopoverProps = {
      discipline: disciplines[0],
      onStartRename: vi.fn(),
      onStartDeleteConfirm: vi.fn(),
      onRenameValueChange: vi.fn(),
      onSubmitRename: vi.fn(),
      onConfirmDelete: vi.fn(),
      onCancel: vi.fn(),
      canRename: true,
      canDelete: true,
    };

    const menuHtml = renderToStaticMarkup(
      React.createElement(DisciplineContextPopover, {
        ...basePopoverProps,
        state: {
          disciplineId: 'disc-dir',
          mode: 'menu',
          renameValue: 'Direito Constitucional',
          error: null,
          isSubmitting: false,
        },
      }),
    );
    expect(menuHtml).toContain('role="menu"');
    expect(menuHtml).toContain('Renomear');
    expect(menuHtml).toContain('Excluir');
    expect(menuHtml).toContain('background-color:var(--bg-surface)');
    expect(menuHtml).toContain('color:var(--text-primary)');

    const renameHtml = renderToStaticMarkup(
      React.createElement(DisciplineContextPopover, {
        ...basePopoverProps,
        state: {
          disciplineId: 'disc-dir',
          mode: 'rename',
          renameValue: 'Direito Novo',
          error: null,
          isSubmitting: false,
        },
      }),
    );
    expect(renameHtml).toContain('Novo nome da disciplina');
    expect(renameHtml).toContain('value="Direito Novo"');
    expect(renameHtml).toContain('Salvar');
    expect(renameHtml).toContain('Cancelar');

    const confirmHtml = renderToStaticMarkup(
      React.createElement(DisciplineContextPopover, {
        ...basePopoverProps,
        state: {
          disciplineId: 'disc-dir',
          mode: 'confirm_delete',
          renameValue: 'Direito Constitucional',
          error: null,
          isSubmitting: false,
        },
      }),
    );
    expect(confirmHtml).toContain('Confirmar exclusão');
    expect(confirmHtml).toContain('Cancelar');
    expect(confirmHtml).toContain('lixeira');
  });
});
