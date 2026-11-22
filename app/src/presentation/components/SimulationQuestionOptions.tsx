import React from 'react';
import { QuestionResponseDto } from '../../application/simulation/AttemptApplicationService';
import { QuestionSnapshot } from '../../domain/question/QuestionSnapshot';
import { orderOptionsByIds } from '../../domain/question/OptionShuffler';
import { SubmittedAnswer } from '../../domain/simulation/QuestionResponse';
import { CorrectionTiming } from '../../domain/simulation/Simulation';
import { SemanticStatusBadge } from '../design-system/SemanticStatusBadge';

export function formatOptionDisplayLetter(index: number): string {
  if (index >= 0 && index < 26) {
    return String.fromCharCode(65 + index);
  }
  return String(index + 1);
}

export interface SimulationQuestionOptionsProps {
  readonly snapshot: QuestionSnapshot;
  readonly response: QuestionResponseDto | null;
  readonly correctionTiming?: CorrectionTiming;
  readonly disabled?: boolean;
  readonly onSubmitAnswer: (answer: SubmittedAnswer) => void | Promise<void>;
}

const SelectedIndicator: React.FC = () => (
  <span
    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold shrink-0"
    style={{
      backgroundColor: 'var(--accent-primary)',
      color: 'var(--accent-primary-fg)',
    }}
  >
    <svg
      aria-hidden="true"
      className="w-3.5 h-3.5 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4.5 10.5l3.5 3.5 7.5-7.5" />
    </svg>
    <span>Selecionada</span>
  </span>
);

export const SimulationQuestionOptions: React.FC<SimulationQuestionOptionsProps> = ({
  snapshot,
  response,
  correctionTiming,
  disabled = false,
  onSubmitAnswer,
}) => {
  const effectiveTiming: CorrectionTiming = correctionTiming ?? 'on_finish';
  const submitted = response?.submittedAnswer ?? null;
  const showImmediateFeedback =
    effectiveTiming === 'after_each_question' &&
    submitted !== null &&
    response !== null &&
    response.isCorrect !== null &&
    response.isCorrect !== undefined;

  const getOptionStyle = (isSelected: boolean): React.CSSProperties => ({
    borderColor: isSelected ? 'var(--accent-primary)' : 'var(--border-subtle)',
    backgroundColor: isSelected ? 'var(--bg-elevated)' : 'transparent',
    boxShadow: isSelected ? 'inset 0 0 0 1px var(--accent-primary)' : undefined,
  });

  const renderOptions = () => {
    if (snapshot.questionType === 'true_false') {
      const selectedValue = submitted?.kind === 'true_false' ? submitted.value : null;
      const items: ReadonlyArray<{ label: string; value: boolean }> = [
        { label: '[1 / A] Certo (Verdadeiro)', value: true },
        { label: '[2 / B] Errado (Falso)', value: false },
      ];

      return (
        <div
          role="radiogroup"
          aria-label="Alternativas Verdadeiro ou Falso"
          className="flex flex-wrap gap-3"
        >
          {items.map((item) => {
            const isSelected = selectedValue === item.value;
            return (
              <button
                key={String(item.value)}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                onClick={() => onSubmitAnswer({ kind: 'true_false', value: item.value })}
                className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border font-semibold text-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={getOptionStyle(isSelected)}
              >
                <span>{item.label}</span>
                {isSelected && <SelectedIndicator />}
              </button>
            );
          })}
        </div>
      );
    }

    if (snapshot.questionType === 'multiple_choice') {
      const selectedIds =
        submitted?.kind === 'multiple_choice' ? submitted.selectedOptionIds : [];

      const handleToggle = (optionId: string) => {
        const exists = selectedIds.includes(optionId);
        const nextIds = exists
          ? selectedIds.filter((id) => id !== optionId)
          : [...selectedIds, optionId];
        onSubmitAnswer({ kind: 'multiple_choice', selectedOptionIds: nextIds });
      };

      const orderedOptions =
        typeof snapshot.getOrderedOptions === 'function'
          ? snapshot.getOrderedOptions()
          : orderOptionsByIds(snapshot.options ?? [], snapshot.optionOrder);
      return (
        <div
          role="group"
          aria-label="Alternativas de múltipla escolha"
          className="space-y-2"
        >
          {orderedOptions.map((opt, idx) => {
            const isSelected = selectedIds.includes(opt.id);
            const letter = formatOptionDisplayLetter(idx);
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isSelected}
                disabled={disabled}
                onClick={() => handleToggle(opt.id)}
                className="w-full flex items-center justify-between gap-3 text-left p-3 rounded-lg border text-sm font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={getOptionStyle(isSelected)}
              >
                <span>
                  <span className="font-bold mr-2">[{idx + 1} / {letter}]</span>
                  {opt.text}
                </span>
                {isSelected && <SelectedIndicator />}
              </button>
            );
          })}
        </div>
      );
    }

    const selectedOptionId =
      submitted?.kind === 'single_choice' ? submitted.selectedOptionId : null;
    const orderedOptions =
      typeof snapshot.getOrderedOptions === 'function'
        ? snapshot.getOrderedOptions()
        : orderOptionsByIds(snapshot.options ?? [], snapshot.optionOrder);

    return (
      <div
        role="radiogroup"
        aria-label="Alternativas da questão"
        className="space-y-2"
      >
        {orderedOptions.map((opt, idx) => {
          const isSelected = selectedOptionId === opt.id;
          const letter = formatOptionDisplayLetter(idx);
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() =>
                onSubmitAnswer({ kind: 'single_choice', selectedOptionId: opt.id })
              }
              className="w-full flex items-center justify-between gap-3 text-left p-3 rounded-lg border text-sm font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={getOptionStyle(isSelected)}
            >
              <span>
                <span className="font-bold mr-2">[{idx + 1} / {letter}]</span>
                {opt.text}
              </span>
              {isSelected && <SelectedIndicator />}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {renderOptions()}
      {showImmediateFeedback && (
        <div
          className="p-3 rounded-lg border space-y-2"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-elevated)',
          }}
        >
          <SemanticStatusBadge kind={response.isCorrect ? 'correct' : 'incorrect'} />
          {snapshot.explanation && (
            <p className="text-xs leading-relaxed opacity-90">{snapshot.explanation}</p>
          )}
        </div>
      )}
    </div>
  );
};
