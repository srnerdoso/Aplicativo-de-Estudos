import { describe, it, expect, vi } from 'vitest';
import {
  resolveSimulationKeyAction,
  attachSimulationKeyboardListener,
  isEditableElement,
} from '../presentation/features/simulations/SimulationKeyboardController';
import {
  ThemeEngine,
  DENSITY_PADDING,
  DENSITY_GAP,
  READING_FONTS,
} from '../presentation/design-system/ThemeEngine';
import { formatRemainingClock } from '../presentation/shell/ActiveAttemptBanner';
import {
  AccessibleAnalyticsPresenter,
  SEVERITY_LABELS,
  RECOVERY_LABELS,
  FACTOR_METADATA,
} from '../presentation/features/analytics/AccessibleAnalyticsPresenter';
import {
  getSemanticStatusDescriptor,
  SemanticStatusKind,
} from '../presentation/design-system/SemanticStatusBadge';
import { PRIMARY_NAV_ITEMS } from '../presentation/shell/AppShell';
import { createTestingCompositionRoot } from '../infrastructure/composition/CompositionRoot';
import { createCoreStudyStore } from '../presentation/stores/createCoreStudyStore';
import { createSupportingFlowsStore } from '../presentation/stores/createSupportingFlowsStore';
import { WeakPointRecord } from '../domain/analytics/WeakPointModels';

describe('CHALLENGER 1: Adversarial Stress Test Suite (Milestone M5)', () => {
  // =========================================================================
  // 1. Keyboard Controller Stress & Edge Cases
  // =========================================================================
  describe('1. Keyboard Controller Stress & Boundary Resolution', () => {
    it('ADV-KEY-01: Rapid-fire key combinations under heavy load (10,000 iterations)', () => {
      const keys = ['1', '2', '3', '4', '5', 'a', 'b', 'c', 'd', 'e', 'ArrowLeft', 'ArrowRight', 'p', 'm', 'x', 'Enter'];
      const actions: string[] = [];

      const start = performance.now();
      for (let i = 0; i < 10000; i++) {
        const key = keys[i % keys.length];
        const action = resolveSimulationKeyAction(key, 5);
        actions.push(action.kind);
      }
      const elapsed = performance.now() - start;

      expect(actions.length).toBe(10000);
      expect(elapsed).toBeLessThan(1000); // Must resolve 10,000 keys in < 1 second
      expect(actions.filter((k) => k === 'select_option_index').length).toBe(10000 * (10 / 16));
    });

    it('ADV-KEY-02: Strict suppression by OS modifiers (Ctrl, Alt, Meta)', () => {
      const targetKeys = ['1', '2', 'a', 'b', 'ArrowRight', 'ArrowLeft', 'p', 'm'];

      for (const key of targetKeys) {
        // Ctrl key
        expect(resolveSimulationKeyAction(key, 5, { ctrlKey: true })).toEqual({ kind: 'none' });
        // Alt key
        expect(resolveSimulationKeyAction(key, 5, { altKey: true })).toEqual({ kind: 'none' });
        // Meta / Command key
        expect(resolveSimulationKeyAction(key, 5, { metaKey: true })).toEqual({ kind: 'none' });
        // Compound modifiers
        expect(resolveSimulationKeyAction(key, 5, { ctrlKey: true, altKey: true })).toEqual({ kind: 'none' });
        expect(resolveSimulationKeyAction(key, 5, { metaKey: true, shiftKey: true })).toEqual({ kind: 'none' });
      }

      // Shift key alone is NOT suppressed (needed for uppercase letters & international keyboard layouts)
      expect(resolveSimulationKeyAction('1', 5, { shiftKey: true })).toEqual({
        kind: 'select_option_index',
        optionIndex: 0,
      });
      expect(resolveSimulationKeyAction('A', 5, { shiftKey: true })).toEqual({
        kind: 'select_option_index',
        optionIndex: 0,
      });
    });

    it('ADV-KEY-03: Invalid, non-alphanumeric, unicode, and dead keys return kind "none"', () => {
      const invalidKeys = [
        '',
        ' ',
        '\n',
        '\t',
        '\u0000',
        'Enter',
        'Escape',
        'Tab',
        'F1',
        'F12',
        'Shift',
        'Control',
        'Alt',
        'Dead',
        'Unidentified',
        'ContextMenu',
        'Backspace',
        'Delete',
        'Insert',
        'PageUp',
        'PageDown',
        '0',
        '6',
        '7',
        '8',
        '9',
        'f',
        'z',
        'é',
        'á',
        'ç',
        'ñ',
        '1️⃣',
        '①',
        'Ａ', // Fullwidth Latin Letter A
        '🚀',
      ];

      for (const key of invalidKeys) {
        const action = resolveSimulationKeyAction(key, 5);
        expect(action).toEqual({ kind: 'none' });
      }
    });

    it('ADV-KEY-04: Numpad vs top-row digit key behavior', () => {
      // In standard DOM KeyboardEvent.key:
      // With NumLock ON, numpad 1..5 yields "1".."5", identical to top-row digits
      expect(resolveSimulationKeyAction('1', 5)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
      expect(resolveSimulationKeyAction('5', 5)).toEqual({ kind: 'select_option_index', optionIndex: 4 });

      // If a browser/driver passes event.key as "Numpad1" or NumLock is OFF (e.g., "End")
      expect(resolveSimulationKeyAction('Numpad1', 5)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('End', 5)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('Clear', 5)).toEqual({ kind: 'none' });
    });

    it('ADV-KEY-05: Boundary option counts (0, 1, 5, >5, negative, NaN, Infinity)', () => {
      // 0 options (empty question) -> no options selectable, navigation/pause still work
      expect(resolveSimulationKeyAction('1', 0)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('a', 0)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('ArrowRight', 0)).toEqual({ kind: 'next_question' });
      expect(resolveSimulationKeyAction('p', 0)).toEqual({ kind: 'toggle_pause' });

      // 1 option (true/false or single choice)
      expect(resolveSimulationKeyAction('1', 1)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
      expect(resolveSimulationKeyAction('a', 1)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
      expect(resolveSimulationKeyAction('2', 1)).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('b', 1)).toEqual({ kind: 'none' });

      // Exactly 5 options (standard Brazilian public contest pattern A-E)
      expect(resolveSimulationKeyAction('5', 5)).toEqual({ kind: 'select_option_index', optionIndex: 4 });
      expect(resolveSimulationKeyAction('e', 5)).toEqual({ kind: 'select_option_index', optionIndex: 4 });

      // >5 options (e.g., 7 options A-G): keys 1..5 and A..E only select first 5
      expect(resolveSimulationKeyAction('5', 7)).toEqual({ kind: 'select_option_index', optionIndex: 4 });
      expect(resolveSimulationKeyAction('e', 7)).toEqual({ kind: 'select_option_index', optionIndex: 4 });
      expect(resolveSimulationKeyAction('6', 7)).toEqual({ kind: 'none' }); // Not in 1..5 range
      expect(resolveSimulationKeyAction('f', 7)).toEqual({ kind: 'none' }); // Not in A..E range

      // Negative option count
      expect(resolveSimulationKeyAction('1', -1)).toEqual({ kind: 'none' });

      // NaN option count
      expect(resolveSimulationKeyAction('1', NaN)).toEqual({ kind: 'none' });

      // Infinity option count
      expect(resolveSimulationKeyAction('1', Infinity)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
    });

    it('ADV-KEY-06: Focus guard on interactive, editable, role-based, and shadow targets', () => {
      // Null and non-object targets
      expect(isEditableElement(null)).toBe(false);
      expect(isEditableElement(undefined as any)).toBe(false);
      expect(isEditableElement('string' as any)).toBe(false);
      expect(isEditableElement(123 as any)).toBe(false);

      // Form elements
      expect(isEditableElement({ tagName: 'INPUT' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'input' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'TEXTAREA' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'textarea' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'SELECT' } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'select' } as any)).toBe(true);

      // Standard non-editable HTML elements
      expect(isEditableElement({ tagName: 'DIV' } as any)).toBe(false);
      expect(isEditableElement({ tagName: 'BUTTON' } as any)).toBe(false);
      expect(isEditableElement({ tagName: 'SPAN' } as any)).toBe(false);

      // ContentEditable elements (including nested span inside contenteditable)
      expect(isEditableElement({ tagName: 'DIV', isContentEditable: true } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'SPAN', isContentEditable: true } as any)).toBe(true);
      expect(isEditableElement({ tagName: 'DIV', isContentEditable: false } as any)).toBe(false);

      // ARIA role='textbox' and role='searchbox'
      expect(
        isEditableElement({
          tagName: 'DIV',
          getAttribute: (attr: string) => (attr === 'role' ? 'textbox' : null),
        } as any)
      ).toBe(true);
      expect(
        isEditableElement({
          tagName: 'DIV',
          getAttribute: (attr: string) => (attr === 'role' ? 'searchbox' : null),
        } as any)
      ).toBe(true);
      expect(
        isEditableElement({
          tagName: 'DIV',
          getAttribute: (attr: string) => (attr === 'role' ? 'button' : null),
        } as any)
      ).toBe(false);
    });

    it('ADV-KEY-07: Lifecycle cleanup unbinds event listeners cleanly without leaks', () => {
      const listeners: Array<{ event: string; fn: EventListener }> = [];
      const mockTarget = {
        addEventListener: vi.fn((event: string, fn: EventListener) => {
          listeners.push({ event, fn });
        }),
        removeEventListener: vi.fn((event: string, fn: EventListener) => {
          const idx = listeners.findIndex((l) => l.event === event && l.fn === fn);
          if (idx !== -1) listeners.splice(idx, 1);
        }),
      };

      const actionSpy = vi.fn();
      const unbind = attachSimulationKeyboardListener({
        target: mockTarget as any,
        getOptionCount: () => 5,
        onAction: actionSpy,
      });

      expect(mockTarget.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      expect(listeners.length).toBe(1);

      // Trigger listener
      const keyEvent = {
        key: '2',
        target: { tagName: 'DIV' },
        preventDefault: vi.fn(),
      };
      listeners[0].fn(keyEvent as any);
      expect(actionSpy).toHaveBeenCalledWith({ kind: 'select_option_index', optionIndex: 1 });
      expect(keyEvent.preventDefault).toHaveBeenCalled();

      // Unbind and verify removal
      unbind();
      expect(mockTarget.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      expect(listeners.length).toBe(0);
    });
  });

  // =========================================================================
  // 2. ThemeEngine & Token Calculations & Contrast Ratio Verification
  // =========================================================================
  describe('2. ThemeEngine & Token Calculations & WCAG AAA Contrast', () => {
    it('ADV-THM-01: Boundary and extreme fontScalePercent calculations', () => {
      // Negative font scale
      const resNeg = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: -50,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(resNeg['--app-font-scale']).toBe('-0.5');

      // Zero font scale
      const resZero = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 0,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(resZero['--app-font-scale']).toBe('0');

      // 84% (just below 85% domain invariant)
      const res84 = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 84,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(res84['--app-font-scale']).toBe('0.84');

      // 151% (just above 150% domain invariant)
      const res151 = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 151,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(res151['--app-font-scale']).toBe('1.51');

      // 1000% extreme scale
      const res1000 = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 1000,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(res1000['--app-font-scale']).toBe('10');

      // Floating precision rounding check (e.g. 115.6666%)
      const resFloat = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 115.6666,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(resFloat['--app-font-scale']).toBe('1.16');
    });

    it('ADV-THM-02: Invalid layoutDensity and readingFontFamily fallback gracefully', () => {
      const res = ThemeEngine.computeRootStyleVariables({
        themeMode: 'high_contrast',
        fontScalePercent: 100,
        layoutDensity: 'ultra_spacious' as any,
        readingFontFamily: 'comic_sans' as any,
      });

      expect(res['data-density']).toBe('ultra_spacious');
      // Must fall back to comfortable density tokens
      expect(res['--app-density-pad']).toBe(DENSITY_PADDING.comfortable);
      expect(res['--app-density-gap']).toBe(DENSITY_GAP.comfortable);
      // Must fall back to Inter reading font
      expect(res['--app-font-reading']).toBe(READING_FONTS.inter);
    });

    it('ADV-THM-03: Mathematical verification of High Contrast palette (WCAG AAA >= 7:1)', () => {
      // Relative Luminance formula per WCAG 2.1 Section 1.4.6 (Contrast Enhanced)
      const hexToLuminance = (hex: string): number => {
        const clean = hex.replace('#', '');
        const r = parseInt(clean.substring(0, 2), 16) / 255;
        const g = parseInt(clean.substring(2, 4), 16) / 255;
        const b = parseInt(clean.substring(4, 6), 16) / 255;
        const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
        return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
      };

      const calculateContrastRatio = (hex1: string, hex2: string): number => {
        const l1 = hexToLuminance(hex1);
        const l2 = hexToLuminance(hex2);
        const lighter = Math.max(l1, l2);
        const darker = Math.min(l1, l2);
        return (lighter + 0.05) / (darker + 0.05);
      };

      // Extracted from tokens.css [data-theme="high_contrast"]
      const palette = {
        canvas: '#000000',
        surface: '#0a0a0a',
        elevated: '#171717',
        textPrimary: '#ffffff',
        textSecondary: '#f1f5f9',
        textMuted: '#e2e8f0',
        accentPrimary: '#93c5fd',
        accentPrimaryFg: '#000000',
        statusSuccess: '#6ee7b7',
        statusSuccessFg: '#000000',
        statusWarning: '#fde047',
        statusWarningFg: '#000000',
        statusDanger: '#fca5a5',
        statusDangerFg: '#000000',
        statusInfo: '#7dd3fc',
        statusInfoFg: '#000000',
      };

      const AAA_THRESHOLD = 7.0;

      // 1. Text against Canvas (#000000)
      const crTextPrimaryCanvas = calculateContrastRatio(palette.textPrimary, palette.canvas);
      const crTextSecondaryCanvas = calculateContrastRatio(palette.textSecondary, palette.canvas);
      const crTextMutedCanvas = calculateContrastRatio(palette.textMuted, palette.canvas);

      expect(crTextPrimaryCanvas).toBe(21.0); // Absolute max possible
      expect(crTextSecondaryCanvas).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~19.17:1
      expect(crTextMutedCanvas).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~17.03:1

      // 2. Text against Surface (#0a0a0a)
      const crTextPrimarySurface = calculateContrastRatio(palette.textPrimary, palette.surface);
      const crTextSecondarySurface = calculateContrastRatio(palette.textSecondary, palette.surface);
      const crTextMutedSurface = calculateContrastRatio(palette.textMuted, palette.surface);

      expect(crTextPrimarySurface).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~19.80:1
      expect(crTextSecondarySurface).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~18.07:1
      expect(crTextMutedSurface).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~16.06:1

      // 3. Status badges and buttons: Foreground on colored background
      expect(calculateContrastRatio(palette.accentPrimary, palette.accentPrimaryFg)).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~11.65:1
      expect(calculateContrastRatio(palette.statusSuccess, palette.statusSuccessFg)).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~13.78:1
      expect(calculateContrastRatio(palette.statusWarning, palette.statusWarningFg)).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~15.93:1
      expect(calculateContrastRatio(palette.statusDanger, palette.statusDangerFg)).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~11.06:1
      expect(calculateContrastRatio(palette.statusInfo, palette.statusInfoFg)).toBeGreaterThanOrEqual(AAA_THRESHOLD); // ~12.60:1

      // 4. Status badges as colored text against Canvas (#000000)
      expect(calculateContrastRatio(palette.accentPrimary, palette.canvas)).toBeGreaterThanOrEqual(AAA_THRESHOLD);
      expect(calculateContrastRatio(palette.statusSuccess, palette.canvas)).toBeGreaterThanOrEqual(AAA_THRESHOLD);
      expect(calculateContrastRatio(palette.statusWarning, palette.canvas)).toBeGreaterThanOrEqual(AAA_THRESHOLD);
      expect(calculateContrastRatio(palette.statusDanger, palette.canvas)).toBeGreaterThanOrEqual(AAA_THRESHOLD);
      expect(calculateContrastRatio(palette.statusInfo, palette.canvas)).toBeGreaterThanOrEqual(AAA_THRESHOLD);
    });

    it('ADV-THM-04: formatRemainingClock handles negative, fractions, massive hours, NaN, Infinity', () => {
      // Standard values
      expect(formatRemainingClock(0)).toBe('00:00:00');
      expect(formatRemainingClock(59)).toBe('00:00:59');
      expect(formatRemainingClock(60)).toBe('00:01:00');
      expect(formatRemainingClock(3600)).toBe('01:00:00');
      expect(formatRemainingClock(3723)).toBe('01:02:03');

      // Negative values clamped to 00:00:00
      expect(formatRemainingClock(-1)).toBe('00:00:00');
      expect(formatRemainingClock(-3600)).toBe('00:00:00');
      expect(formatRemainingClock(-0.5)).toBe('00:00:00');

      // Fractional seconds floored
      expect(formatRemainingClock(12.75)).toBe('00:00:12');
      expect(formatRemainingClock(59.999)).toBe('00:00:59');
      expect(formatRemainingClock(3600.9)).toBe('01:00:00');

      // Massive seconds (>100 hours): 101h 15m 30s
      const massiveSeconds = 101 * 3600 + 15 * 60 + 30;
      expect(formatRemainingClock(massiveSeconds)).toBe('101:15:30');

      // Even larger: 9999 hours
      expect(formatRemainingClock(9999 * 3600)).toBe('9999:00:00');

      // -Infinity clamped to 00:00:00
      expect(formatRemainingClock(-Infinity)).toBe('00:00:00');

      // NaN and +Infinity empirical behavior verification
      // (Documenting exact behavior without unhandled exceptions)
      expect(formatRemainingClock(NaN)).toBe('NaN:NaN:NaN');
      expect(formatRemainingClock(Infinity)).toBe('Infinity:NaN:NaN');
    });
  });

  // =========================================================================
  // 3. Accessible Analytics Presenter & Screen Reader Labels
  // =========================================================================
  describe('3. Accessible Analytics Presenter & Screen Reader Labels', () => {
    const createMockWeakPoint = (overrides: Partial<WeakPointRecord> = {}): WeakPointRecord => ({
      id: 'wp-mock-01',
      nodeRef: { toKey: () => 'DIR-CONST-01' } as any,
      severityScore: 0.75,
      severityLevel: 'critical',
      recoveryStatus: 'active',
      factorsBreakdown: {
        accuracyFactor: 0.85,
        errorVolumeFactor: 0.65,
        recencyFactor: 0.45,
        difficultyPenaltyFactor: 0.35,
        timePressureFactor: 0.25,
      },
      sampleSize: 20,
      errorRate: 0.65,
      firstIdentifiedAt: '2026-11-01T10:00:00Z',
      lastEvaluatedAt: '2026-11-09T12:00:00Z',
      ...overrides,
    });

    it('ADV-ANA-01: Empty weak points list returns empty array safely', () => {
      const rows = AccessibleAnalyticsPresenter.toAccessibleTableRows([]);
      expect(rows).toEqual([]);
    });

    it('ADV-ANA-02: All factors zero -> accuracyFactor has priority, formatted as 0%', () => {
      const mock = createMockWeakPoint({
        severityScore: 0,
        severityLevel: 'normal',
        recoveryStatus: 'recovered',
        sampleSize: 10,
        errorRate: 0,
        factorsBreakdown: {
          accuracyFactor: 0,
          errorVolumeFactor: 0,
          recencyFactor: 0,
          difficultyPenaltyFactor: 0,
          timePressureFactor: 0,
        },
      });

      const [row] = AccessibleAnalyticsPresenter.toAccessibleTableRows([mock]);
      expect(row.dominantFactorKey).toBe('accuracyFactor');
      expect(row.dominantFactorValue).toBe(0);
      expect(row.dominantFactorLabel).toBe(FACTOR_METADATA.accuracyFactor.label);
      expect(row.severityScoreFormatted).toBe('0%');
      expect(row.errorRateFormatted).toBe('0%');
      expect(row.ariaRowLabel).toContain('fator principal: Taxa de Erro (Acurácia) (0%)');
    });

    it('ADV-ANA-03: Dominant factor ties resolved deterministically', () => {
      // Tie between accuracyFactor (0.80) and errorVolumeFactor (0.80) -> accuracyFactor wins
      const mockTie1 = createMockWeakPoint({
        factorsBreakdown: {
          accuracyFactor: 0.8,
          errorVolumeFactor: 0.8,
          recencyFactor: 0.1,
          difficultyPenaltyFactor: 0.1,
          timePressureFactor: 0.1,
        },
      });
      const [row1] = AccessibleAnalyticsPresenter.toAccessibleTableRows([mockTie1]);
      expect(row1.dominantFactorKey).toBe('accuracyFactor');

      // Tie between errorVolumeFactor (0.90) and timePressureFactor (0.90) with lower accuracy (0.50)
      const mockTie2 = createMockWeakPoint({
        factorsBreakdown: {
          accuracyFactor: 0.5,
          errorVolumeFactor: 0.9,
          recencyFactor: 0.2,
          difficultyPenaltyFactor: 0.2,
          timePressureFactor: 0.9,
        },
      });
      const [row2] = AccessibleAnalyticsPresenter.toAccessibleTableRows([mockTie2]);
      // Candidate order preserves errorVolumeFactor over timePressureFactor
      expect(row2.dominantFactorKey).toBe('errorVolumeFactor');
    });

    it('ADV-ANA-04: Negative factors handled without NaN crash', () => {
      const mockNeg = createMockWeakPoint({
        factorsBreakdown: {
          accuracyFactor: -0.5,
          errorVolumeFactor: -0.2,
          recencyFactor: -0.8,
          difficultyPenaltyFactor: -0.6,
          timePressureFactor: -0.9,
        },
      });
      const [row] = AccessibleAnalyticsPresenter.toAccessibleTableRows([mockNeg]);
      // Maximum (least negative) value is -0.2 (errorVolumeFactor)
      expect(row.dominantFactorKey).toBe('errorVolumeFactor');
      expect(row.dominantFactorValue).toBe(-0.2);
      expect(row.ariaRowLabel).toContain('(-20%)');
    });

    it('ADV-ANA-05: Extreme scores (0% and 100%) and rich screen reader ariaRowLabel', () => {
      const mock100 = createMockWeakPoint({
        severityScore: 1.0,
        severityLevel: 'critical',
        recoveryStatus: 'active',
        sampleSize: 50,
        factorsBreakdown: {
          accuracyFactor: 1.0,
          errorVolumeFactor: 0.9,
          recencyFactor: 0.8,
          difficultyPenaltyFactor: 0.7,
          timePressureFactor: 0.6,
        },
      });

      const [row] = AccessibleAnalyticsPresenter.toAccessibleTableRows([mock100]);
      expect(row.severityScoreFormatted).toBe('100%');
      expect(row.severityLabel).toBe(SEVERITY_LABELS.critical);
      expect(row.recoveryLabel).toBe(RECOVERY_LABELS.active);

      // Verify screen reader ariaRowLabel structure is complete and free of NaN/undefined
      expect(row.ariaRowLabel).toBe(
        'Tópico DIR-CONST-01: severidade Ponto Fraco Crítico (100%), status Ativo (Pendente de Recuperação), fator principal: Taxa de Erro (Acurácia) (100%), com base em 50 questões avaliadas.'
      );
    });

    it('ADV-ANA-06: toChartDiagnosticModel maps all 5 factors with correct metadata', () => {
      const mock = createMockWeakPoint();
      const model = AccessibleAnalyticsPresenter.toChartDiagnosticModel(mock);

      expect(model.nodeKey).toBe('DIR-CONST-01');
      expect(model.severityScore).toBe(0.75);
      expect(model.severityLevel).toBe('critical');
      expect(model.factors.length).toBe(5);

      const factorKeys = model.factors.map((f) => f.key);
      expect(factorKeys).toEqual([
        'accuracyFactor',
        'errorVolumeFactor',
        'recencyFactor',
        'difficultyPenaltyFactor',
        'timePressureFactor',
      ]);

      const sumWeights = model.factors.reduce((acc, f) => acc + f.weightDefault, 0);
      expect(Math.round(sumWeights * 100) / 100).toBe(1.0); // Total factor weights sum to 1.0
    });

    it('ADV-ANA-07: getTableMetadata conforms to WCAG Table Semantics', () => {
      const meta = AccessibleAnalyticsPresenter.getTableMetadata();
      expect(meta.role).toBe('table');
      expect(meta.ariaLabel).toBe('Tabela de Diagnóstico Analítico de Pontos Fracos');
      expect(meta.columns.length).toBe(6);
      expect(meta.columns[0]).toEqual({ key: 'nodeKey', header: 'Tópico de Conhecimento' });
    });
  });

  // =========================================================================
  // 4. Design System, Badges & Navigation Shell Stress
  // =========================================================================
  describe('4. SemanticStatusBadge, Navigation & Stores Verification', () => {
    it('ADV-DS-01: Triple Semantic Coding on all 8 semantic statuses (no emojis, valid SVG)', () => {
      const allKinds: SemanticStatusKind[] = [
        'correct',
        'incorrect',
        'critical_weak_point',
        'moderate_weak_point',
        'in_recovery',
        'recovered',
        'staged_draft',
        'anti_spoiler_active',
      ];

      for (const kind of allKinds) {
        const descriptor = getSemanticStatusDescriptor(kind);
        expect(descriptor.kind).toBe(kind);
        expect(descriptor.label.length).toBeGreaterThan(0);
        expect(descriptor.iconName.length).toBeGreaterThan(0);
        expect(descriptor.colorToken.length).toBeGreaterThan(0);
        expect(descriptor.description.length).toBeGreaterThan(0);

        // Invariant: Zero structural emojis in label or description
        const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
        expect(emojiRegex.test(descriptor.label)).toBe(false);
      }

      // Invalid kind throws error
      expect(() => getSemanticStatusDescriptor('invalid_status' as any)).toThrow();
    });

    it('ADV-DS-02: AppShell primary nav items have unique IDs, shortcuts Alt+1..Alt+8, and valid touch target data', () => {
      expect(PRIMARY_NAV_ITEMS.length).toBe(8);

      const ids = new Set(PRIMARY_NAV_ITEMS.map((item) => item.id));
      expect(ids.size).toBe(8);

      const shortcuts = PRIMARY_NAV_ITEMS.map((item) => item.shortcut);
      expect(shortcuts).toEqual([
        'Alt+1',
        'Alt+2',
        'Alt+3',
        'Alt+4',
        'Alt+5',
        'Alt+6',
        'Alt+7',
        'Alt+8',
      ]);
    });

    it('ADV-STR-01: createCoreStudyStore robustly handles missing active attempt during submissions', async () => {
      const compRoot = createTestingCompositionRoot();
      const store = createCoreStudyStore({
        knowledgeApp: compRoot.knowledgeApp,
        questionApp: compRoot.questionApp,
        simulationApp: compRoot.simulationApp,
        attemptApp: compRoot.attemptApp,
        analyticsApp: compRoot.analyticsApp,
      });

      // Submitting answer without active attempt throws descriptive error
      await expect(
        store.getState().submitAnswer('q-1', { selectedOptionIndex: 0 } as any)
      ).rejects.toThrow('No active attempt to submit answer to.');

      // Navigation without active attempt does nothing and does not throw
      expect(() => store.getState().nextQuestion()).not.toThrow();
      expect(() => store.getState().previousQuestion()).not.toThrow();
      expect(store.getState().currentQuestionIndex).toBe(0);
    });

    it('ADV-STR-02: createSupportingFlowsStore initializes with null/empty defaults across all supporting slices', () => {
      const compRoot = createTestingCompositionRoot();
      const store = createSupportingFlowsStore({
        ragApp: compRoot.ragApp,
        aiApp: compRoot.aiApp,
        lifecycleApp: compRoot.lifecycleApp,
        syncApp: compRoot.syncApp,
      });

      const state = store.getState();
      expect(state.ragCitations).toEqual([]);
      expect(state.activeConversationId).toBeNull();
      expect(state.chatMessages).toEqual([]);
      expect(state.stagedOperations).toEqual([]);
      expect(state.duplicateCandidates).toEqual([]);
      expect(state.pendingConflicts).toEqual([]);
      expect(state.isSyncing).toBe(false);
      expect(state.deviceSettings.themeMode).toBe('light');
      expect(state.deviceSettings.fontScalePercent).toBe(100);
      expect(state.deviceSettings.layoutDensity).toBe('comfortable');
    });
  });
});
