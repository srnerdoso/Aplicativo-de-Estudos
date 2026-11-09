import React from 'react';

export type SemanticStatusKind =
  | 'correct'
  | 'incorrect'
  | 'critical_weak_point'
  | 'moderate_weak_point'
  | 'in_recovery'
  | 'recovered'
  | 'staged_draft'
  | 'anti_spoiler_active';

export interface SemanticStatusDescriptor {
  readonly kind: SemanticStatusKind;
  readonly label: string;
  readonly iconName: string;
  readonly colorToken: string;
  readonly description: string;
}

const DESCRIPTORS: Record<SemanticStatusKind, SemanticStatusDescriptor> = {
  correct: {
    kind: 'correct',
    label: 'Correta',
    iconName: 'check-circle',
    colorToken: 'status-success',
    description: 'Questão respondida com precisão e acerto.',
  },
  incorrect: {
    kind: 'incorrect',
    label: 'Incorreta',
    iconName: 'x-circle',
    colorToken: 'status-danger',
    description: 'Questão respondida incorretamente.',
  },
  critical_weak_point: {
    kind: 'critical_weak_point',
    label: 'Ponto Fraco Crítico',
    iconName: 'warning-octagon',
    colorToken: 'status-danger',
    description: 'Tópico com severidade analítica crítica (>= 70%). Requer recuperação imediata.',
  },
  moderate_weak_point: {
    kind: 'moderate_weak_point',
    label: 'Ponto de Atenção',
    iconName: 'warning-triangle',
    colorToken: 'status-warning',
    description: 'Tópico com severidade analítica moderada (40% a 69%).',
  },
  in_recovery: {
    kind: 'in_recovery',
    label: 'Em Recuperação',
    iconName: 'trend-up',
    colorToken: 'status-warning',
    description: 'Ponto fraco em processo ativo de simulados de recuperação.',
  },
  recovered: {
    kind: 'recovered',
    label: 'Dominado',
    iconName: 'check-circle',
    colorToken: 'status-success',
    description: 'Ponto fraco superado com 3+ acertos consecutivos.',
  },
  staged_draft: {
    kind: 'staged_draft',
    label: 'Rascunho IA (Staging)',
    iconName: 'sparkle',
    colorToken: 'status-warning',
    description: 'Operação estrutural proposta por IA retida em quarentena para aprovação humana.',
  },
  anti_spoiler_active: {
    kind: 'anti_spoiler_active',
    label: 'Proteção Anti-Spoiler Ativa',
    iconName: 'shield-check',
    colorToken: 'accent-primary',
    description: 'Gabarito e resoluções protegidos contra revelação durante simulado ativo.',
  },
};

/**
 * Pure function returning the frozen descriptor for a semantic status kind.
 */
export function getSemanticStatusDescriptor(kind: SemanticStatusKind): SemanticStatusDescriptor {
  const descriptor = DESCRIPTORS[kind];
  if (!descriptor) {
    throw new Error(`Unknown semantic status kind: ${kind}`);
  }
  return descriptor;
}

export interface SemanticStatusBadgeProps {
  readonly kind: SemanticStatusKind;
  readonly className?: string;
}

function renderSvgIcon(iconName: string): React.ReactElement {
  switch (iconName) {
    case 'check-circle':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 18a8 8 0 100-16 8 8 0 000 16z" />
          <path d="M7 10l2 2 4-4" />
        </svg>
      );
    case 'x-circle':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 18a8 8 0 100-16 8 8 0 000 16z" />
          <path d="M13 7l-6 6" />
          <path d="M7 7l6 6" />
        </svg>
      );
    case 'warning-octagon':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    case 'warning-triangle':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'trend-up':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z" />
        </svg>
      );
    case 'shield-check':
    default:
      return (
        <svg
          aria-hidden="true"
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
  }
}

/**
 * Accessible Semantic Status Badge enforcing Triple Semantic Coding
 * (Color + SVG Vector Icon + Text Label, Zero structural emojis).
 */
export const SemanticStatusBadge: React.FC<SemanticStatusBadgeProps> = ({
  kind,
  className = '',
}) => {
  const descriptor = getSemanticStatusDescriptor(kind);

  return (
    <span
      role="status"
      title={descriptor.description}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${className}`}
      style={{
        color: `var(--${descriptor.colorToken})`,
        borderColor: `var(--${descriptor.colorToken})`,
        backgroundColor: `color-mix(in srgb, var(--${descriptor.colorToken}) 12%, transparent)`,
      }}
    >
      {renderSvgIcon(descriptor.iconName)}
      <span>{descriptor.label}</span>
    </span>
  );
};
