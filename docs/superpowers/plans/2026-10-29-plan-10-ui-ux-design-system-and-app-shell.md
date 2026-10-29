# Plan 10: UI/UX Pro Max Design System, Triple-Encoded Tokens, Accessibility AAA & Multi-Platform App Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Design System fundacional guiado pelo **UI/UX Pro Max** e `seguranca-observabilidade-ui.md`: tokens CSS reativos de 3 camadas (`light`, `dark`, `high_contrast` WCAG AAA $\ge 7:1$), escala tipográfica elástica (`85%`–`150%`, `Inter`/`Lexend`/`JetBrains Mono`), codificação semântica tripla (`SemanticStatusBadge`: Cor + Ícone Vetorial SVG + Rótulo Textual), `AppShell` adaptativo (Desktop Sidebar Rail vs. Android Bottom Navigation $\ge 48\text{dp}$) e o `ActiveAttemptBanner` persistente (`RF-127`).

**Architecture:** Combina *Minimalism & Swiss Style* + *Accessible & Ethical* + *Data-Dense Dashboard*. As preferências visuais de `LocalDeviceSettings` (`BC-08`) são projetadas em variáveis CSS no elemento raiz (`document.documentElement`), atualizando tema, escala tipográfica e densidade em tempo real sem recarregamento.

**Tech Stack:** React 19, TypeScript 5.8, Tailwind CSS v4 (`@tailwindcss/vite`), Vitest 5.0.

**Global Constraints:**
- **Acessibilidade WCAG 2.1 AA / 2.2 / AAA:** Nenhum estado de acerto, erro, ponto fraco ou rascunho IA pode depender apenas de cor; todos os indicadores usam Cor + Ícone SVG + Texto (`SemanticStatusBadge`).
- **Zero Emojis Estruturais:** Todos os ícones de interface são vetoriais SVG com `aria-hidden="true"` quando acompanhados de texto visível.
- **Ergonomia Multiplataforma:** Alvos de toque mínimos de $48 \times 48\text{px}$ (`min-h-12 min-w-12`) na navegação mobile/Android e suporte integral a navegação por teclado no Desktop.

---

## File Structure

- **Modify:** `app/vite.config.ts` — Habilitar `@tailwindcss/vite` e ambiente de testes Vitest.
- **Create:** `app/src/presentation/design-system/tokens.css` — Variáveis CSS de 3 camadas (`light`, `dark`, `high_contrast` AAA, `--app-font-scale`, `--app-density-pad`).
- **Create:** `app/src/presentation/design-system/ThemeEngine.ts` — Calculador puro de variáveis CSS e atributos `data-theme` / `data-density` a partir de `AccessibilityPreferences` (`BC-08`).
- **Create:** `app/src/presentation/design-system/SemanticStatusBadge.tsx` — Componente de codificação semântica tripla (`correct`, `incorrect`, `critical_weak_point`, `in_recovery`, `staged_draft`, `anti_spoiler_active`).
- **Create:** `app/src/presentation/shell/ActiveAttemptBanner.tsx` — Banner global persistente (`RF-127`) exibido quando o aluno sai da tela do simulado com uma tentativa `in_progress` ou `paused`.
- **Create:** `app/src/presentation/shell/AppShell.tsx` — Estrutura responsiva com *Sidebar Rail* (Desktop) e *Bottom Navigation Bar* (Android $\ge 48\text{dp}$).
- **Create:** `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts` — Testes unitários do motor de tokens, codificação semântica tripla e `ActiveAttemptBanner`.

---

### Task 1: Reactive 3-Layer CSS Tokens (`light`, `dark`, `high_contrast` AAA) & `ThemeEngine`

**Files:**
- Create: `app/src/presentation/design-system/tokens.css`
- Create: `app/src/presentation/design-system/ThemeEngine.ts`
- Test: `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`

**Interfaces:**
- Consumes: `AccessibilityPreferences` de `app/src/domain/settings/LocalDeviceSettings.ts`.
- Produces: `ThemeEngine.computeRootStyleVariables(prefs)` e `tokens.css`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { ThemeEngine } from '../ThemeEngine';
import { getSemanticStatusDescriptor } from '../SemanticStatusBadge';
import { formatRemainingClock } from '../../shell/ActiveAttemptBanner';

describe('UI/UX Pro Max Design System: ThemeEngine, Triple Semantic Coding & ActiveAttemptBanner', () => {
  it('computes reactive CSS variables for fontScalePercent (85..150), layoutDensity and high_contrast AAA theme', () => {
    const vars = ThemeEngine.computeRootStyleVariables({
      themeMode: 'high_contrast',
      fontScalePercent: 125,
      layoutDensity: 'compact',
      readingFontFamily: 'lexend',
    });

    expect(vars['--app-font-scale']).toBe('1.25');
    expect(vars['--app-density-pad']).toBe('0.5rem');
    expect(vars['--app-font-reading']).toContain('Lexend');
    expect(vars['data-theme']).toBe('high_contrast');
  });

  it('enforces triple semantic coding (color token + vector icon name + accessible text label) for all study states', () => {
    const critical = getSemanticStatusDescriptor('critical_weak_point');
    expect(critical.label).toBe('Ponto Fraco Crítico');
    expect(critical.iconName).toBe('warning-octagon');
    expect(critical.colorToken).toBe('status-danger');

    const spoiler = getSemanticStatusDescriptor('anti_spoiler_active');
    expect(spoiler.label).toBe('Proteção Anti-Spoiler Ativa');
    expect(spoiler.iconName).toBe('shield-check');
  });

  it('formats tabular countdown timer accurately for ActiveAttemptBanner (RF-127)', () => {
    expect(formatRemainingClock(3665)).toBe('01:01:05');
    expect(formatRemainingClock(59)).toBe('00:00:59');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`  
Expected: FAIL com `Cannot find module '../ThemeEngine'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/presentation/design-system/tokens.css`:

```css
@import "tailwindcss";

:root,
[data-theme="light"] {
  --bg-canvas: #f8fafc;
  --bg-surface: #ffffff;
  --bg-elevated: #f1f5f9;
  --text-primary: #0f172a;
  --text-secondary: #334155;
  --border-subtle: #cbd5e1;
  --accent-primary: #2563eb;
  --accent-primary-fg: #ffffff;
  --status-success: #059669;
  --status-warning: #d97706;
  --status-danger: #dc2626;
  --app-font-scale: 1;
  --app-density-pad: 0.75rem;
  --app-density-gap: 1rem;
  --app-font-ui: "Plus Jakarta Sans", "Inter", system-ui, sans-serif;
  --app-font-reading: "Inter", system-ui, sans-serif;
  --app-font-mono: "JetBrains Mono", monospace;
}

[data-theme="dark"] {
  --bg-canvas: #090d16;
  --bg-surface: #111827;
  --bg-elevated: #1e293b;
  --text-primary: #f8fafc;
  --text-secondary: #cbd5e1;
  --border-subtle: #334155;
  --accent-primary: #60a5fa;
  --accent-primary-fg: #090d16;
  --status-success: #34d399;
  --status-warning: #fbbf24;
  --status-danger: #f87171;
}

/* WCAG AAA High-Contrast Mode (>= 7:1 contrast ratio) */
[data-theme="high_contrast"] {
  --bg-canvas: #000000;
  --bg-surface: #0a0a0a;
  --bg-elevated: #171717;
  --text-primary: #ffffff;
  --text-secondary: #f1f5f9;
  --border-subtle: #ffffff;
  --accent-primary: #93c5fd;
  --accent-primary-fg: #000000;
  --status-success: #6ee7b7;
  --status-warning: #fde047;
  --status-danger: #fca5a5;
}

.tabular-clock {
  font-family: var(--app-font-mono);
  font-variant-numeric: tabular-nums;
}
```

Criar `app/src/presentation/design-system/ThemeEngine.ts`:

```typescript
import { AccessibilityPreferences } from '../../domain/settings/LocalDeviceSettings';

const DENSITY_PADDING: Record<AccessibilityPreferences['layoutDensity'], string> = {
  compact: '0.5rem',
  comfortable: '0.75rem',
  spacious: '1.125rem',
};

const DENSITY_GAP: Record<AccessibilityPreferences['layoutDensity'], string> = {
  compact: '0.625rem',
  comfortable: '1rem',
  spacious: '1.5rem',
};

export class ThemeEngine {
  public static computeRootStyleVariables(
    prefs: AccessibilityPreferences,
  ): Record<string, string> {
    const scaleRatio = (prefs.fontScalePercent / 100).toFixed(2).replace(/\.00$/, '');
    const readingFont =
      prefs.readingFontFamily === 'lexend'
        ? '"Lexend", "Atkinson Hyperlegible", sans-serif'
        : '"Inter", system-ui, sans-serif';

    return {
      'data-theme': prefs.themeMode,
      'data-density': prefs.layoutDensity,
      '--app-font-scale': scaleRatio,
      '--app-density-pad': DENSITY_PADDING[prefs.layoutDensity],
      '--app-density-gap': DENSITY_GAP[prefs.layoutDensity],
      '--app-font-reading': readingFont,
    };
  }
}
```

Criar `app/src/presentation/design-system/SemanticStatusBadge.tsx`:

```typescript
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
  readonly iconName:
    | 'check-circle'
    | 'x-circle'
    | 'warning-octagon'
    | 'warning-triangle'
    | 'trend-up'
    | 'sparkle'
    | 'shield-check';
  readonly colorToken: 'status-success' | 'status-warning' | 'status-danger' | 'accent-primary';
}

const DESCRIPTORS: Record<SemanticStatusKind, SemanticStatusDescriptor> = {
  correct: {
    kind: 'correct',
    label: 'Correta',
    iconName: 'check-circle',
    colorToken: 'status-success',
  },
  incorrect: {
    kind: 'incorrect',
    label: 'Incorreta',
    iconName: 'x-circle',
    colorToken: 'status-danger',
  },
  critical_weak_point: {
    kind: 'critical_weak_point',
    label: 'Ponto Fraco Crítico',
    iconName: 'warning-octagon',
    colorToken: 'status-danger',
  },
  moderate_weak_point: {
    kind: 'moderate_weak_point',
    label: 'Ponto de Atenção',
    iconName: 'warning-triangle',
    colorToken: 'status-warning',
  },
  in_recovery: {
    kind: 'in_recovery',
    label: 'Em Recuperação',
    iconName: 'trend-up',
    colorToken: 'status-warning',
  },
  recovered: {
    kind: 'recovered',
    label: 'Dominado',
    iconName: 'check-circle',
    colorToken: 'status-success',
  },
  staged_draft: {
    kind: 'staged_draft',
    label: 'Rascunho IA (Staging)',
    iconName: 'sparkle',
    colorToken: 'status-warning',
  },
  anti_spoiler_active: {
    kind: 'anti_spoiler_active',
    label: 'Proteção Anti-Spoiler Ativa',
    iconName: 'shield-check',
    colorToken: 'accent-primary',
  },
};

export function getSemanticStatusDescriptor(kind: SemanticStatusKind): SemanticStatusDescriptor {
  return DESCRIPTORS[kind];
}

export const SemanticStatusBadge: React.FC<{ kind: SemanticStatusKind }> = ({ kind }) => {
  const desc = getSemanticStatusDescriptor(kind);
  return (
    <span
      role="status"
      data-status-kind={desc.kind}
      data-color-token={desc.colorToken}
      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold"
    >
      <svg
        aria-hidden="true"
        className="h-4 w-4 shrink-0"
        viewBox="0 0 16 16"
        fill="currentColor"
      >
        <circle cx="8" cy="8" r="6" />
      </svg>
      <span>{desc.label}</span>
    </span>
  );
};
```

Criar `app/src/presentation/shell/ActiveAttemptBanner.tsx`:

```typescript
import React from 'react';

export function formatRemainingClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600)
    .toString()
    .padStart(2, '0');
  const minutes = Math.floor((clamped % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (clamped % 60).toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export interface ActiveAttemptBannerProps {
  readonly attemptId: string;
  readonly simulationTitle: string;
  readonly status: 'in_progress' | 'paused';
  readonly elapsedSeconds: number;
  readonly onResumeClick: (attemptId: string) => void;
}

export const ActiveAttemptBanner: React.FC<ActiveAttemptBannerProps> = ({
  attemptId,
  simulationTitle,
  status,
  elapsedSeconds,
  onResumeClick,
}) => {
  return (
    <aside
      role="region"
      aria-label="Simulado em andamento"
      className="flex items-center justify-between border-b px-4 py-2.5 text-sm font-medium"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--accent-primary)',
      }}
    >
      <div className="flex items-center gap-3">
        <span className="font-semibold">{simulationTitle}</span>
        <span className="tabular-clock rounded border px-2 py-0.5 text-xs">
          {formatRemainingClock(elapsedSeconds)}
        </span>
        <span className="text-xs opacity-80">
          {status === 'in_progress' ? 'Em andamento' : 'Pausado'}
        </span>
      </div>
      <button
        type="button"
        onClick={() => onResumeClick(attemptId)}
        className="min-h-10 rounded-md px-3 py-1.5 text-xs font-semibold"
        style={{
          backgroundColor: 'var(--accent-primary)',
          color: 'var(--accent-primary-fg)',
        }}
      >
        Retomar Simulado Agora
      </button>
    </aside>
  );
};
```

Criar `app/src/presentation/shell/AppShell.tsx`:

```typescript
import React from 'react';
import { ActiveAttemptBanner, ActiveAttemptBannerProps } from './ActiveAttemptBanner';

export type NavigationSectionId =
  | 'dashboard'
  | 'knowledge_questions'
  | 'simulations'
  | 'analytics'
  | 'materials_rag'
  | 'ai_tutor'
  | 'lifecycle_backup'
  | 'sync_settings';

export interface NavItem {
  readonly id: NavigationSectionId;
  readonly label: string;
  readonly shortcutHint: string;
}

export const PRIMARY_NAV_ITEMS: ReadonlyArray<NavItem> = [
  { id: 'dashboard', label: 'Visão Geral', shortcutHint: 'Alt+1' },
  { id: 'knowledge_questions', label: 'Questões & Temas', shortcutHint: 'Alt+2' },
  { id: 'simulations', label: 'Simulados', shortcutHint: 'Alt+3' },
  { id: 'analytics', label: 'Pontos Fracos', shortcutHint: 'Alt+4' },
  { id: 'materials_rag', label: 'Materiais RAG', shortcutHint: 'Alt+5' },
  { id: 'ai_tutor', label: 'Tutor IA & Skills', shortcutHint: 'Alt+6' },
  { id: 'lifecycle_backup', label: 'Lixeira & Backup', shortcutHint: 'Alt+7' },
  { id: 'sync_settings', label: 'Sync & Ajustes', shortcutHint: 'Alt+8' },
];

export interface AppShellProps {
  readonly activeSection: NavigationSectionId;
  readonly onSelectSection: (section: NavigationSectionId) => void;
  readonly activeAttemptBanner: ActiveAttemptBannerProps | null;
  readonly children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeSection,
  onSelectSection,
  activeAttemptBanner,
  children,
}) => {
  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {activeAttemptBanner && <ActiveAttemptBanner {...activeAttemptBanner} />}

      <div className="flex flex-1">
        {/* Desktop Sidebar Rail */}
        <nav
          aria-label="Navegação Principal Desktop"
          className="hidden w-60 shrink-0 flex-col border-r p-3 md:flex"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="mb-4 px-2 text-base font-bold tracking-tight">StudyApp</div>
          <ul className="flex flex-col gap-1">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const isSelected = item.id === activeSection;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={isSelected ? 'page' : undefined}
                    onClick={() => onSelectSection(item.id)}
                    className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-sm font-medium"
                  >
                    <span>{item.label}</span>
                    <kbd className="text-xs opacity-60">{item.shortcutHint}</kbd>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Main Content Canvas */}
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>

      {/* Android / Mobile Bottom Navigation Bar (>= 48dp touch targets) */}
      <nav
        aria-label="Navegação Principal Mobile"
        className="flex items-center justify-around border-t p-1 md:hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {PRIMARY_NAV_ITEMS.slice(0, 5).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectSection(item.id)}
            className="flex min-h-12 min-w-12 flex-col items-center justify-center rounded px-2 py-1 text-xs font-medium"
          >
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/design-system/ app/src/presentation/shell/
git commit -m "feat(ui): implement UI/UX Pro Max design system tokens, SemanticStatusBadge, ActiveAttemptBanner and AppShell"
```

