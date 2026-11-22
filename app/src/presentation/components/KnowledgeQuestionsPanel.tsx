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
  onCreateQuestion: (input: QuestionCreationInput) => Promise<QuestionDto>;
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
  onCreateQuestion,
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

  // Section 3 — Search & Move state (UC-08 / UC-09)
  const [searchQuery, setSearchQuery] = useState('');
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const [movingQuestionId, setMovingQuestionId] = useState<string | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<
    Record<string, { type: 'success' | 'error'; message: string }>
  >({});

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
            return (
              <button
                key={d.id}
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

                  {/* Controle Mover para disciplina */}
                  <div
                    className="pt-3 border-t flex flex-wrap items-end gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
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
