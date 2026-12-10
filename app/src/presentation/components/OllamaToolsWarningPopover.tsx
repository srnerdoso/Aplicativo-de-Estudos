import React, { useEffect, useId, useRef, useState } from 'react';

export interface OllamaToolsWarningPopoverProps {
  readonly modelName?: string;
  readonly compact?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenSettings?: () => void;
}

export function formatOllamaModelOptionLabel(model: {
  readonly displayName: string;
  readonly supportsTools?: boolean | null;
}): string {
  if (model.supportsTools === false) {
    return `${model.displayName} (sem suporte a ferramentas)`;
  }
  return model.displayName;
}

export function resolveWarningPopoverOpenState(state: {
  readonly hovered: boolean;
  readonly focused: boolean;
  readonly pinnedByClick: boolean;
}): boolean {
  return state.hovered || state.focused || state.pinnedByClick;
}

export function shouldCloseWarningPopoverOnKeyDown(key: string): boolean {
  return key === 'Escape';
}

export function shouldCloseWarningPopoverOnOutsideTarget(
  container: { contains: (node: Node | null) => boolean } | null,
  target: Node | null,
): boolean {
  if (!container || !target) return false;
  return !container.contains(target);
}

export const OllamaToolsWarningPopover: React.FC<OllamaToolsWarningPopoverProps> = ({
  modelName,
  compact = false,
  defaultOpen = false,
  onOpenSettings,
}) => {
  const popoverId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinnedByClick, setPinnedByClick] = useState(Boolean(defaultOpen));

  const isOpen = resolveWarningPopoverOpenState({ hovered, focused, pinnedByClick });

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (shouldCloseWarningPopoverOnKeyDown(event.key)) {
        setHovered(false);
        setFocused(false);
        setPinnedByClick(false);
      }
    };

    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      if (shouldCloseWarningPopoverOnOutsideTarget(containerRef.current, event.target as Node | null)) {
        setHovered(false);
        setFocused(false);
        setPinnedByClick(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen]);

  const triggerLabel = compact ? 'Sem suporte a ferramentas' : 'Modelo sem suporte a ferramentas';
  const trimmedModel = modelName?.trim();

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center gap-2"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-describedby={isOpen ? popoverId : undefined}
        onClick={() => setPinnedByClick((prev) => !prev)}
        onFocus={() => setFocused(true)}
        className={`inline-flex items-center gap-1.5 rounded-md border font-medium cursor-pointer transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 ${
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs'
        }`}
        style={{
          color: 'var(--status-warning)',
          borderColor: 'color-mix(in srgb, var(--status-warning) 50%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--status-warning) 12%, var(--bg-surface))',
        }}
      >
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <span>{triggerLabel}</span>
      </button>

      {compact && onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-2 py-1 rounded-md border text-xs font-medium cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          Trocar modelo
        </button>
      )}

      {isOpen && (
        <div
          id={popoverId}
          role="tooltip"
          className={`absolute top-full mt-2 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border p-3 shadow-lg text-xs leading-relaxed space-y-2 ${
            compact ? 'left-0' : 'right-0 sm:left-0'
          }`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            borderColor: 'var(--status-warning)',
          }}
        >
          <p className="font-semibold" style={{ color: 'var(--status-warning)' }}>
            {trimmedModel
              ? `O modelo "${trimmedModel}" não suporta chamadas de ferramentas (tools).`
              : 'O modelo selecionado não suporta chamadas de ferramentas (tools).'}
          </p>
          <p style={{ color: 'var(--text-secondary)' }}>
            Recursos indisponíveis neste modelo: consulta ao banco de questões, análise de desempenho,
            leitura/busca em materiais locais RAG/PDFs e criação de rascunhos em staging (AI-05).
          </p>
          <p style={{ color: 'var(--text-secondary)' }}>
            O Tutor pode gerar respostas genéricas ou risco de alucinação de ações. Para uso completo,
            prefira modelos compatíveis como <span className="font-semibold">qwen2.5</span>,{' '}
            <span className="font-semibold">llama3.1</span> ou{' '}
            <span className="font-semibold">llama3.2</span>.
          </p>
        </div>
      )}
    </div>
  );
};
