import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DisciplineDto } from '../../../application/knowledge/KnowledgeApplicationService';
import { QuestionDto } from '../../../application/question/QuestionApplicationService';
import {
  DEFAULT_DISCIPLINES_PAGE_SIZE,
  DEFAULT_QUESTIONS_PAGE_SIZE,
  DisciplineContextPopover,
  KnowledgeQuestionsPanel,
  LONG_PRESS_DELAY_MS,
  UNASSIGNED_DISCIPLINE_FILTER,
  createLongPressController,
  disciplineExpansionReducer,
  disciplinePopoverReducer,
  paginateItems,
  paginationReducer,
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

  // Issue #49 — On-demand discipline expansion & pagination
  it('starts all disciplines collapsed by default with accessible Expandir buttons (aria-expanded="false")', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        ...baseCallbacks,
      }),
    );

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Expandir detalhes de Direito Constitucional');
    expect(html).toContain('Expandir detalhes de Matemática Financeira');
    // Details panel should NOT be mounted when collapsed
    expect(html).not.toContain('id="kq-discipline-details-disc-dir"');
    expect(html).not.toContain('id="kq-discipline-details-disc-mat"');
  });

  it('mounts discipline details and associated questions on demand when expanded', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines,
        questions,
        selectedDisciplineId: null,
        initialExpandedDisciplineIds: ['disc-dir'],
        ...baseCallbacks,
      }),
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('Recolher detalhes de Direito Constitucional');
    expect(html).toContain('id="kq-discipline-details-disc-dir"');
    expect(html).toContain('Filtrar no banco');
    // Second discipline remains collapsed
    expect(html).not.toContain('id="kq-discipline-details-disc-mat"');
  });

  it('toggles, expands, collapses, and collapses all disciplines via disciplineExpansionReducer', () => {
    const initial: string[] = [];
    const expanded1 = disciplineExpansionReducer(initial, {
      type: 'TOGGLE',
      disciplineId: 'disc-dir',
    });
    expect(expanded1).toEqual(['disc-dir']);

    const expanded2 = disciplineExpansionReducer(expanded1, {
      type: 'EXPAND',
      disciplineId: 'disc-mat',
    });
    expect(expanded2).toEqual(['disc-dir', 'disc-mat']);

    // Idempotent EXPAND
    expect(
      disciplineExpansionReducer(expanded2, { type: 'EXPAND', disciplineId: 'disc-mat' }),
    ).toEqual(['disc-dir', 'disc-mat']);

    const collapsed1 = disciplineExpansionReducer(expanded2, {
      type: 'TOGGLE',
      disciplineId: 'disc-dir',
    });
    expect(collapsed1).toEqual(['disc-mat']);

    const collapsedAll = disciplineExpansionReducer(collapsed1, { type: 'COLLAPSE_ALL' });
    expect(collapsedAll).toEqual([]);
  });

  it('paginates items accurately, clamping page bounds and computing display ranges', () => {
    const items = Array.from({ length: 23 }, (_, i) => `item-${i + 1}`);

    const page1 = paginateItems(items, 1, 10);
    expect(page1.currentPage).toBe(1);
    expect(page1.totalPages).toBe(3);
    expect(page1.totalItems).toBe(23);
    expect(page1.startItem).toBe(1);
    expect(page1.endItem).toBe(10);
    expect(page1.hasPrevious).toBe(false);
    expect(page1.hasNext).toBe(true);
    expect(page1.items).toHaveLength(10);
    expect(page1.items[0]).toBe('item-1');
    expect(page1.items[9]).toBe('item-10');

    const page3 = paginateItems(items, 3, 10);
    expect(page3.currentPage).toBe(3);
    expect(page3.startItem).toBe(21);
    expect(page3.endItem).toBe(23);
    expect(page3.hasPrevious).toBe(true);
    expect(page3.hasNext).toBe(false);
    expect(page3.items).toHaveLength(3);

    // Out-of-bounds page clamps to last page
    const clamped = paginateItems(items, 99, 10);
    expect(clamped.currentPage).toBe(3);

    // Empty list returns safe defaults
    const empty = paginateItems([], 1, 10);
    expect(empty.currentPage).toBe(1);
    expect(empty.totalPages).toBe(1);
    expect(empty.startItem).toBe(0);
    expect(empty.endItem).toBe(0);
    expect(empty.items).toEqual([]);
  });

  it('navigates pages and resets to page 1 on filter/search change or page size change via paginationReducer', () => {
    let state = { page: 1, pageSize: DEFAULT_QUESTIONS_PAGE_SIZE };

    state = paginationReducer(state, { type: 'NEXT_PAGE', totalPages: 3 });
    expect(state.page).toBe(2);

    state = paginationReducer(state, { type: 'NEXT_PAGE', totalPages: 3 });
    expect(state.page).toBe(3);

    // Cannot exceed totalPages
    state = paginationReducer(state, { type: 'NEXT_PAGE', totalPages: 3 });
    expect(state.page).toBe(3);

    state = paginationReducer(state, { type: 'PREV_PAGE' });
    expect(state.page).toBe(2);

    // Reset on search/filter change
    state = paginationReducer(state, { type: 'RESET' });
    expect(state.page).toBe(1);

    // Changing pageSize also resets to page 1
    state = paginationReducer({ page: 3, pageSize: 10 }, { type: 'SET_PAGE_SIZE', pageSize: 20 });
    expect(state).toEqual({ page: 1, pageSize: 20 });
  });

  it('renders only the current page of questions and disciplines with pagination controls', () => {
    const manyDisciplines = Array.from({ length: 8 }, (_, i) =>
      makeDiscipline(`disc-${i + 1}`, `Disciplina ${i + 1}`),
    );
    const manyQuestions = Array.from({ length: 12 }, (_, i) =>
      makeQuestion({
        id: `q-pag-${i + 1}`,
        statement: `Enunciado paginado número ${i + 1}`,
        classifications: [
          { disciplineId: 'disc-1', subjectId: null, subtopicId: null, isPrimary: true },
        ],
      }),
    );

    const htmlPage1 = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines: manyDisciplines,
        questions: manyQuestions,
        selectedDisciplineId: null,
        questionsPageSize: 5,
        initialQuestionsPage: 1,
        disciplinesPageSize: DEFAULT_DISCIPLINES_PAGE_SIZE,
        initialDisciplinesPage: 1,
        ...baseCallbacks,
      }),
    );

    // Questions page 1: 1..5 mounted, 6..12 NOT mounted
    expect(htmlPage1).toContain('Enunciado paginado número 1');
    expect(htmlPage1).toContain('Enunciado paginado número 5');
    expect(htmlPage1).not.toContain('Enunciado paginado número 6');
    expect(htmlPage1).toContain('Página 1 de 3');
    expect(htmlPage1).toContain('Exibindo 1–5 de 12');

    // Disciplines page 1: 1..6 mounted in accordion, 7..8 NOT mounted
    expect(htmlPage1).toContain('Expandir detalhes de Disciplina 1');
    expect(htmlPage1).toContain('Expandir detalhes de Disciplina 6');
    expect(htmlPage1).not.toContain('Expandir detalhes de Disciplina 7');

    // Questions page 2: 6..10 mounted, 1..5 NOT mounted
    const htmlPage2 = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines: manyDisciplines,
        questions: manyQuestions,
        selectedDisciplineId: null,
        questionsPageSize: 5,
        initialQuestionsPage: 2,
        ...baseCallbacks,
      }),
    );

    expect(htmlPage2).toContain('Enunciado paginado número 6');
    expect(htmlPage2).toContain('Enunciado paginado número 10');
    expect(htmlPage2).not.toContain('Enunciado paginado número 1<');
    expect(htmlPage2).not.toContain('aria-label="Questão q-pag-1"');
    expect(htmlPage2).toContain('Página 2 de 3');
    expect(htmlPage2).toContain('Exibindo 6–10 de 12');
  });
});
