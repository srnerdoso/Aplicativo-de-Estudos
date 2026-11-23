import { FormEvent, useMemo, useState } from 'react';
import { DisciplineDto } from '../../application/knowledge/KnowledgeApplicationService';
import {
  QuestionCreationInput,
  QuestionDto,
} from '../../application/question/QuestionApplicationService';
import { QuestionOriginKind } from '../../domain/question/Question';
import { QuestionType } from '../../domain/question/QuestionSnapshot';

export const UNASSIGNED_DISCIPLINE_FILTER = '__unassigned__';

export interface KnowledgeQuestionsPanelProps {
  disciplines: ReadonlyArray<DisciplineDto>;
  questions: ReadonlyArray<QuestionDto>;
  selectedDisciplineId: string | null;
  onSelectDiscipline: (disciplineId: string | null) => void;
  onCreateDiscipline: (id: string, name: string) => Promise<void>;
  onDeleteDiscipline?: (disciplineId: string) => Promise<void>;
  onCreateQuestion: (input: QuestionCreationInput) => Promise<QuestionDto>;
  onUpdateQuestion?: (
    questionId: string,
    updates: Partial<QuestionCreationInput>
  ) => Promise<QuestionDto>;
  onDeleteQuestion?: (questionId: string) => Promise<void>;
  onMoveQuestionToDiscipline: (
    questionId: string,
    targetDisciplineId: string
  ) => Promise<QuestionDto>;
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
  questions,
  selectedDisciplineId,
  onSelectDiscipline,
  onCreateDiscipline,
  onDeleteDiscipline,
  onCreateQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onMoveQuestionToDiscipline,
}: KnowledgeQuestionsPanelProps) {
  // Section 1 — Disciplines state
  const [newDisciplineName, setNewDisciplineName] = useState('');
  const [isCreatingDiscipline, setIsCreatingDiscipline] = useState(false);
  const [disciplineError, setDisciplineError] = useState<string | null>(null);
  const [disciplineSuccess, setDisciplineSuccess] = useState<string | null>(null);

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
  const [isCreatingQuestion, setIsCreatingQuestion] = useState(false);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [questionSuccess, setQuestionSuccess] = useState<string | null>(null);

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
    const baseInput: QuestionCreationInput = {
      difficulty,
      kind: questionKind,
      statement: trimmedStatement,
      explanation: explanation.trim(),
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

    const updates: Partial<QuestionCreationInput> = {
      statement: trimmedStatement,
      kind: editKind,
      difficulty: editDifficulty,
      explanation: editExplanation.trim(),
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

  const handleDeleteDiscipline = async (disciplineId: string, disciplineName: string) => {
    if (!onDeleteDiscipline) return;
    setDisciplineError(null);
    setDisciplineSuccess(null);
    setDeletingDisciplineId(disciplineId);
    try {
      await onDeleteDiscipline(disciplineId);
      if (selectedDisciplineId === disciplineId) {
        onSelectDiscipline(null);
      }
      setDisciplineSuccess(`Disciplina "${disciplineName}" movida para a lixeira.`);
    } catch (err) {
      setDisciplineError(err instanceof Error ? err.message : 'Erro ao excluir disciplina.');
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
            return (
              <div key={d.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectDiscipline(d.id)}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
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
                {onDeleteDiscipline && (
                  <button
                    type="button"
                    disabled={isDeleting}
                    aria-label={`Excluir disciplina ${d.name}`}
                    onClick={() => handleDeleteDiscipline(d.id, d.name)}
                    className="px-2 py-1 rounded-full text-[11px] font-semibold border cursor-pointer disabled:opacity-50"
                    style={{
                      borderColor: 'var(--status-danger, #ef4444)',
                      color: 'var(--status-danger, #ef4444)',
                    }}
                  >
                    {isDeleting ? '...' : 'Excluir'}
                  </button>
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
            {filteredQuestions.map((q) => {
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

                    <div className="flex items-center gap-2">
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
          </div>
        )}
      </section>
    </div>
  );
}
