import { FormEvent, MouseEvent, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  DisciplineDto,
  SubjectDto,
  SubtopicDto,
} from '../../application/knowledge/KnowledgeApplicationService';
import {
  QuestionCreationInput,
  QuestionDto,
} from '../../application/question/QuestionApplicationService';
import { QuestionOriginKind } from '../../domain/question/Question';
import { QuestionType } from '../../domain/question/QuestionSnapshot';

export const UNASSIGNED_DISCIPLINE_FILTER = '__unassigned__';
export const LONG_PRESS_DELAY_MS = 500;
export const DEFAULT_QUESTIONS_PAGE_SIZE = 10;
export const DEFAULT_DISCIPLINES_PAGE_SIZE = 6;
export const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const;

export interface PaginationResult<T> {
  items: ReadonlyArray<T>;
  currentPage: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startItem: number;
  endItem: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

export function paginateItems<T>(
  items: ReadonlyArray<T>,
  page: number,
  pageSize: number
): PaginationResult<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize) || 1);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const startIndex = (currentPage - 1) * safePageSize;
  const sliced = items.slice(startIndex, startIndex + safePageSize);

  return {
    items: sliced,
    currentPage,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startItem: totalItems === 0 ? 0 : startIndex + 1,
    endItem: totalItems === 0 ? 0 : startIndex + sliced.length,
    hasPrevious: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}

export interface PaginationState {
  page: number;
  pageSize: number;
}

export type PaginationAction =
  | { type: 'NEXT_PAGE'; totalPages: number }
  | { type: 'PREV_PAGE' }
  | { type: 'SET_PAGE'; page: number; totalPages: number }
  | { type: 'SET_PAGE_SIZE'; pageSize: number }
  | { type: 'RESET' };

export function paginationReducer(
  state: PaginationState,
  action: PaginationAction
): PaginationState {
  switch (action.type) {
    case 'NEXT_PAGE':
      return {
        ...state,
        page: Math.min(state.page + 1, Math.max(1, action.totalPages)),
      };
    case 'PREV_PAGE':
      return {
        ...state,
        page: Math.max(1, state.page - 1),
      };
    case 'SET_PAGE':
      return {
        ...state,
        page: Math.min(Math.max(1, action.page), Math.max(1, action.totalPages)),
      };
    case 'SET_PAGE_SIZE':
      return {
        page: 1,
        pageSize: Math.max(1, action.pageSize),
      };
    case 'RESET':
      return {
        ...state,
        page: 1,
      };
    default:
      return state;
  }
}

export type DisciplineExpansionAction =
  | { type: 'TOGGLE'; disciplineId: string }
  | { type: 'EXPAND'; disciplineId: string }
  | { type: 'COLLAPSE'; disciplineId: string }
  | { type: 'COLLAPSE_ALL' };

export function disciplineExpansionReducer(
  expandedIds: ReadonlyArray<string>,
  action: DisciplineExpansionAction
): string[] {
  switch (action.type) {
    case 'TOGGLE':
      return expandedIds.includes(action.disciplineId)
        ? expandedIds.filter((id) => id !== action.disciplineId)
        : [...expandedIds, action.disciplineId];
    case 'EXPAND':
      return expandedIds.includes(action.disciplineId)
        ? [...expandedIds]
        : [...expandedIds, action.disciplineId];
    case 'COLLAPSE':
      return expandedIds.filter((id) => id !== action.disciplineId);
    case 'COLLAPSE_ALL':
      return [];
    default:
      return [...expandedIds];
  }
}

export type DisciplinePopoverMode = 'menu' | 'rename' | 'confirm_delete';

export interface DisciplinePopoverState {
  disciplineId: string;
  mode: DisciplinePopoverMode;
  renameValue: string;
  error: string | null;
  isSubmitting: boolean;
}

export type DisciplinePopoverAction =
  | { type: 'OPEN_MENU'; disciplineId: string; disciplineName: string }
  | { type: 'START_RENAME'; currentName: string }
  | { type: 'SET_RENAME_VALUE'; value: string }
  | { type: 'START_DELETE_CONFIRM' }
  | { type: 'SET_SUBMITTING'; isSubmitting: boolean }
  | { type: 'SET_ERROR'; error: string | null }
  | { type: 'CLOSE' };

export function disciplinePopoverReducer(
  state: DisciplinePopoverState | null,
  action: DisciplinePopoverAction
): DisciplinePopoverState | null {
  switch (action.type) {
    case 'OPEN_MENU':
      return {
        disciplineId: action.disciplineId,
        mode: 'menu',
        renameValue: action.disciplineName,
        error: null,
        isSubmitting: false,
      };
    case 'START_RENAME':
      if (!state) return null;
      return {
        ...state,
        mode: 'rename',
        renameValue: action.currentName,
        error: null,
        isSubmitting: false,
      };
    case 'SET_RENAME_VALUE':
      if (!state) return null;
      return {
        ...state,
        renameValue: action.value,
        error: null,
      };
    case 'START_DELETE_CONFIRM':
      if (!state) return null;
      return {
        ...state,
        mode: 'confirm_delete',
        error: null,
        isSubmitting: false,
      };
    case 'SET_SUBMITTING':
      if (!state) return null;
      return {
        ...state,
        isSubmitting: action.isSubmitting,
      };
    case 'SET_ERROR':
      if (!state) return null;
      return {
        ...state,
        error: action.error,
        isSubmitting: false,
      };
    case 'CLOSE':
      return null;
    default:
      return state;
  }
}

export function shouldClosePopoverOnKeyDown(key: string): boolean {
  return key === 'Escape';
}

export function shouldClosePopoverOnOutsideTarget(
  container: { contains: (node: Node | null) => boolean } | null,
  target: Node | null
): boolean {
  if (!container) return false;
  return !container.contains(target);
}

export function createLongPressController(
  onLongPress: (disciplineId: string) => void,
  delayMs = LONG_PRESS_DELAY_MS
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let triggered = false;

  return {
    start(disciplineId: string) {
      if (timer !== null) {
        clearTimeout(timer);
      }
      triggered = false;
      timer = setTimeout(() => {
        timer = null;
        triggered = true;
        onLongPress(disciplineId);
      }, delayMs);
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
    consumeLongPressTriggered(): boolean {
      if (triggered) {
        triggered = false;
        return true;
      }
      return false;
    },
  };
}

export interface DisciplineContextPopoverProps {
  discipline: DisciplineDto;
  state: DisciplinePopoverState;
  canRename: boolean;
  canDelete: boolean;
  onStartRename: () => void;
  onStartDeleteConfirm: () => void;
  onRenameValueChange: (value: string) => void;
  onSubmitRename: (e: FormEvent) => void;
  onConfirmDelete: () => void;
  onCancel: () => void;
}

export function DisciplineContextPopover({
  discipline,
  state,
  canRename,
  canDelete,
  onStartRename,
  onStartDeleteConfirm,
  onRenameValueChange,
  onSubmitRename,
  onConfirmDelete,
  onCancel,
}: DisciplineContextPopoverProps) {
  return (
    <div
      role={state.mode === 'menu' ? 'menu' : 'dialog'}
      aria-label={`Ações para disciplina ${discipline.name}`}
      className="absolute left-0 top-full mt-1.5 z-30 min-w-[240px] max-w-[300px] rounded-lg border p-3 shadow-lg space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-primary)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="text-xs font-semibold truncate border-b pb-1.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {discipline.name}
      </div>

      {state.mode === 'menu' && (
        <div className="flex flex-col gap-1">
          {canRename && (
            <button
              type="button"
              role="menuitem"
              onClick={onStartRename}
              className="w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer hover:opacity-85 transition-opacity"
              style={{
                backgroundColor: 'var(--bg-elevated, transparent)',
                color: 'var(--text-primary)',
              }}
            >
              Renomear
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              role="menuitem"
              onClick={onStartDeleteConfirm}
              className="w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer hover:opacity-85 transition-opacity"
              style={{
                color: 'var(--status-danger, #ef4444)',
              }}
            >
              Excluir
            </button>
          )}
        </div>
      )}

      {state.mode === 'rename' && (
        <form onSubmit={onSubmitRename} className="space-y-2">
          <label
            htmlFor={`kq-rename-discipline-${discipline.id}`}
            className="block text-[11px] font-medium opacity-80"
          >
            Novo nome da disciplina
          </label>
          <input
            id={`kq-rename-discipline-${discipline.id}`}
            type="text"
            autoFocus
            disabled={state.isSubmitting}
            value={state.renameValue}
            onChange={(e) => onRenameValueChange(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-md border text-xs bg-transparent"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          {state.error && (
            <p
              role="alert"
              className="text-[11px]"
              style={{ color: 'var(--status-danger, #ef4444)' }}
            >
              {state.error}
            </p>
          )}
          <div className="flex items-center justify-end gap-1.5 pt-1">
            <button
              type="button"
              disabled={state.isSubmitting}
              onClick={onCancel}
              className="px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={state.isSubmitting}
              className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-primary-fg)',
              }}
            >
              {state.isSubmitting ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      )}

      {state.mode === 'confirm_delete' && (
        <div className="space-y-2.5">
          <p className="text-xs leading-relaxed opacity-90">
            Deseja mover a disciplina <strong>{discipline.name}</strong> e seus descendentes para a lixeira?
          </p>
          {state.error && (
            <p
              role="alert"
              className="text-[11px]"
              style={{ color: 'var(--status-danger, #ef4444)' }}
            >
              {state.error}
            </p>
          )}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              disabled={state.isSubmitting}
              onClick={onCancel}
              className="px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer disabled:opacity-50"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={state.isSubmitting}
              onClick={onConfirmDelete}
              className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--status-danger, #ef4444)',
                color: '#ffffff',
              }}
            >
              {state.isSubmitting ? 'Excluindo...' : 'Confirmar exclusão'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface KnowledgeQuestionsPanelProps {
  disciplines: ReadonlyArray<DisciplineDto>;
  subjects?: ReadonlyArray<SubjectDto>;
  subtopics?: ReadonlyArray<SubtopicDto>;
  questions: ReadonlyArray<QuestionDto>;
  selectedDisciplineId: string | null;
  onSelectDiscipline: (disciplineId: string | null) => void;
  onCreateDiscipline: (id: string, name: string) => Promise<void>;
  onRenameDiscipline?: (disciplineId: string, newName: string) => Promise<DisciplineDto | void>;
  onDeleteDiscipline?: (disciplineId: string) => Promise<void>;
  onCreateSubject?: (input: { disciplineId: string; name: string }) => Promise<SubjectDto | void>;
  onUpdateSubject?: (input: { id: string; name: string }) => Promise<SubjectDto | void>;
  onCreateSubtopic?: (input: {
    subjectId: string;
    name: string;
    parentSubtopicId?: string | null;
  }) => Promise<SubtopicDto | void>;
  onUpdateSubtopic?: (input: { id: string; name: string }) => Promise<SubtopicDto | void>;
  onCreateQuestion: (input: QuestionCreationInput) => Promise<QuestionDto>;
  onUpdateQuestion?: (
    questionId: string,
    updates: Partial<QuestionCreationInput>
  ) => Promise<QuestionDto>;
  onApproveQuestion?: (questionId: string) => Promise<QuestionDto | void>;
  onRejectQuestion?: (questionId: string) => Promise<void>;
  onDeleteQuestion?: (questionId: string) => Promise<void>;
  onMoveQuestionToDiscipline: (
    questionId: string,
    targetDisciplineId: string
  ) => Promise<QuestionDto>;
  initialExpandedDisciplineIds?: ReadonlyArray<string>;
  questionsPageSize?: number;
  initialQuestionsPage?: number;
  disciplinesPageSize?: number;
  initialDisciplinesPage?: number;
}

type CreatableQuestionType = 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

const SELECT_STYLE = {
  backgroundColor: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  borderColor: 'var(--border-subtle)',
} as const;

function formatQuestionType(kind: QuestionType): string {
  switch (kind) {
    case 'single_choice':
      return 'Escolha única';
    case 'multiple_choice':
      return 'Múltipla escolha';
    case 'true_false':
      return 'Certo/Errado';
    case 'open_ended':
      return 'Discursiva';
    case 'assertion_reasoning':
      return 'Asserção e razão';
    default:
      return kind;
  }
}

function formatDifficulty(difficulty: string): string {
  switch (difficulty.toLowerCase()) {
    case 'easy':
      return 'Fácil';
    case 'medium':
      return 'Média';
    case 'hard':
      return 'Difícil';
    case 'very_hard':
      return 'Muito difícil';
    default:
      return difficulty;
  }
}

function formatOrigin(origin: QuestionOriginKind): string {
  switch (origin) {
    case 'manual':
      return 'Manual';
    case 'ai_staged':
      return 'IA';
    case 'imported':
      return 'Importada';
    default:
      return origin;
  }
}

function getPrimaryDisciplineId(question: QuestionDto): string | null {
  if (!question.classifications || question.classifications.length === 0) {
    return null;
  }
  const primary = question.classifications.find((c) => c.isPrimary);
  return primary?.disciplineId ?? question.classifications[0]?.disciplineId ?? null;
}

export function KnowledgeQuestionsPanel({
  disciplines,
  subjects = [],
  subtopics = [],
  questions,
  selectedDisciplineId,
  onSelectDiscipline,
  onCreateDiscipline,
  onRenameDiscipline,
  onDeleteDiscipline,
  onCreateSubject,
  onUpdateSubject,
  onCreateSubtopic,
  onUpdateSubtopic,
  onCreateQuestion,
  onUpdateQuestion,
  onApproveQuestion,
  onRejectQuestion,
  onDeleteQuestion,
  onMoveQuestionToDiscipline,
  initialExpandedDisciplineIds,
  questionsPageSize,
  initialQuestionsPage,
  disciplinesPageSize,
  initialDisciplinesPage,
}: KnowledgeQuestionsPanelProps) {
  // Section 1 — Disciplines state
  const [newDisciplineName, setNewDisciplineName] = useState('');
  const [isCreatingDiscipline, setIsCreatingDiscipline] = useState(false);
  const [disciplineError, setDisciplineError] = useState<string | null>(null);
  const [disciplineSuccess, setDisciplineSuccess] = useState<string | null>(null);
  const [popoverState, dispatchPopover] = useReducer(disciplinePopoverReducer, null);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);

  // Issue #49 — On-demand discipline expansion & pagination state
  const [expandedDisciplineIds, dispatchExpansion] = useReducer(
    disciplineExpansionReducer,
    initialExpandedDisciplineIds ? [...initialExpandedDisciplineIds] : []
  );
  const [disciplinesPagination, dispatchDisciplinesPagination] = useReducer(paginationReducer, {
    page: initialDisciplinesPage ?? 1,
    pageSize: disciplinesPageSize ?? DEFAULT_DISCIPLINES_PAGE_SIZE,
  });
  const [questionsPagination, dispatchQuestionsPagination] = useReducer(paginationReducer, {
    page: initialQuestionsPage ?? 1,
    pageSize: questionsPageSize ?? DEFAULT_QUESTIONS_PAGE_SIZE,
  });
  const hasMountedFilterRef = useRef(false);

  const longPressController = useMemo(
    () =>
      createLongPressController((disciplineId) => {
        const target = disciplines.find((d) => d.id === disciplineId);
        if (target && (onRenameDiscipline || onDeleteDiscipline)) {
          dispatchPopover({
            type: 'OPEN_MENU',
            disciplineId: target.id,
            disciplineName: target.name,
          });
        }
      }),
    [disciplines, onRenameDiscipline, onDeleteDiscipline]
  );

  useEffect(() => {
    return () => {
      longPressController.cancel();
    };
  }, [longPressController]);

  useEffect(() => {
    if (!popoverState) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (shouldClosePopoverOnKeyDown(event.key)) {
        dispatchPopover({ type: 'CLOSE' });
      }
    };

    const handleOutsidePointer = (event: Event) => {
      const target = event.target as Node | null;
      if (shouldClosePopoverOnOutsideTarget(popoverContainerRef.current, target)) {
        dispatchPopover({ type: 'CLOSE' });
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, [popoverState]);

  // Section 2 — Create Question state (UC-04)
  const [formDisciplineId, setFormDisciplineId] = useState<string>(
    selectedDisciplineId && selectedDisciplineId !== UNASSIGNED_DISCIPLINE_FILTER
      ? selectedDisciplineId
      : ''
  );
  const [questionKind, setQuestionKind] = useState<CreatableQuestionType>('single_choice');
  const [difficulty, setDifficulty] = useState<string>('medium');
  const [statement, setStatement] = useState('');
  const [optionTexts, setOptionTexts] = useState<Record<string, string>>({
    A: '',
    B: '',
    C: '',
    D: '',
  });
  const [pinnedOptions, setPinnedOptions] = useState<Record<string, boolean>>({});
  const [shuffleLocked, setShuffleLocked] = useState<boolean>(false);
  const [correctOptionId, setCorrectOptionId] = useState<string>('A');
  const [correctOptionIds, setCorrectOptionIds] = useState<string[]>(['A']);
  const [trueFalseValue, setTrueFalseValue] = useState<boolean>(true);
  const [referenceAnswer, setReferenceAnswer] = useState('');
  const [explanation, setExplanation] = useState('');
  const [bibliographyReference, setBibliographyReference] = useState('');
  const [bibliographyPage, setBibliographyPage] = useState('');
  const [isCreatingQuestion, setIsCreatingQuestion] = useState(false);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [questionSuccess, setQuestionSuccess] = useState<string | null>(null);

  // UC-02 / UC-03 — Subject & Subtopic inline creation state
  const [newSubjectNames, setNewSubjectNames] = useState<Record<string, string>>({});
  const [newSubtopicNames, setNewSubtopicNames] = useState<Record<string, string>>({});
  const [reviewingDraftId, setReviewingDraftId] = useState<string | null>(null);

  // Section 3 — Search, Edit, Delete & Move state (UC-08 / UC-09 / UC-10 / BC-06)
  const [searchQuery, setSearchQuery] = useState('');
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const [movingQuestionId, setMovingQuestionId] = useState<string | null>(null);
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);
  const [deletingDisciplineId, setDeletingDisciplineId] = useState<string | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<
    Record<string, { type: 'success' | 'error'; message: string }>
  >({});

  // Inline Edit Question state (Issue #40)
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editDisciplineId, setEditDisciplineId] = useState<string>('');
  const [editKind, setEditKind] = useState<CreatableQuestionType>('single_choice');
  const [editDifficulty, setEditDifficulty] = useState<string>('medium');
  const [editStatement, setEditStatement] = useState<string>('');
  const [editOptionTexts, setEditOptionTexts] = useState<Record<string, string>>({
    A: '',
    B: '',
    C: '',
    D: '',
  });
  const [editPinnedOptions, setEditPinnedOptions] = useState<Record<string, boolean>>({});
  const [editShuffleLocked, setEditShuffleLocked] = useState<boolean>(false);
  const [editCorrectOptionId, setEditCorrectOptionId] = useState<string>('A');
  const [editCorrectOptionIds, setEditCorrectOptionIds] = useState<string[]>(['A']);
  const [editTrueFalseValue, setEditTrueFalseValue] = useState<boolean>(true);
  const [editReferenceAnswer, setEditReferenceAnswer] = useState<string>('');
  const [editExplanation, setEditExplanation] = useState<string>('');
  const [editBibliographyReference, setEditBibliographyReference] = useState<string>('');
  const [editBibliographyPage, setEditBibliographyPage] = useState<string>('');
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);

  const disciplineNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of disciplines) {
      map.set(d.id, d.name);
    }
    return map;
  }, [disciplines]);

  const countsByDiscipline = useMemo(() => {
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const q of questions) {
      const discIds = new Set(q.classifications.map((c) => c.disciplineId).filter(Boolean));
      if (discIds.size === 0) {
        unassigned += 1;
      } else {
        for (const id of discIds) {
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
      }
    }
    return { counts, unassigned };
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return questions.filter((q) => {
      if (selectedDisciplineId === UNASSIGNED_DISCIPLINE_FILTER) {
        if (q.classifications.length > 0) return false;
      } else if (selectedDisciplineId) {
        const matchesDisc = q.classifications.some(
          (c) => c.disciplineId === selectedDisciplineId
        );
        if (!matchesDisc) return false;
      }

      if (normalizedQuery) {
        return q.statement.toLowerCase().includes(normalizedQuery);
      }
      return true;
    });
  }, [questions, selectedDisciplineId, searchQuery]);

  const activeFilterLabel = useMemo(() => {
    if (!selectedDisciplineId) return 'Todas as disciplinas';
    if (selectedDisciplineId === UNASSIGNED_DISCIPLINE_FILTER) return 'Sem disciplina';
    return disciplineNameMap.get(selectedDisciplineId) ?? selectedDisciplineId;
  }, [selectedDisciplineId, disciplineNameMap]);

  useEffect(() => {
    if (!hasMountedFilterRef.current) {
      hasMountedFilterRef.current = true;
      return;
    }
    dispatchQuestionsPagination({ type: 'RESET' });
  }, [selectedDisciplineId, searchQuery]);

  const questionsByDiscipline = useMemo(() => {
    const map = new Map<string, QuestionDto[]>();
    for (const q of questions) {
      const discIds = new Set(q.classifications.map((c) => c.disciplineId).filter(Boolean));
      for (const id of discIds) {
        const list = map.get(id);
        if (list) {
          list.push(q);
        } else {
          map.set(id, [q]);
        }
      }
    }
    return map;
  }, [questions]);

  const paginatedDisciplines = useMemo(
    () =>
      paginateItems(
        disciplines,
        disciplinesPagination.page,
        disciplinesPagination.pageSize
      ),
    [disciplines, disciplinesPagination.page, disciplinesPagination.pageSize]
  );

  const paginatedQuestions = useMemo(
    () =>
      paginateItems(
        filteredQuestions,
        questionsPagination.page,
        questionsPagination.pageSize
      ),
    [filteredQuestions, questionsPagination.page, questionsPagination.pageSize]
  );

  const handleCreateDiscipline = async (e: FormEvent) => {
    e.preventDefault();
    setDisciplineError(null);
    setDisciplineSuccess(null);

    const trimmed = newDisciplineName.trim();
    if (!trimmed) {
      setDisciplineError('Informe o nome da disciplina.');
      return;
    }

    setIsCreatingDiscipline(true);
    try {
      await onCreateDiscipline(`disc-${Date.now()}`, trimmed);
      setNewDisciplineName('');
      setDisciplineSuccess(`Disciplina "${trimmed}" adicionada com sucesso.`);
    } catch (err) {
      setDisciplineError(
        err instanceof Error ? err.message : 'Erro ao criar disciplina.'
      );
    } finally {
      setIsCreatingDiscipline(false);
    }
  };

  const toggleMultipleCorrectOption = (key: string) => {
    setCorrectOptionIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  const handleCreateQuestion = async (e: FormEvent) => {
    e.preventDefault();
    setQuestionError(null);
    setQuestionSuccess(null);

    const trimmedStatement = statement.trim();
    if (!trimmedStatement) {
      setQuestionError('Informe o enunciado da questão.');
      return;
    }

    const isDraft = !formDisciplineId;
    const trimmedBibRef = bibliographyReference.trim();
    const trimmedBibPage = bibliographyPage.trim();
    const baseInput: QuestionCreationInput = {
      difficulty,
      kind: questionKind,
      statement: trimmedStatement,
      explanation: explanation.trim(),
      bibliography: trimmedBibRef
        ? { reference: trimmedBibRef, ...(trimmedBibPage ? { page: trimmedBibPage } : {}) }
        : null,
      isDraft,
      classifications: formDisciplineId
        ? [{ disciplineId: formDisciplineId, isPrimary: true }]
        : [],
      originKind: 'manual',
    };

    if (questionKind === 'single_choice' || questionKind === 'multiple_choice') {
      const filledOptions = OPTION_KEYS.map((key) => ({
        id: key,
        text: (optionTexts[key] ?? '').trim(),
        ...(pinnedOptions[key] ? { pinned: true } : {}),
      })).filter((opt) => opt.text.length > 0);

      if (filledOptions.length < 2) {
        setQuestionError('Preencha pelo menos 2 alternativas para questões objetivas.');
        return;
      }

      baseInput.options = filledOptions;
      if (shuffleLocked) {
        baseInput.shuffleLocked = true;
      }

      if (questionKind === 'single_choice') {
        if (!filledOptions.some((opt) => opt.id === correctOptionId)) {
          setQuestionError('Selecione uma alternativa correta que esteja preenchida.');
          return;
        }
        baseInput.correctOptionId = correctOptionId;
      } else {
        const validCorrectIds = correctOptionIds.filter((id) =>
          filledOptions.some((opt) => opt.id === id)
        );
        if (validCorrectIds.length === 0) {
          setQuestionError('Marque pelo menos uma alternativa correta preenchida.');
          return;
        }
        baseInput.correctOptionIds = validCorrectIds;
      }
    } else if (questionKind === 'true_false') {
      baseInput.trueFalseValue = trueFalseValue;
    } else if (questionKind === 'open_ended') {
      const trimmedRef = referenceAnswer.trim();
      if (!trimmedRef) {
        setQuestionError('Informe a resposta de referência para a questão discursiva.');
        return;
      }
      baseInput.referenceAnswer = trimmedRef;
    }

    setIsCreatingQuestion(true);
    try {
      const created = await onCreateQuestion(baseInput);
      setStatement('');
      setOptionTexts({ A: '', B: '', C: '', D: '' });
      setCorrectOptionId('A');
      setCorrectOptionIds(['A']);
      setTrueFalseValue(true);
      setReferenceAnswer('');
      setExplanation('');
      setBibliographyReference('');
      setBibliographyPage('');
      setQuestionSuccess(
        created.isDraft
          ? 'Questão salva como rascunho. Classifique em uma disciplina para ativá-la em simulados.'
          : 'Questão criada e ativada com sucesso para uso em simulados.'
      );
    } catch (err) {
      setQuestionError(
        err instanceof Error ? err.message : 'Erro ao cadastrar questão.'
      );
    } finally {
      setIsCreatingQuestion(false);
    }
  };

  const handleMoveQuestion = async (question: QuestionDto) => {
    const currentDisciplineId = getPrimaryDisciplineId(question) ?? '';
    const targetDisciplineId = moveTargets[question.id] ?? currentDisciplineId;

    if (!targetDisciplineId || targetDisciplineId === currentDisciplineId) {
      return;
    }

    setMovingQuestionId(question.id);
    setMoveFeedback((prev) => {
      const next = { ...prev };
      delete next[question.id];
      return next;
    });

    try {
      await onMoveQuestionToDiscipline(question.id, targetDisciplineId);
      const targetName = disciplineNameMap.get(targetDisciplineId) ?? targetDisciplineId;
      setMoveFeedback((prev) => ({
        ...prev,
        [question.id]: {
          type: 'success',
          message: `Questão movida para "${targetName}".`,
        },
      }));
    } catch (err) {
      setMoveFeedback((prev) => ({
        ...prev,
        [question.id]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao mover questão.',
        },
      }));
    } finally {
      setMovingQuestionId(null);
    }
  };

  const startEditingQuestion = (q: QuestionDto) => {
    setEditError(null);
    setEditingQuestionId(q.id);
    setEditDisciplineId(getPrimaryDisciplineId(q) ?? '');
    const creatableKind: CreatableQuestionType =
      q.kind === 'multiple_choice' || q.kind === 'true_false' || q.kind === 'open_ended'
        ? q.kind
        : 'single_choice';
    setEditKind(creatableKind);
    setEditDifficulty(q.difficulty.toLowerCase());
    setEditStatement(q.statement);
    const nextOptionTexts: Record<string, string> = { A: '', B: '', C: '', D: '' };
    const nextPinned: Record<string, boolean> = {};
    if (q.options) {
      q.options.forEach((opt, idx) => {
        const key = OPTION_KEYS.includes(opt.id as (typeof OPTION_KEYS)[number])
          ? opt.id
          : OPTION_KEYS[idx] ?? opt.id;
        nextOptionTexts[key] = opt.text;
        if (opt.pinned) nextPinned[key] = true;
      });
    }
    setEditOptionTexts(nextOptionTexts);
    setEditPinnedOptions(nextPinned);
    setEditShuffleLocked(Boolean(q.shuffleLocked));
    setEditCorrectOptionId(q.correctOptionId ?? 'A');
    setEditCorrectOptionIds(q.correctOptionIds ? [...q.correctOptionIds] : ['A']);
    setEditTrueFalseValue(typeof q.trueFalseValue === 'boolean' ? q.trueFalseValue : true);
    setEditReferenceAnswer(q.referenceAnswer ?? '');
    setEditExplanation(q.explanation ?? '');
    setEditBibliographyReference(q.bibliography?.reference ?? '');
    setEditBibliographyPage(q.bibliography?.page ?? '');
  };

  const cancelEditingQuestion = () => {
    setEditingQuestionId(null);
    setEditError(null);
  };

  const handleSaveQuestionEdit = async (e: FormEvent, q: QuestionDto) => {
    e.preventDefault();
    if (!onUpdateQuestion) return;
    setEditError(null);

    const trimmedStatement = editStatement.trim();
    if (!trimmedStatement) {
      setEditError('Informe o enunciado da questão.');
      return;
    }

    const trimmedEditBibRef = editBibliographyReference.trim();
    const trimmedEditBibPage = editBibliographyPage.trim();
    const updates: Partial<QuestionCreationInput> = {
      statement: trimmedStatement,
      kind: editKind,
      difficulty: editDifficulty,
      explanation: editExplanation.trim(),
      bibliography: trimmedEditBibRef
        ? { reference: trimmedEditBibRef, ...(trimmedEditBibPage ? { page: trimmedEditBibPage } : {}) }
        : null,
      classifications: editDisciplineId
        ? [{ disciplineId: editDisciplineId, isPrimary: true }]
        : [],
    };

    if (editKind === 'single_choice' || editKind === 'multiple_choice') {
      const filledOptions = OPTION_KEYS.map((key) => ({
        id: key,
        text: (editOptionTexts[key] ?? '').trim(),
        ...(editPinnedOptions[key] ? { pinned: true } : {}),
      })).filter((opt) => opt.text.length > 0);

      if (filledOptions.length < 2) {
        setEditError('Preencha pelo menos 2 alternativas para questões objetivas.');
        return;
      }

      updates.options = filledOptions;
      updates.shuffleLocked = editShuffleLocked;

      if (editKind === 'single_choice') {
        if (!filledOptions.some((opt) => opt.id === editCorrectOptionId)) {
          setEditError('Selecione uma alternativa correta que esteja preenchida.');
          return;
        }
        updates.correctOptionId = editCorrectOptionId;
      } else {
        const validCorrectIds = editCorrectOptionIds.filter((id) =>
          filledOptions.some((opt) => opt.id === id)
        );
        if (validCorrectIds.length === 0) {
          setEditError('Marque pelo menos uma alternativa correta preenchida.');
          return;
        }
        updates.correctOptionIds = validCorrectIds;
      }
    } else if (editKind === 'true_false') {
      updates.trueFalseValue = editTrueFalseValue;
    } else if (editKind === 'open_ended') {
      const trimmedRef = editReferenceAnswer.trim();
      if (!trimmedRef) {
        setEditError('Informe a resposta de referência para a questão discursiva.');
        return;
      }
      updates.referenceAnswer = trimmedRef;
    }

    setIsSavingEdit(true);
    try {
      await onUpdateQuestion(q.id, updates);
      setEditingQuestionId(null);
      setMoveFeedback((prev) => ({
        ...prev,
        [q.id]: {
          type: 'success',
          message: 'Questão atualizada com sucesso.',
        },
      }));
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Erro ao atualizar questão.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleOpenDisciplineContextMenu = (
    event: MouseEvent<HTMLButtonElement>,
    discipline: DisciplineDto
  ) => {
    if (!onRenameDiscipline && !onDeleteDiscipline) return;
    event.preventDefault();
    dispatchPopover({
      type: 'OPEN_MENU',
      disciplineId: discipline.id,
      disciplineName: discipline.name,
    });
  };

  const handleRenameDisciplineSubmit = async (
    event: FormEvent,
    discipline: DisciplineDto
  ) => {
    event.preventDefault();
    if (!onRenameDiscipline || !popoverState) return;

    const trimmed = popoverState.renameValue.trim();
    if (!trimmed) {
      dispatchPopover({ type: 'SET_ERROR', error: 'Informe o novo nome da disciplina.' });
      return;
    }

    setDisciplineError(null);
    setDisciplineSuccess(null);
    dispatchPopover({ type: 'SET_SUBMITTING', isSubmitting: true });
    try {
      await onRenameDiscipline(discipline.id, trimmed);
      dispatchPopover({ type: 'CLOSE' });
      setDisciplineSuccess(`Disciplina renomeada para "${trimmed}".`);
    } catch (err) {
      dispatchPopover({
        type: 'SET_ERROR',
        error: err instanceof Error ? err.message : 'Erro ao renomear disciplina.',
      });
    }
  };

  const handleDeleteDiscipline = async (disciplineId: string, disciplineName: string) => {
    if (!onDeleteDiscipline) return;
    setDisciplineError(null);
    setDisciplineSuccess(null);
    setDeletingDisciplineId(disciplineId);
    dispatchPopover({ type: 'SET_SUBMITTING', isSubmitting: true });
    try {
      await onDeleteDiscipline(disciplineId);
      if (selectedDisciplineId === disciplineId) {
        onSelectDiscipline(null);
      }
      dispatchPopover({ type: 'CLOSE' });
      setDisciplineSuccess(`Disciplina "${disciplineName}" movida para a lixeira.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao excluir disciplina.';
      setDisciplineError(message);
      dispatchPopover({ type: 'SET_ERROR', error: message });
    } finally {
      setDeletingDisciplineId(null);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!onDeleteQuestion) return;
    setDeletingQuestionId(questionId);
    try {
      await onDeleteQuestion(questionId);
      if (editingQuestionId === questionId) {
        setEditingQuestionId(null);
      }
    } catch (err) {
      setMoveFeedback((prev) => ({
        ...prev,
        [questionId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao mover questão para a lixeira.',
        },
      }));
    } finally {
      setDeletingQuestionId(null);
    }
  };

  const handleCreateSubjectSubmit = async (e: FormEvent, disciplineId: string) => {
    e.preventDefault();
    if (!onCreateSubject) return;
    const name = (newSubjectNames[disciplineId] ?? '').trim();
    if (!name) return;
    setDisciplineError(null);
    try {
      await onCreateSubject({ disciplineId, name });
      setNewSubjectNames((prev) => ({ ...prev, [disciplineId]: '' }));
      setDisciplineSuccess(`Assunto "${name}" adicionado com sucesso.`);
    } catch (err) {
      setDisciplineError(err instanceof Error ? err.message : 'Erro ao criar assunto.');
    }
  };

  const handleCreateSubtopicSubmit = async (e: FormEvent, subjectId: string) => {
    e.preventDefault();
    if (!onCreateSubtopic) return;
    const name = (newSubtopicNames[subjectId] ?? '').trim();
    if (!name) return;
    setDisciplineError(null);
    try {
      await onCreateSubtopic({ subjectId, name });
      setNewSubtopicNames((prev) => ({ ...prev, [subjectId]: '' }));
      setDisciplineSuccess(`Subassunto "${name}" adicionado com sucesso.`);
    } catch (err) {
      setDisciplineError(err instanceof Error ? err.message : 'Erro ao criar subassunto.');
    }
  };

  const handleApproveDraft = async (questionId: string) => {
    if (!onApproveQuestion) return;
    setReviewingDraftId(questionId);
    try {
      await onApproveQuestion(questionId);
      setMoveFeedback((prev) => ({
        ...prev,
        [questionId]: {
          type: 'success',
          message: 'Rascunho aprovado e ativado para simulados.',
        },
      }));
    } catch (err) {
      setMoveFeedback((prev) => ({
        ...prev,
        [questionId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao aprovar rascunho.',
        },
      }));
    } finally {
      setReviewingDraftId(null);
    }
  };

  const handleRejectDraft = async (questionId: string) => {
    if (!onRejectQuestion) return;
    setReviewingDraftId(questionId);
    try {
      await onRejectQuestion(questionId);
    } catch (err) {
      setMoveFeedback((prev) => ({
        ...prev,
        [questionId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao rejeitar rascunho.',
        },
      }));
    } finally {
      setReviewingDraftId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Seção 1 — Disciplinas */}
      <section
        aria-labelledby="kq-disciplines-heading"
        className="p-5 rounded-xl border bg-surface space-y-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="kq-disciplines-heading" className="text-lg font-semibold">
            Disciplinas ({disciplines.length})
          </h3>
          <span className="text-xs opacity-70">
            Total de questões: {questions.length}
          </span>
        </div>

        <form onSubmit={handleCreateDiscipline} className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[220px] max-w-md space-y-1">
            <label htmlFor="kq-new-discipline-name" className="block text-xs font-medium opacity-80">
              Nova disciplina
            </label>
            <input
              id="kq-new-discipline-name"
              type="text"
              placeholder="Nome da nova disciplina..."
              value={newDisciplineName}
              onChange={(e) => setNewDisciplineName(e.target.value)}
              disabled={isCreatingDiscipline}
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>
          <button
            type="submit"
            disabled={isCreatingDiscipline}
            className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            {isCreatingDiscipline ? 'Adicionando...' : 'Adicionar Disciplina'}
          </button>
        </form>

        {disciplineError && (
          <p
            role="alert"
            className="text-xs px-3 py-2 rounded-md border"
            style={{
              borderColor: 'var(--status-danger, #ef4444)',
              color: 'var(--status-danger, #ef4444)',
            }}
          >
            {disciplineError}
          </p>
        )}

        {disciplineSuccess && (
          <p
            role="status"
            className="text-xs px-3 py-2 rounded-md border"
            style={{
              borderColor: 'var(--status-success, #16a34a)',
              color: 'var(--status-success, #16a34a)',
            }}
          >
            {disciplineSuccess}
          </p>
        )}

        <div
          role="group"
          aria-label="Filtrar questões por disciplina"
          className="flex flex-wrap gap-2 pt-1"
        >
          <button
            type="button"
            aria-pressed={selectedDisciplineId === null}
            onClick={() => onSelectDiscipline(null)}
            className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
            style={
              selectedDisciplineId === null
                ? {
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-fg)',
                    borderColor: 'var(--accent-primary)',
                  }
                : { borderColor: 'var(--border-subtle)' }
            }
          >
            Todas as disciplinas ({questions.length})
          </button>

          {disciplines.map((d) => {
            const count = countsByDiscipline.counts.get(d.id) ?? 0;
            const isSelected = selectedDisciplineId === d.id;
            const isDeleting = deletingDisciplineId === d.id;
            const isPopoverOpen = popoverState?.disciplineId === d.id;
            const hasContextActions = Boolean(onRenameDiscipline || onDeleteDiscipline);
            return (
              <div
                key={d.id}
                ref={isPopoverOpen ? popoverContainerRef : undefined}
                className="relative inline-flex items-center"
              >
                <button
                  type="button"
                  disabled={isDeleting}
                  aria-pressed={isSelected}
                  aria-haspopup={hasContextActions ? 'menu' : undefined}
                  aria-expanded={hasContextActions ? isPopoverOpen : undefined}
                  title={
                    hasContextActions
                      ? 'Clique com o botão direito ou pressione e segure para opções'
                      : undefined
                  }
                  onClick={() => {
                    if (longPressController.consumeLongPressTriggered()) return;
                    onSelectDiscipline(d.id);
                  }}
                  onContextMenu={(e) => handleOpenDisciplineContextMenu(e, d)}
                  onTouchStart={() => {
                    if (hasContextActions) longPressController.start(d.id);
                  }}
                  onTouchEnd={() => longPressController.cancel()}
                  onTouchMove={() => longPressController.cancel()}
                  onTouchCancel={() => longPressController.cancel()}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors select-none disabled:opacity-50"
                  style={
                    isSelected
                      ? {
                          backgroundColor: 'var(--accent-primary)',
                          color: 'var(--accent-primary-fg)',
                          borderColor: 'var(--accent-primary)',
                        }
                      : { borderColor: 'var(--border-subtle)' }
                  }
                >
                  {d.name} ({count})
                </button>
                {isPopoverOpen && popoverState && (
                  <DisciplineContextPopover
                    discipline={d}
                    state={popoverState}
                    canRename={Boolean(onRenameDiscipline)}
                    canDelete={Boolean(onDeleteDiscipline)}
                    onStartRename={() =>
                      dispatchPopover({ type: 'START_RENAME', currentName: d.name })
                    }
                    onStartDeleteConfirm={() =>
                      dispatchPopover({ type: 'START_DELETE_CONFIRM' })
                    }
                    onRenameValueChange={(value) =>
                      dispatchPopover({ type: 'SET_RENAME_VALUE', value })
                    }
                    onSubmitRename={(e) => handleRenameDisciplineSubmit(e, d)}
                    onConfirmDelete={() => handleDeleteDiscipline(d.id, d.name)}
                    onCancel={() => dispatchPopover({ type: 'CLOSE' })}
                  />
                )}
              </div>
            );
          })}

          {countsByDiscipline.unassigned > 0 && (
            <button
              type="button"
              aria-pressed={selectedDisciplineId === UNASSIGNED_DISCIPLINE_FILTER}
              onClick={() => onSelectDiscipline(UNASSIGNED_DISCIPLINE_FILTER)}
              className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
              style={
                selectedDisciplineId === UNASSIGNED_DISCIPLINE_FILTER
                  ? {
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary-fg)',
                      borderColor: 'var(--accent-primary)',
                    }
                  : { borderColor: 'var(--border-subtle)' }
              }
            >
              Sem disciplina ({countsByDiscipline.unassigned})
            </button>
          )}
        </div>

        {/* Lista expansível sob demanda de disciplinas (Issue #49) */}
        {disciplines.length > 0 && (
          <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-75">
              <span>Detalhes por disciplina (expansão sob demanda)</span>
              <span>
                Exibindo {paginatedDisciplines.startItem}–{paginatedDisciplines.endItem} de{' '}
                {paginatedDisciplines.totalItems}
              </span>
            </div>

            <div className="space-y-2">
              {paginatedDisciplines.items.map((d) => {
                const isExpanded = expandedDisciplineIds.includes(d.id);
                const panelId = `kq-discipline-details-${d.id}`;
                const discQuestions = questionsByDiscipline.get(d.id) ?? [];
                const activeCount = discQuestions.filter((q) => !q.isDraft).length;
                const draftCount = discQuestions.length - activeCount;

                return (
                  <div
                    key={`accordion-${d.id}`}
                    className="rounded-lg border overflow-hidden"
                    style={{
                      borderColor: isExpanded
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold truncate">{d.name}</span>
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-medium border"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          {discQuestions.length}{' '}
                          {discQuestions.length === 1 ? 'questão' : 'questões'}
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={panelId}
                        aria-label={
                          isExpanded
                            ? `Recolher detalhes de ${d.name}`
                            : `Expandir detalhes de ${d.name}`
                        }
                        onClick={() =>
                          dispatchExpansion({ type: 'TOGGLE', disciplineId: d.id })
                        }
                        className="px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer transition-colors"
                        style={
                          isExpanded
                            ? {
                                backgroundColor: 'var(--accent-primary)',
                                color: 'var(--accent-primary-fg)',
                                borderColor: 'var(--accent-primary)',
                              }
                            : {
                                backgroundColor: 'var(--bg-elevated, transparent)',
                                color: 'var(--text-primary)',
                                borderColor: 'var(--border-subtle)',
                              }
                        }
                      >
                        {isExpanded ? 'Recolher' : 'Expandir'}
                      </button>
                    </div>

                    {isExpanded && (
                      <div
                        id={panelId}
                        role="region"
                        aria-label={`Detalhes da disciplina ${d.name}`}
                        className="px-3 pb-3 pt-2 border-t space-y-2.5 text-xs"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          backgroundColor: 'var(--bg-elevated, var(--bg-surface))',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-3 opacity-85">
                            {d.code && (
                              <span>
                                Código: <strong>{d.code}</strong>
                              </span>
                            )}
                            <span>
                              Ativas: <strong>{activeCount}</strong>
                            </span>
                            <span>
                              Rascunhos: <strong>{draftCount}</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectDiscipline(d.id)}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer"
                            style={{
                              borderColor: 'var(--accent-primary)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            Filtrar no banco
                          </button>
                        </div>

                        {d.description && d.description.trim().length > 0 && (
                          <p className="opacity-85 leading-relaxed">{d.description}</p>
                        )}

                        {/* UC-02 / UC-03: Assuntos e Subassuntos da disciplina */}
                        {(subjects.some((s) => s.disciplineId === d.id) || onCreateSubject) && (
                          <div
                            className="space-y-2 pt-2 border-t"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <div className="font-semibold text-xs">
                              Assuntos ({subjects.filter((s) => s.disciplineId === d.id).length})
                            </div>
                            {onCreateSubject && (
                              <form
                                onSubmit={(e) => handleCreateSubjectSubmit(e, d.id)}
                                className="flex flex-wrap gap-2 items-center"
                              >
                                <input
                                  aria-label={`Novo assunto em ${d.name}`}
                                  type="text"
                                  placeholder="Nome do novo assunto..."
                                  value={newSubjectNames[d.id] ?? ''}
                                  onChange={(e) =>
                                    setNewSubjectNames((prev) => ({
                                      ...prev,
                                      [d.id]: e.target.value,
                                    }))
                                  }
                                  className="flex-1 min-w-[160px] px-2.5 py-1 rounded-md border text-xs bg-transparent"
                                  style={{ borderColor: 'var(--border-subtle)' }}
                                />
                                <button
                                  type="submit"
                                  className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--accent-primary)',
                                    color: 'var(--accent-primary-fg)',
                                  }}
                                >
                                  Adicionar Assunto
                                </button>
                              </form>
                            )}
                            {subjects
                              .filter((s) => s.disciplineId === d.id)
                              .map((subj) => {
                                const subjSubtopics = subtopics.filter(
                                  (st) => st.subjectId === subj.id
                                );
                                return (
                                  <div
                                    key={subj.id}
                                    className="p-2 rounded-md border space-y-1.5"
                                    style={{
                                      borderColor: 'var(--border-subtle)',
                                      backgroundColor: 'var(--bg-surface)',
                                    }}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold">{subj.name}</span>
                                      <div className="flex items-center gap-2">
                                        <span className="text-[11px] opacity-75">
                                          {subjSubtopics.length} subassunto(s)
                                        </span>
                                        {onUpdateSubject && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onUpdateSubject({ id: subj.id, name: subj.name })
                                            }
                                            className="text-[11px] underline cursor-pointer opacity-80"
                                          >
                                            Renomear Assunto
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    {subjSubtopics.length > 0 && (
                                      <ul className="pl-3 space-y-1">
                                        {subjSubtopics.map((st) => (
                                          <li
                                            key={st.id}
                                            className="flex items-center justify-between gap-2 text-[11px]"
                                          >
                                            <span>• {st.name}</span>
                                            {onUpdateSubtopic && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  onUpdateSubtopic({ id: st.id, name: st.name })
                                                }
                                                className="underline cursor-pointer opacity-75"
                                              >
                                                Renomear Subassunto
                                              </button>
                                            )}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                    {onCreateSubtopic && (
                                      <form
                                        onSubmit={(e) => handleCreateSubtopicSubmit(e, subj.id)}
                                        className="flex flex-wrap gap-1.5 items-center pt-1"
                                      >
                                        <input
                                          aria-label={`Novo subassunto em ${subj.name}`}
                                          type="text"
                                          placeholder="Nome do novo subassunto..."
                                          value={newSubtopicNames[subj.id] ?? ''}
                                          onChange={(e) =>
                                            setNewSubtopicNames((prev) => ({
                                              ...prev,
                                              [subj.id]: e.target.value,
                                            }))
                                          }
                                          className="flex-1 min-w-[140px] px-2 py-1 rounded-md border text-[11px] bg-transparent"
                                          style={{ borderColor: 'var(--border-subtle)' }}
                                        />
                                        <button
                                          type="submit"
                                          className="px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer"
                                          style={{ borderColor: 'var(--border-subtle)' }}
                                        >
                                          Adicionar Subassunto
                                        </button>
                                      </form>
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                        )}

                        {discQuestions.length === 0 ? (
                          <p className="opacity-70 italic">
                            Nenhuma questão associada a esta disciplina.
                          </p>
                        ) : (
                          <ul className="space-y-1">
                            {discQuestions.slice(0, 5).map((q) => (
                              <li
                                key={`disc-preview-${d.id}-${q.id}`}
                                className="px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2"
                                style={{
                                  borderColor: 'var(--border-subtle)',
                                  backgroundColor: 'var(--bg-surface)',
                                }}
                              >
                                <span className="truncate">{q.statement}</span>
                                <span className="shrink-0 opacity-75">
                                  {formatDifficulty(q.difficulty)}
                                </span>
                              </li>
                            ))}
                            {discQuestions.length > 5 && (
                              <li className="text-[11px] opacity-75 pt-0.5">
                                + {discQuestions.length - 5} questão(ões) adicional(is). Use
                                &ldquo;Filtrar no banco&rdquo; para navegar por todas.
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {paginatedDisciplines.totalPages > 1 && (
              <nav
                aria-label="Paginação de disciplinas"
                className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs"
              >
                <span className="opacity-80">
                  Página {paginatedDisciplines.currentPage} de {paginatedDisciplines.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!paginatedDisciplines.hasPrevious}
                    onClick={() => dispatchDisciplinesPagination({ type: 'PREV_PAGE' })}
                    className="px-2.5 py-1 rounded-md border font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={!paginatedDisciplines.hasNext}
                    onClick={() =>
                      dispatchDisciplinesPagination({
                        type: 'NEXT_PAGE',
                        totalPages: paginatedDisciplines.totalPages,
                      })
                    }
                    className="px-2.5 py-1 rounded-md border font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Próxima
                  </button>
                </div>
              </nav>
            )}
          </div>
        )}
      </section>

      {/* Seção 2 — Cadastrar Nova Questão (UC-04) */}
      <section
        aria-labelledby="kq-create-question-heading"
        className="p-5 rounded-xl border bg-surface space-y-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h3 id="kq-create-question-heading" className="text-lg font-semibold">
            Cadastrar Nova Questão
          </h3>
          <p className="text-xs opacity-75 mt-0.5">
            Selecione uma disciplina para publicar imediatamente ou deixe sem disciplina para salvar como rascunho.
          </p>
        </div>

        <form onSubmit={handleCreateQuestion} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label htmlFor="kq-question-discipline" className="block text-xs font-medium opacity-80">
                Disciplina
              </label>
              <select
                id="kq-question-discipline"
                value={formDisciplineId}
                onChange={(e) => setFormDisciplineId(e.target.value)}
                disabled={isCreatingQuestion}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={SELECT_STYLE}
              >
                <option value="">Sem disciplina (salvar como rascunho)</option>
                {disciplines.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="kq-question-kind" className="block text-xs font-medium opacity-80">
                Tipo de questão
              </label>
              <select
                id="kq-question-kind"
                value={questionKind}
                onChange={(e) => setQuestionKind(e.target.value as CreatableQuestionType)}
                disabled={isCreatingQuestion}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={SELECT_STYLE}
              >
                <option value="single_choice">Escolha única</option>
                <option value="multiple_choice">Múltipla escolha</option>
                <option value="true_false">Certo/Errado</option>
                <option value="open_ended">Discursiva</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="kq-question-difficulty" className="block text-xs font-medium opacity-80">
                Dificuldade
              </label>
              <select
                id="kq-question-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                disabled={isCreatingQuestion}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={SELECT_STYLE}
              >
                <option value="easy">Fácil</option>
                <option value="medium">Média</option>
                <option value="hard">Difícil</option>
                <option value="very_hard">Muito difícil</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="kq-question-statement" className="block text-xs font-medium opacity-80">
              Enunciado *
            </label>
            <textarea
              id="kq-question-statement"
              rows={3}
              required
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              disabled={isCreatingQuestion}
              placeholder="Digite o enunciado completo da questão..."
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          {/* Campos específicos por tipo */}
          {(questionKind === 'single_choice' || questionKind === 'multiple_choice') && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {OPTION_KEYS.map((key) => (
                  <div key={key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`kq-option-${key}`}
                        className="block text-xs font-medium opacity-80"
                      >
                        Alternativa {key}
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] opacity-75 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(pinnedOptions[key])}
                          onChange={(e) =>
                            setPinnedOptions((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          disabled={isCreatingQuestion}
                        />
                        <span>Fixar posição</span>
                      </label>
                    </div>
                    <input
                      id={`kq-option-${key}`}
                      type="text"
                      value={optionTexts[key] ?? ''}
                      onChange={(e) =>
                        setOptionTexts((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      disabled={isCreatingQuestion}
                      placeholder={`Texto da alternativa ${key}...`}
                      className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs opacity-85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shuffleLocked}
                  onChange={(e) => setShuffleLocked(e.target.checked)}
                  disabled={isCreatingQuestion}
                />
                <span>Manter ordem fixa das alternativas (não embaralhar)</span>
              </label>

              {questionKind === 'single_choice' ? (
                <div className="max-w-xs space-y-1">
                  <label
                    htmlFor="kq-correct-option"
                    className="block text-xs font-medium opacity-80"
                  >
                    Alternativa correta
                  </label>
                  <select
                    id="kq-correct-option"
                    value={correctOptionId}
                    onChange={(e) => setCorrectOptionId(e.target.value)}
                    disabled={isCreatingQuestion}
                    className="w-full px-3 py-2 rounded-md border text-sm"
                    style={SELECT_STYLE}
                  >
                    {OPTION_KEYS.map((key) => (
                      <option key={key} value={key}>
                        Alternativa {key}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-medium opacity-80">
                    Alternativas corretas
                  </legend>
                  <div className="flex flex-wrap gap-4">
                    {OPTION_KEYS.map((key) => (
                      <label
                        key={key}
                        htmlFor={`kq-multi-correct-${key}`}
                        className="inline-flex items-center gap-1.5 text-sm cursor-pointer"
                      >
                        <input
                          id={`kq-multi-correct-${key}`}
                          type="checkbox"
                          checked={correctOptionIds.includes(key)}
                          onChange={() => toggleMultipleCorrectOption(key)}
                          disabled={isCreatingQuestion}
                        />
                        <span>Alternativa {key}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
          )}

          {questionKind === 'true_false' && (
            <div className="max-w-xs space-y-1">
              <label
                htmlFor="kq-true-false-value"
                className="block text-xs font-medium opacity-80"
              >
                Gabarito (Certo / Errado)
              </label>
              <select
                id="kq-true-false-value"
                value={trueFalseValue ? 'true' : 'false'}
                onChange={(e) => setTrueFalseValue(e.target.value === 'true')}
                disabled={isCreatingQuestion}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={SELECT_STYLE}
              >
                <option value="true">Certo (Verdadeiro)</option>
                <option value="false">Errado (Falso)</option>
              </select>
            </div>
          )}

          {questionKind === 'open_ended' && (
            <div className="space-y-1">
              <label
                htmlFor="kq-reference-answer"
                className="block text-xs font-medium opacity-80"
              >
                Resposta de referência *
              </label>
              <textarea
                id="kq-reference-answer"
                rows={3}
                value={referenceAnswer}
                onChange={(e) => setReferenceAnswer(e.target.value)}
                disabled={isCreatingQuestion}
                placeholder="Informe a resposta esperada ou critérios de correção..."
                className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="kq-question-explanation" className="block text-xs font-medium opacity-80">
              Explicação / Gabarito comentado (opcional)
            </label>
            <textarea
              id="kq-question-explanation"
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              disabled={isCreatingQuestion}
              placeholder="Fundamentação teórica ou comentário do gabarito..."
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          {/* RF-13: Bibliografia (opcional) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2 space-y-1">
              <label htmlFor="kq-question-bib-ref" className="block text-xs font-medium opacity-80">
                Referência bibliográfica (opcional)
              </label>
              <input
                id="kq-question-bib-ref"
                type="text"
                value={bibliographyReference}
                onChange={(e) => setBibliographyReference(e.target.value)}
                disabled={isCreatingQuestion}
                placeholder="Ex.: Constituição Federal de 1988, Art. 5º"
                className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="kq-question-bib-page" className="block text-xs font-medium opacity-80">
                Página (opcional)
              </label>
              <input
                id="kq-question-bib-page"
                type="text"
                value={bibliographyPage}
                onChange={(e) => setBibliographyPage(e.target.value)}
                disabled={isCreatingQuestion}
                placeholder="Ex.: p. 42"
                className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                style={{ borderColor: 'var(--border-subtle)' }}
              />
            </div>
          </div>

          {questionError && (
            <p
              role="alert"
              className="text-xs px-3 py-2 rounded-md border"
              style={{
                borderColor: 'var(--status-danger, #ef4444)',
                color: 'var(--status-danger, #ef4444)',
              }}
            >
              {questionError}
            </p>
          )}

          {questionSuccess && (
            <p
              role="status"
              className="text-xs px-3 py-2 rounded-md border"
              style={{
                borderColor: 'var(--status-success, #16a34a)',
                color: 'var(--status-success, #16a34a)',
              }}
            >
              {questionSuccess}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isCreatingQuestion}
              className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-primary-fg)',
              }}
            >
              {isCreatingQuestion ? 'Salvando...' : 'Cadastrar Questão'}
            </button>
          </div>
        </form>
      </section>

      {/* Seção 3 — Banco de Questões Existentes (UC-08 / UC-09) */}
      <section
        aria-labelledby="kq-bank-heading"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="kq-bank-heading" className="text-lg font-semibold">
              Banco de Questões ({filteredQuestions.length})
            </h3>
            <p className="text-xs opacity-75">
              Filtro ativo: <strong>{activeFilterLabel}</strong>
            </p>
          </div>

          <div className="w-full sm:w-72 space-y-1">
            <label htmlFor="kq-search-questions" className="block text-xs font-medium opacity-80">
              Buscar por enunciado
            </label>
            <input
              id="kq-search-questions"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar questões..."
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <div
            className="p-6 rounded-xl border text-center text-sm opacity-70"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Nenhuma questão encontrada para os critérios atuais.
          </div>
        ) : (
          <div className="space-y-4">
            {paginatedQuestions.items.map((q) => {
              const currentDisciplineId = getPrimaryDisciplineId(q);
              const currentDisciplineName = currentDisciplineId
                ? disciplineNameMap.get(currentDisciplineId) ?? currentDisciplineId
                : 'Sem disciplina';
              const selectedTarget =
                moveTargets[q.id] ?? currentDisciplineId ?? '';
              const isMoving = movingQuestionId === q.id;
              const isMoveDisabled =
                isMoving ||
                !selectedTarget ||
                selectedTarget === (currentDisciplineId ?? '');
              const feedback = moveFeedback[q.id];

              return (
                <article
                  key={q.id}
                  aria-label={`Questão ${q.id}`}
                  className="p-5 rounded-xl border bg-surface space-y-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {/* Badges */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="px-2 py-0.5 rounded-full font-semibold border"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      {currentDisciplineName}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full font-medium border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {formatQuestionType(q.kind)}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full font-medium border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {formatDifficulty(q.difficulty)}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full font-semibold"
                      style={{
                        backgroundColor: q.isDraft
                          ? 'var(--bg-elevated)'
                          : 'var(--accent-primary)',
                        color: q.isDraft ? 'inherit' : 'var(--accent-primary-fg)',
                      }}
                    >
                      {q.isDraft ? 'Rascunho' : 'Ativa'}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full opacity-80 border"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {formatOrigin(q.originKind)}
                    </span>
                  </div>

                  {/* Enunciado */}
                  <p className="text-sm font-medium leading-relaxed">{q.statement}</p>

                  {/* Alternativas / Gabarito */}
                  {q.options && q.options.length > 0 && (
                    <ul className="space-y-1.5 text-sm">
                      {q.options.map((opt) => {
                        const isCorrect =
                          q.correctOptionId === opt.id ||
                          (Array.isArray(q.correctOptionIds) &&
                            q.correctOptionIds.includes(opt.id));
                        return (
                          <li
                            key={opt.id}
                            className="px-3 py-1.5 rounded-md border flex items-center justify-between gap-2"
                            style={{
                              borderColor: isCorrect
                                ? 'var(--status-success, #16a34a)'
                                : 'var(--border-subtle)',
                              fontWeight: isCorrect ? 600 : 400,
                            }}
                          >
                            <span>
                              <strong>{opt.id})</strong> {opt.text}
                            </span>
                            {isCorrect && (
                              <span
                                className="text-xs font-bold"
                                style={{ color: 'var(--status-success, #16a34a)' }}
                              >
                                Gabarito
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {q.kind === 'true_false' && typeof q.trueFalseValue === 'boolean' && (
                    <p className="text-xs font-semibold">
                      Gabarito:{' '}
                      <span>{q.trueFalseValue ? 'Certo (Verdadeiro)' : 'Errado (Falso)'}</span>
                    </p>
                  )}

                  {q.kind === 'open_ended' && (
                    <div className="text-xs opacity-85">
                      <span className="font-semibold">Questão discursiva</span>
                      {q.expectedKeywords && q.expectedKeywords.length > 0 && (
                        <span> — Palavras-chave: {q.expectedKeywords.join(', ')}</span>
                      )}
                    </div>
                  )}

                  {q.explanation && q.explanation.trim().length > 0 && (
                    <div
                      className="text-xs p-3 rounded-md border opacity-90"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <strong>Explicação:</strong> {q.explanation}
                    </div>
                  )}

                  {q.bibliography && q.bibliography.reference && (
                    <div
                      className="text-xs p-2.5 rounded-md border opacity-85"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <strong>Bibliografia:</strong> {q.bibliography.reference}
                      {q.bibliography.page ? ` (${q.bibliography.page})` : ''}
                    </div>
                  )}

                  {/* Controle Mover para disciplina + Editar + Excluir */}
                  <div
                    className="pt-3 border-t flex flex-wrap items-end justify-between gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex-1 min-w-[200px] max-w-xs space-y-1">
                        <label
                          htmlFor={`kq-move-select-${q.id}`}
                          className="block text-xs font-medium opacity-80"
                        >
                          Mover para disciplina
                        </label>
                        <select
                          id={`kq-move-select-${q.id}`}
                          value={selectedTarget}
                          onChange={(e) =>
                            setMoveTargets((prev) => ({
                              ...prev,
                              [q.id]: e.target.value,
                            }))
                          }
                          disabled={isMoving || disciplines.length === 0}
                          className="w-full px-3 py-1.5 rounded-md border text-xs"
                          style={SELECT_STYLE}
                        >
                          {!currentDisciplineId && (
                            <option value="">Selecione uma disciplina...</option>
                          )}
                          {disciplines.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={isMoveDisabled}
                        onClick={() => handleMoveQuestion(q)}
                        className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        {isMoving ? 'Movendo...' : 'Mover'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {q.isDraft && onApproveQuestion && (
                        <button
                          type="button"
                          disabled={reviewingDraftId === q.id}
                          aria-label={`Aprovar rascunho ${q.id}`}
                          onClick={() => handleApproveDraft(q.id)}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--status-success, #16a34a)',
                            color: '#ffffff',
                          }}
                        >
                          {reviewingDraftId === q.id ? 'Aprovando...' : 'Aprovar Rascunho'}
                        </button>
                      )}
                      {q.isDraft && onRejectQuestion && (
                        <button
                          type="button"
                          disabled={reviewingDraftId === q.id}
                          aria-label={`Rejeitar rascunho ${q.id}`}
                          onClick={() => handleRejectDraft(q.id)}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                          style={{
                            borderColor: 'var(--status-danger, #ef4444)',
                            color: 'var(--status-danger, #ef4444)',
                          }}
                        >
                          Rejeitar Rascunho
                        </button>
                      )}
                      {onUpdateQuestion && (
                        <button
                          type="button"
                          aria-label={`Editar questão ${q.id}`}
                          onClick={() =>
                            editingQuestionId === q.id
                              ? cancelEditingQuestion()
                              : startEditingQuestion(q)
                          }
                          className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer"
                          style={{
                            borderColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          {editingQuestionId === q.id ? 'Fechar Edição' : 'Editar'}
                        </button>
                      )}
                      {onDeleteQuestion && (
                        <button
                          type="button"
                          disabled={deletingQuestionId === q.id}
                          aria-label={`Excluir questão ${q.id}`}
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                          style={{
                            borderColor: 'var(--status-danger, #ef4444)',
                            color: 'var(--status-danger, #ef4444)',
                          }}
                        >
                          {deletingQuestionId === q.id ? 'Excluindo...' : 'Excluir'}
                        </button>
                      )}
                    </div>
                  </div>

                  {editingQuestionId === q.id && (
                    <form
                      onSubmit={(e) => handleSaveQuestionEdit(e, q)}
                      aria-label={`Editar questão ${q.id}`}
                      className="p-4 rounded-lg border space-y-3 mt-2"
                      style={{
                        borderColor: 'var(--accent-primary)',
                        backgroundColor: 'var(--bg-elevated)',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold">Editar Questão (v{q.version})</h4>
                        <span className="text-xs opacity-70">ID preservado: {q.id}</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`kq-edit-discipline-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Disciplina
                          </label>
                          <select
                            id={`kq-edit-discipline-${q.id}`}
                            value={editDisciplineId}
                            onChange={(e) => setEditDisciplineId(e.target.value)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs"
                            style={SELECT_STYLE}
                          >
                            <option value="">Sem disciplina</option>
                            {disciplines.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`kq-edit-kind-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Tipo de questão
                          </label>
                          <select
                            id={`kq-edit-kind-${q.id}`}
                            value={editKind}
                            onChange={(e) => setEditKind(e.target.value as CreatableQuestionType)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs"
                            style={SELECT_STYLE}
                          >
                            <option value="single_choice">Escolha única</option>
                            <option value="multiple_choice">Múltipla escolha</option>
                            <option value="true_false">Certo/Errado</option>
                            <option value="open_ended">Discursiva</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`kq-edit-difficulty-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Dificuldade
                          </label>
                          <select
                            id={`kq-edit-difficulty-${q.id}`}
                            value={editDifficulty}
                            onChange={(e) => setEditDifficulty(e.target.value)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs"
                            style={SELECT_STYLE}
                          >
                            <option value="easy">Fácil</option>
                            <option value="medium">Média</option>
                            <option value="hard">Difícil</option>
                            <option value="very_hard">Muito difícil</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`kq-edit-statement-${q.id}`}
                          className="block text-xs font-medium opacity-80"
                        >
                          Enunciado *
                        </label>
                        <textarea
                          id={`kq-edit-statement-${q.id}`}
                          rows={3}
                          value={editStatement}
                          onChange={(e) => setEditStatement(e.target.value)}
                          disabled={isSavingEdit}
                          className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        />
                      </div>

                      {(editKind === 'single_choice' || editKind === 'multiple_choice') && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {OPTION_KEYS.map((key) => (
                              <div key={key} className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`kq-edit-opt-${q.id}-${key}`}
                                    className="block text-xs font-medium opacity-80"
                                  >
                                    Alternativa {key}
                                  </label>
                                  <label className="inline-flex items-center gap-1 text-[11px] opacity-75 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editPinnedOptions[key])}
                                      onChange={(e) =>
                                        setEditPinnedOptions((prev) => ({
                                          ...prev,
                                          [key]: e.target.checked,
                                        }))
                                      }
                                      disabled={isSavingEdit}
                                    />
                                    <span>Fixar</span>
                                  </label>
                                </div>
                                <input
                                  id={`kq-edit-opt-${q.id}-${key}`}
                                  type="text"
                                  value={editOptionTexts[key] ?? ''}
                                  onChange={(e) =>
                                    setEditOptionTexts((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  disabled={isSavingEdit}
                                  className="w-full px-3 py-1.5 rounded-md border text-xs bg-transparent"
                                  style={{ borderColor: 'var(--border-subtle)' }}
                                />
                              </div>
                            ))}
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs opacity-85 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editShuffleLocked}
                              onChange={(e) => setEditShuffleLocked(e.target.checked)}
                              disabled={isSavingEdit}
                            />
                            <span>Manter ordem fixa das alternativas</span>
                          </label>

                          {editKind === 'single_choice' ? (
                            <div className="max-w-xs space-y-1">
                              <label
                                htmlFor={`kq-edit-correct-${q.id}`}
                                className="block text-xs font-medium opacity-80"
                              >
                                Alternativa correta
                              </label>
                              <select
                                id={`kq-edit-correct-${q.id}`}
                                value={editCorrectOptionId}
                                onChange={(e) => setEditCorrectOptionId(e.target.value)}
                                disabled={isSavingEdit}
                                className="w-full px-3 py-1.5 rounded-md border text-xs"
                                style={SELECT_STYLE}
                              >
                                {OPTION_KEYS.map((key) => (
                                  <option key={key} value={key}>
                                    Alternativa {key}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <fieldset className="space-y-1">
                              <legend className="text-xs font-medium opacity-80">
                                Alternativas corretas
                              </legend>
                              <div className="flex flex-wrap gap-3">
                                {OPTION_KEYS.map((key) => (
                                  <label
                                    key={key}
                                    className="inline-flex items-center gap-1 text-xs cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={editCorrectOptionIds.includes(key)}
                                      onChange={() =>
                                        setEditCorrectOptionIds((prev) =>
                                          prev.includes(key)
                                            ? prev.filter((id) => id !== key)
                                            : [...prev, key]
                                        )
                                      }
                                      disabled={isSavingEdit}
                                    />
                                    <span>Alternativa {key}</span>
                                  </label>
                                ))}
                              </div>
                            </fieldset>
                          )}
                        </div>
                      )}

                      {editKind === 'true_false' && (
                        <div className="max-w-xs space-y-1">
                          <label
                            htmlFor={`kq-edit-tf-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Gabarito (Certo / Errado)
                          </label>
                          <select
                            id={`kq-edit-tf-${q.id}`}
                            value={editTrueFalseValue ? 'true' : 'false'}
                            onChange={(e) => setEditTrueFalseValue(e.target.value === 'true')}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs"
                            style={SELECT_STYLE}
                          >
                            <option value="true">Certo (Verdadeiro)</option>
                            <option value="false">Errado (Falso)</option>
                          </select>
                        </div>
                      )}

                      {editKind === 'open_ended' && (
                        <div className="space-y-1">
                          <label
                            htmlFor={`kq-edit-ref-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Resposta de referência *
                          </label>
                          <textarea
                            id={`kq-edit-ref-${q.id}`}
                            rows={2}
                            value={editReferenceAnswer}
                            onChange={(e) => setEditReferenceAnswer(e.target.value)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs bg-transparent"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <label
                          htmlFor={`kq-edit-explanation-${q.id}`}
                          className="block text-xs font-medium opacity-80"
                        >
                          Explicação / Gabarito comentado
                        </label>
                        <textarea
                          id={`kq-edit-explanation-${q.id}`}
                          rows={2}
                          value={editExplanation}
                          onChange={(e) => setEditExplanation(e.target.value)}
                          disabled={isSavingEdit}
                          className="w-full px-3 py-1.5 rounded-md border text-xs bg-transparent"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <div className="md:col-span-2 space-y-1">
                          <label
                            htmlFor={`kq-edit-bib-ref-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Referência bibliográfica
                          </label>
                          <input
                            id={`kq-edit-bib-ref-${q.id}`}
                            type="text"
                            value={editBibliographyReference}
                            onChange={(e) => setEditBibliographyReference(e.target.value)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs bg-transparent"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor={`kq-edit-bib-page-${q.id}`}
                            className="block text-xs font-medium opacity-80"
                          >
                            Página
                          </label>
                          <input
                            id={`kq-edit-bib-page-${q.id}`}
                            type="text"
                            value={editBibliographyPage}
                            onChange={(e) => setEditBibliographyPage(e.target.value)}
                            disabled={isSavingEdit}
                            className="w-full px-3 py-1.5 rounded-md border text-xs bg-transparent"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          />
                        </div>
                      </div>

                      {editError && (
                        <p
                          role="alert"
                          className="text-xs px-3 py-1.5 rounded-md border"
                          style={{
                            borderColor: 'var(--status-danger, #ef4444)',
                            color: 'var(--status-danger, #ef4444)',
                          }}
                        >
                          {editError}
                        </p>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={cancelEditingQuestion}
                          disabled={isSavingEdit}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingEdit}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary-fg)',
                          }}
                        >
                          {isSavingEdit ? 'Salvando...' : 'Salvar Alterações'}
                        </button>
                      </div>
                    </form>
                  )}

                  {feedback && (
                    <p
                      role={feedback.type === 'error' ? 'alert' : 'status'}
                      className="text-xs"
                      style={{
                        color:
                          feedback.type === 'error'
                            ? 'var(--status-danger, #ef4444)'
                            : 'var(--status-success, #16a34a)',
                      }}
                    >
                      {feedback.message}
                    </p>
                  )}
                </article>
              );
            })}

            {/* Controles de paginação do Banco de Questões (Issue #49) */}
            <nav
              aria-label="Paginação de questões"
              className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t text-xs"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="opacity-80">
                  Exibindo {paginatedQuestions.startItem}–{paginatedQuestions.endItem} de{' '}
                  {paginatedQuestions.totalItems}
                </span>
                <label
                  htmlFor="kq-questions-page-size"
                  className="inline-flex items-center gap-1.5 opacity-85"
                >
                  <span>Por página:</span>
                  <select
                    id="kq-questions-page-size"
                    value={questionsPagination.pageSize}
                    onChange={(e) =>
                      dispatchQuestionsPagination({
                        type: 'SET_PAGE_SIZE',
                        pageSize: Number(e.target.value),
                      })
                    }
                    className="px-2 py-1 rounded-md border text-xs"
                    style={SELECT_STYLE}
                  >
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-medium">
                  Página {paginatedQuestions.currentPage} de {paginatedQuestions.totalPages}
                </span>
                <button
                  type="button"
                  disabled={!paginatedQuestions.hasPrevious}
                  onClick={() => dispatchQuestionsPagination({ type: 'PREV_PAGE' })}
                  className="px-3 py-1.5 rounded-md border font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={!paginatedQuestions.hasNext}
                  onClick={() =>
                    dispatchQuestionsPagination({
                      type: 'NEXT_PAGE',
                      totalPages: paginatedQuestions.totalPages,
                    })
                  }
                  className="px-3 py-1.5 rounded-md border font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  Próxima
                </button>
              </div>
            </nav>
          </div>
        )}
      </section>
    </div>
  );
}
