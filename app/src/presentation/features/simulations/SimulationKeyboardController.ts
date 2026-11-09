export type SimulationKeyAction =
  | { readonly kind: 'select_option_index'; readonly optionIndex: number }
  | { readonly kind: 'next_question' }
  | { readonly kind: 'previous_question' }
  | { readonly kind: 'toggle_pause' }
  | { readonly kind: 'toggle_flag_review' }
  | { readonly kind: 'none' };

export interface KeyboardModifiers {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
}

const LETTER_INDEX_MAP: Record<string, number> = {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
};

/**
 * Deterministically resolves a keyboard key press into a SimulationKeyAction.
 * Focus-mode shortcut rules:
 * - 1..5: select options 0..4 (if within optionCount)
 * - A..E: select options 0..4 (case-insensitive, if within optionCount)
 * - ArrowRight: next question
 * - ArrowLeft: previous question
 * - P/p: toggle pause
 * - M/m: toggle flag for review
 * - Ctrl, Meta, Alt modifiers suppress all shortcuts to preserve OS commands.
 */
export function resolveSimulationKeyAction(
  key: string,
  optionCount: number,
  modifiers?: KeyboardModifiers
): SimulationKeyAction {
  // Guard against OS / Browser command combinations (Ctrl+A, Alt+Left, Meta+P, etc.)
  if (modifiers?.ctrlKey || modifiers?.metaKey || modifiers?.altKey) {
    return { kind: 'none' };
  }

  if (key === 'ArrowRight') {
    return { kind: 'next_question' };
  }

  if (key === 'ArrowLeft') {
    return { kind: 'previous_question' };
  }

  const lower = key.toLowerCase();
  if (lower === 'p') {
    return { kind: 'toggle_pause' };
  }
  if (lower === 'm') {
    return { kind: 'toggle_flag_review' };
  }

  // Numbers 1..5 -> zero-based option index 0..4
  if (/^[1-5]$/.test(key)) {
    const idx = Number.parseInt(key, 10) - 1;
    if (idx >= 0 && idx < optionCount) {
      return { kind: 'select_option_index', optionIndex: idx };
    }
    return { kind: 'none' };
  }

  // Letters A..E -> zero-based option index 0..4
  if (lower in LETTER_INDEX_MAP) {
    const idx = LETTER_INDEX_MAP[lower];
    if (idx >= 0 && idx < optionCount) {
      return { kind: 'select_option_index', optionIndex: idx };
    }
    return { kind: 'none' };
  }

  return { kind: 'none' };
}

/**
 * Checks whether an event target is an active interactive or editable input element.
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }

  // Support HTMLElement or mock DOM element in tests
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (attr: string) => string | null;
  };

  const tag = el.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }

  if (el.isContentEditable === true) {
    return true;
  }

  if (typeof el.getAttribute === 'function') {
    const role = el.getAttribute('role')?.toLowerCase();
    if (role === 'textbox' || role === 'searchbox') {
      return true;
    }
  }

  return false;
}

export interface SimulationKeyboardControllerOptions {
  readonly getOptionCount: () => number;
  readonly onAction: (action: SimulationKeyAction) => void;
  readonly target?: EventTarget;
  readonly preventDefault?: boolean;
}

/**
 * Attaches a deterministic keyboard listener with input focus guard and cleanup unbind function.
 */
export function attachSimulationKeyboardListener(
  options: SimulationKeyboardControllerOptions
): () => void {
  const target = options.target ?? (typeof window !== 'undefined' ? window : null);
  if (!target || typeof target.addEventListener !== 'function') {
    return () => {};
  }

  const handleKeyDown = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (isEditableElement(keyEvent.target)) {
      return;
    }

    const count = options.getOptionCount();
    const action = resolveSimulationKeyAction(keyEvent.key, count, {
      ctrlKey: keyEvent.ctrlKey,
      metaKey: keyEvent.metaKey,
      altKey: keyEvent.altKey,
      shiftKey: keyEvent.shiftKey,
    });

    if (action.kind !== 'none') {
      if (options.preventDefault !== false && typeof keyEvent.preventDefault === 'function') {
        keyEvent.preventDefault();
      }
      options.onAction(action);
    }
  };

  target.addEventListener('keydown', handleKeyDown as EventListener);
  return () => {
    target.removeEventListener('keydown', handleKeyDown as EventListener);
  };
}
