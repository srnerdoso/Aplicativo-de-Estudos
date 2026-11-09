import type {
  ThemeMode,
  LayoutDensity,
  ReadingFontFamily,
  AccessibilityPreferences,
} from '../../domain/settings/LocalDeviceSettings';

export type {
  ThemeMode,
  LayoutDensity,
  ReadingFontFamily,
  AccessibilityPreferences,
};

export const DENSITY_PADDING: Record<LayoutDensity, string> = {
  compact: '0.5rem',
  comfortable: '0.75rem',
  spacious: '1.125rem',
};

export const DENSITY_GAP: Record<LayoutDensity, string> = {
  compact: '0.625rem',
  comfortable: '1rem',
  spacious: '1.5rem',
};

export const READING_FONTS: Record<ReadingFontFamily, string> = {
  inter: '"Inter", system-ui, sans-serif',
  lexend: '"Lexend", "Atkinson Hyperlegible", sans-serif',
};

/**
 * Pure theme engine projecting domain accessibility preferences into CSS custom properties
 * and root HTML attributes.
 */
export class ThemeEngine {
  /**
   * Computes the style variables and root attributes without side effects.
   */
  public static computeRootStyleVariables(
    prefs: AccessibilityPreferences
  ): Record<string, string> {
    const scaleRatio = String(Number((prefs.fontScalePercent / 100).toFixed(2)));

    return {
      'data-theme': prefs.themeMode,
      'data-density': prefs.layoutDensity,
      '--app-font-scale': scaleRatio,
      '--app-density-pad': DENSITY_PADDING[prefs.layoutDensity] || DENSITY_PADDING.comfortable,
      '--app-density-gap': DENSITY_GAP[prefs.layoutDensity] || DENSITY_GAP.comfortable,
      '--app-font-reading': READING_FONTS[prefs.readingFontFamily] || READING_FONTS.inter,
    };
  }

  /**
   * Applies the computed theme variables safely to the document root element.
   * Guarded with typeof document !== 'undefined' for SSR and Node.js testing environments.
   */
  public static applyToDocument(prefs: AccessibilityPreferences): void {
    if (typeof document === 'undefined' || !document.documentElement) {
      return;
    }

    const vars = ThemeEngine.computeRootStyleVariables(prefs);
    const root = document.documentElement;

    root.setAttribute('data-theme', vars['data-theme']);
    root.setAttribute('data-density', vars['data-density']);

    for (const [key, value] of Object.entries(vars)) {
      if (key.startsWith('--')) {
        root.style.setProperty(key, value);
      }
    }
  }
}
