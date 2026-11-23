import { FormEvent, useState } from 'react';
import { DisciplineDto } from '../../application/knowledge/KnowledgeApplicationService';
import { QuestionDto } from '../../application/question/QuestionApplicationService';
import { AttemptDto } from '../../application/simulation/AttemptApplicationService';
import { SimulationDto } from '../../application/simulation/SimulationApplicationService';
import { KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { CorrectionTiming } from '../../domain/simulation/Simulation';
import {
  CreateSimulationStoreInput,
  UpdateSimulationStoreInput,
} from '../stores/createCoreStudyStore';

export interface SimulationsPanelProps {
  readonly simulations: ReadonlyArray<SimulationDto>;
  readonly activeAttempt: AttemptDto | null;
  readonly activeAttempts: ReadonlyArray<AttemptDto>;
  readonly disciplines: ReadonlyArray<DisciplineDto>;
  readonly questions: ReadonlyArray<QuestionDto>;
  readonly onCreateSimulation: (input: CreateSimulationStoreInput) => Promise<SimulationDto>;
  readonly onUpdateSimulation?: (
    simulationId: string,
    input: UpdateSimulationStoreInput
  ) => Promise<SimulationDto>;
  readonly onDeleteSimulation?: (simulationId: string) => Promise<void>;
  readonly onStartAttempt: (simulationId: string) => Promise<void>;
  readonly onSwitchAttempt: (attemptId: string) => Promise<void>;
  readonly initialStartingSimulationId?: string | null;
  readonly initialStartAttemptError?: string | null;
  readonly initialEditingSimulationId?: string | null;
}

export async function executeStartSimulationAttempt(
  simulationId: string,
  currentStartingSimulationId: string | null,
  onStartAttempt: (simulationId: string) => Promise<void>,
  callbacks: {
    readonly setStartingSimulationId: (id: string | null) => void;
    readonly setStartAttemptError: (message: string | null) => void;
  }
): Promise<void> {
  if (currentStartingSimulationId !== null) {
    return;
  }
  callbacks.setStartingSimulationId(simulationId);
  callbacks.setStartAttemptError(null);
  try {
    await onStartAttempt(simulationId);
  } catch (err: any) {
    callbacks.setStartAttemptError(
      err?.message || 'Não foi possível iniciar a tentativa do simulado.'
    );
  } finally {
    callbacks.setStartingSimulationId(null);
  }
}

function countAnswered(attempt: AttemptDto): number {
  let count = 0;
  if (attempt.responses instanceof Map) {
    for (const resp of attempt.responses.values()) {
      if (resp.submittedAnswer !== null && resp.submittedAnswer !== undefined) {
        count++;
      }
    }
  } else if (attempt.responses && typeof attempt.responses === 'object') {
    for (const resp of Object.values(attempt.responses as Record<string, any>)) {
      if (resp?.submittedAnswer !== null && resp?.submittedAnswer !== undefined) {
        count++;
      }
    }
  }
  return count;
}

export function SimulationsPanel({
  simulations,
  activeAttempt,
  activeAttempts,
  disciplines,
  questions,
  onCreateSimulation,
  onUpdateSimulation,
  onDeleteSimulation,
  onStartAttempt,
  onSwitchAttempt,
  initialStartingSimulationId = null,
  initialStartAttemptError = null,
  initialEditingSimulationId = null,
}: SimulationsPanelProps) {
  const initialEditingSim = initialEditingSimulationId
    ? simulations.find((s) => s.id === initialEditingSimulationId) ?? null
    : null;

  const [editingSimulationId, setEditingSimulationId] = useState<string | null>(
    initialEditingSim ? initialEditingSim.id : null
  );
  const [title, setTitle] = useState(initialEditingSim?.title ?? '');
  const [mode, setMode] = useState<'criteria' | 'manual'>(
    initialEditingSim ? (initialEditingSim.mode === 'manual' ? 'manual' : 'criteria') : 'criteria'
  );
  const [correctionTiming, setCorrectionTiming] = useState<CorrectionTiming>(
    initialEditingSim?.correctionTiming ?? 'on_finish'
  );
  const [requestedCount, setRequestedCount] = useState<number>(
    initialEditingSim?.criteria?.requestedCount ??
      (initialEditingSim ? Math.max(1, initialEditingSim.questionIds.length) : 5)
  );
  const [selectedDisciplineId, setSelectedDisciplineId] = useState<string>(
    initialEditingSim?.criteria?.nodeRefs?.[0]?.disciplineId ?? ''
  );
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>(
    initialEditingSim && initialEditingSim.mode === 'manual'
      ? [...initialEditingSim.questionIds]
      : []
  );
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<string>(
    initialEditingSim?.timeLimitSeconds
      ? String(Math.max(1, Math.round(initialEditingSim.timeLimitSeconds / 60)))
      : ''
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [startingSimulationId, setStartingSimulationId] = useState<string | null>(
    initialStartingSimulationId
  );
  const [startAttemptError, setStartAttemptError] = useState<string | null>(
    initialStartAttemptError
  );

  const isEditing = editingSimulationId !== null;

  const resetForm = () => {
    setEditingSimulationId(null);
    setTitle('');
    setMode('criteria');
    setCorrectionTiming('on_finish');
    setRequestedCount(5);
    setSelectedDisciplineId('');
    setSelectedQuestionIds([]);
    setTimeLimitMinutes('');
  };

  const handleStartEdit = (sim: SimulationDto) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setEditingSimulationId(sim.id);
    setTitle(sim.title);
    setMode(sim.mode === 'manual' ? 'manual' : 'criteria');
    setCorrectionTiming(sim.correctionTiming);
    setRequestedCount(sim.criteria?.requestedCount ?? Math.max(1, sim.questionIds.length));
    setSelectedDisciplineId(sim.criteria?.nodeRefs?.[0]?.disciplineId ?? '');
    setSelectedQuestionIds(sim.mode === 'manual' ? [...sim.questionIds] : []);
    setTimeLimitMinutes(
      sim.timeLimitSeconds ? String(Math.max(1, Math.round(sim.timeLimitSeconds / 60))) : ''
    );
  };

  const handleCancelEdit = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    resetForm();
  };

  const handleStartAttempt = async (simulationId: string) => {
    await executeStartSimulationAttempt(simulationId, startingSimulationId, onStartAttempt, {
      setStartingSimulationId,
      setStartAttemptError,
    });
  };

  const toggleQuestionId = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('Informe um título para o simulado (1 a 100 caracteres).');
      return;
    }

    const parsedMinutes = timeLimitMinutes.trim()
      ? Number.parseInt(timeLimitMinutes, 10)
      : null;
    if (parsedMinutes !== null && (Number.isNaN(parsedMinutes) || parsedMinutes <= 0)) {
      setErrorMessage('O tempo limite deve ser maior que zero minutos.');
      return;
    }

    setIsSubmitting(true);
    try {
      const timeLimitSeconds = parsedMinutes !== null ? parsedMinutes * 60 : null;
      if (isEditing && editingSimulationId && onUpdateSimulation) {
        if (mode === 'manual') {
          const updated = await onUpdateSimulation(editingSimulationId, {
            title: trimmedTitle,
            mode: 'manual',
            questionIds: selectedQuestionIds,
            criteria: null,
            correctionTiming,
            timeLimitSeconds,
          });
          setSuccessMessage(
            `Simulado "${updated.title}" atualizado com ${updated.questionIds.length} questão(ões).`
          );
        } else {
          const nodeRefs = selectedDisciplineId
            ? [KnowledgeNodeRef.forDiscipline(selectedDisciplineId)]
            : [];
          const updated = await onUpdateSimulation(editingSimulationId, {
            title: trimmedTitle,
            mode: 'criteria',
            criteria: {
              nodeRefs,
              requestedCount: Math.max(1, requestedCount),
            },
            correctionTiming,
            timeLimitSeconds,
          });
          setSuccessMessage(
            `Simulado "${updated.title}" atualizado por critérios (${updated.questionIds.length} questão(ões)).`
          );
        }
        resetForm();
      } else if (mode === 'manual') {
        const created = await onCreateSimulation({
          title: trimmedTitle,
          mode: 'manual',
          questionIds: selectedQuestionIds,
          correctionTiming,
          timeLimitSeconds,
        });
        setSuccessMessage(`Simulado "${created.title}" criado com ${created.questionIds.length} questão(ões).`);
        setSelectedQuestionIds([]);
        setTitle('');
        setTimeLimitMinutes('');
      } else {
        const nodeRefs = selectedDisciplineId
          ? [KnowledgeNodeRef.forDiscipline(selectedDisciplineId)]
          : [];
        const created = await onCreateSimulation({
          title: trimmedTitle,
          mode: 'criteria',
          criteria: {
            nodeRefs,
            requestedCount: Math.max(1, requestedCount),
          },
          correctionTiming,
          timeLimitSeconds,
        });
        setSuccessMessage(`Simulado "${created.title}" criado por critérios (${created.questionIds.length} questão(ões)).`);
        setTitle('');
        setTimeLimitMinutes('');
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          (isEditing ? 'Não foi possível atualizar o simulado.' : 'Não foi possível criar o simulado.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const resolveSimulationTitle = (simulationId: string) => {
    const sim = simulations.find((s) => s.id === simulationId);
    return sim?.title || `Simulado #${simulationId}`;
  };

  return (
    <div className="space-y-6">
      {/* Simultaneous Active / Paused Attempts Switcher */}
      {activeAttempts.length > 0 && (
        <div
          aria-label="Tentativas simultâneas em andamento e pausadas"
          className="p-4 rounded-xl border space-y-3"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Tentativas Simultâneas ({activeAttempts.length})
            </h3>
            <span className="text-xs opacity-70">
              Alterne entre tentativas sem perder respostas
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activeAttempts.map((att) => {
              const isCurrent = activeAttempt?.id === att.id;
              const answered = countAnswered(att);
              return (
                <div
                  key={att.id}
                  className="p-3 rounded-lg border flex items-center justify-between gap-3"
                  style={{
                    borderColor: isCurrent ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {resolveSimulationTitle(att.simulationId)}
                    </p>
                    <p className="text-xs opacity-75">
                      {answered}/{att.totalQuestions} respondidas ·{' '}
                      <span className="uppercase font-semibold">
                        {att.status === 'in_progress' ? 'Em andamento' : 'Pausado'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchAttempt(att.id)}
                    disabled={isCurrent && att.status === 'in_progress'}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-default"
                    style={{
                      backgroundColor:
                        isCurrent && att.status === 'in_progress'
                          ? 'var(--accent-primary)'
                          : 'transparent',
                      color:
                        isCurrent && att.status === 'in_progress'
                          ? 'var(--accent-primary-fg)'
                          : 'inherit',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {isCurrent && att.status === 'in_progress'
                      ? 'Em foco'
                      : att.status === 'paused'
                      ? 'Retomar'
                      : 'Alternar'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Simulation Form + Available Simulations List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleCreateSubmit}
          aria-label={isEditing ? 'Editar simulado' : 'Criar novo simulado'}
          className="p-4 rounded-xl border space-y-3"
          style={{
            borderColor: isEditing ? 'var(--accent-primary)' : 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {isEditing ? 'Editar Simulado' : 'Criar Novo Simulado'}
            </h3>
            {isEditing && (
              <span
                className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--accent-primary)',
                }}
              >
                Modo edição
              </span>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="sim-title-input" className="block text-xs font-medium opacity-80">
              Título do simulado
            </label>
            <input
              id="sim-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Simulado Direito Administrativo"
              maxLength={100}
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="sim-mode-select" className="block text-xs font-medium opacity-80">
                Modo de seleção
              </label>
              <select
                id="sim-mode-select"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'criteria' | 'manual')}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <option value="criteria">Por Critérios (automático)</option>
                <option value="manual">Manual (escolher questões)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="sim-correction-select" className="block text-xs font-medium opacity-80">
                Momento da correção
              </label>
              <select
                id="sim-correction-select"
                value={correctionTiming}
                onChange={(e) => setCorrectionTiming(e.target.value as CorrectionTiming)}
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <option value="on_finish">Ao finalizar a prova</option>
                <option value="after_each_question">Após cada questão</option>
              </select>
            </div>
          </div>

          {mode === 'criteria' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="sim-count-input" className="block text-xs font-medium opacity-80">
                  Quantidade de questões
                </label>
                <input
                  id="sim-count-input"
                  type="number"
                  min={1}
                  value={requestedCount}
                  onChange={(e) => setRequestedCount(Number.parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="sim-discipline-select" className="block text-xs font-medium opacity-80">
                  Disciplina (opcional)
                </label>
                <select
                  id="sim-discipline-select"
                  value={selectedDisciplineId}
                  onChange={(e) => setSelectedDisciplineId(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border text-sm"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <option value="">Todas as disciplinas</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium opacity-80">
                Selecionar questões ({selectedQuestionIds.length} selecionadas)
              </span>
              {questions.length === 0 ? (
                <p className="text-xs opacity-60">
                  Nenhuma questão disponível no banco. Cadastre questões primeiro.
                </p>
              ) : (
                <div
                  className="max-h-36 overflow-y-auto rounded-md border divide-y"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {questions.map((q) => {
                    const checked = selectedQuestionIds.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className="flex items-start gap-2 p-2 text-xs cursor-pointer hover:bg-slate-500/5"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleQuestionId(q.id)}
                          className="mt-0.5"
                        />
                        <span className="line-clamp-2">{q.statement}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="sim-timelimit-input" className="block text-xs font-medium opacity-80">
              Tempo limite em minutos (opcional)
            </label>
            <input
              id="sim-timelimit-input"
              type="number"
              min={1}
              value={timeLimitMinutes}
              onChange={(e) => setTimeLimitMinutes(e.target.value)}
              placeholder="Sem limite"
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          {errorMessage && (
            <p role="alert" className="text-xs text-red-500 font-medium">
              {errorMessage}
            </p>
          )}
          {successMessage && (
            <p role="status" className="text-xs font-medium" style={{ color: 'var(--accent-primary)' }}>
              {successMessage}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-primary-fg)' }}
            >
              {isSubmitting
                ? isEditing
                  ? 'Salvando...'
                  : 'Criando...'
                : isEditing
                ? 'Salvar Alterações'
                : 'Criar Simulado'}
            </button>
            {isEditing && (
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={isSubmitting}
                className="px-3 py-2 rounded-md text-sm font-semibold border cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Cancelar
              </button>
            )}
          </div>
        </form>

        {/* Available Simulations List */}
        <div
          className="p-4 rounded-xl border space-y-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Simulados Disponíveis ({simulations.length})</h3>
          </div>

          {startAttemptError && (
            <p role="alert" className="text-xs text-red-500 font-medium">
              {startAttemptError}
            </p>
          )}

          {simulations.length === 0 ? (
            <p className="text-xs opacity-65">
              Nenhum simulado criado ainda. Use o formulário ao lado para criar seu primeiro simulado.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {simulations.map((sim) => {
                const isStarting = startingSimulationId === sim.id;
                return (
                  <li key={sim.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{sim.title}</p>
                      <p className="text-xs opacity-70">
                        Modo: {sim.mode} · {sim.questionIds.length} questão(ões) ·{' '}
                        {sim.correctionTiming === 'after_each_question'
                          ? 'Correção imediata'
                          : 'Correção ao finalizar'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={startingSimulationId !== null}
                        onClick={() => handleStartAttempt(sim.id)}
                        className="px-3 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap cursor-pointer hover:bg-slate-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {isStarting ? 'Iniciando...' : 'Iniciar Tentativa'}
                      </button>
                      {onUpdateSimulation && (
                        <button
                          type="button"
                          aria-label={`Editar simulado ${sim.title}`}
                          onClick={() => handleStartEdit(sim)}
                          className="px-2.5 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap cursor-pointer hover:bg-slate-500/10"
                          style={{
                            borderColor:
                              editingSimulationId === sim.id
                                ? 'var(--accent-primary)'
                                : 'var(--border-subtle)',
                            color:
                              editingSimulationId === sim.id ? 'var(--accent-primary)' : 'inherit',
                          }}
                        >
                          Editar
                        </button>
                      )}
                      {onDeleteSimulation && (
                        <button
                          type="button"
                          aria-label={`Excluir simulado ${sim.title}`}
                          onClick={() => onDeleteSimulation(sim.id)}
                          className="px-2.5 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap cursor-pointer"
                          style={{
                            borderColor: 'var(--status-danger, #ef4444)',
                            color: 'var(--status-danger, #ef4444)',
                          }}
                        >
                          Excluir
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
