import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ThemeEngine,
  AccessibilityPreferences,
  DENSITY_PADDING,
  DENSITY_GAP,
  READING_FONTS,
} from '../ThemeEngine';
import {
  getSemanticStatusDescriptor,
  SemanticStatusKind,
} from '../SemanticStatusBadge';
import { formatRemainingClock } from '../../shell/ActiveAttemptBanner';
import {
  AppShell,
  PRIMARY_NAV_ITEMS,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
} from '../../shell/AppShell';

describe('Plan 10: UI/UX Pro Max Design System & Multi-Platform Shell', () => {
  describe('1. ThemeEngine (Pure Variable Calculation & Safe Application)', () => {
    it('computes proportional font scale correctly without trailing zero anomalies', () => {
      const prefs100: AccessibilityPreferences = {
        themeMode: 'light',
        fontScalePercent: 100,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      };
      const vars100 = ThemeEngine.computeRootStyleVariables(prefs100);
      expect(vars100['--app-font-scale']).toBe('1');

      const prefs125: AccessibilityPreferences = {
        ...prefs100,
        fontScalePercent: 125,
      };
      const vars125 = ThemeEngine.computeRootStyleVariables(prefs125);
      expect(vars125['--app-font-scale']).toBe('1.25');

      const prefs85: AccessibilityPreferences = {
        ...prefs100,
        fontScalePercent: 85,
      };
      const vars85 = ThemeEngine.computeRootStyleVariables(prefs85);
      expect(vars85['--app-font-scale']).toBe('0.85');

      const prefs150: AccessibilityPreferences = {
        ...prefs100,
        fontScalePercent: 150,
      };
      const vars150 = ThemeEngine.computeRootStyleVariables(prefs150);
      expect(vars150['--app-font-scale']).toBe('1.5');
    });

    it('maps layout densities to correct padding and gap tokens', () => {
      const densities: Array<'compact' | 'comfortable' | 'spacious'> = [
        'compact',
        'comfortable',
        'spacious',
      ];

      for (const density of densities) {
        const vars = ThemeEngine.computeRootStyleVariables({
          themeMode: 'dark',
          fontScalePercent: 100,
          layoutDensity: density,
          readingFontFamily: 'inter',
        });

        expect(vars['data-density']).toBe(density);
        expect(vars['--app-density-pad']).toBe(DENSITY_PADDING[density]);
        expect(vars['--app-density-gap']).toBe(DENSITY_GAP[density]);
      }
    });

    it('maps reading font families to specialized typography sets', () => {
      const varsLexend = ThemeEngine.computeRootStyleVariables({
        themeMode: 'high_contrast',
        fontScalePercent: 100,
        layoutDensity: 'comfortable',
        readingFontFamily: 'lexend',
      });
      expect(varsLexend['--app-font-reading']).toBe(READING_FONTS.lexend);
      expect(varsLexend['--app-font-reading']).toContain('Lexend');

      const varsInter = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 100,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });
      expect(varsInter['--app-font-reading']).toBe(READING_FONTS.inter);
      expect(varsInter['--app-font-reading']).toContain('Inter');
    });

    it('safely handles applyToDocument in Node.js environment without throwing', () => {
      expect(() => {
        ThemeEngine.applyToDocument({
          themeMode: 'high_contrast',
          fontScalePercent: 110,
          layoutDensity: 'spacious',
          readingFontFamily: 'lexend',
        });
      }).not.toThrow();
    });

    it('consumes --app-font-scale on html root font-size in tokens.css (Issue #6)', () => {
      const tokensCss = readFileSync(resolve(__dirname, '../tokens.css'), 'utf-8');
      expect(tokensCss).toMatch(/html\s*\{[^}]*font-size:\s*calc\(100%\s*\*\s*var\(--app-font-scale,\s*1\)\)/);
    });

    it('defines increasing Tailwind --spacing values for compact, comfortable, and spacious data-density in tokens.css (Issue #7)', () => {
      const tokensCss = readFileSync(resolve(__dirname, '../tokens.css'), 'utf-8');

      const extractSpacingRem = (density: 'compact' | 'comfortable' | 'spacious'): number => {
        const blockRegex = new RegExp(
          `\\[data-density="${density}"\\]\\s*\\{[^}]*--spacing:\\s*([0-9.]+)rem\\s*;`,
        );
        const match = tokensCss.match(blockRegex);
        expect(match, `Expected [data-density="${density}"] to define --spacing in rem`).not.toBeNull();
        return Number.parseFloat(match![1]);
      };

      const compact = extractSpacingRem('compact');
      const comfortable = extractSpacingRem('comfortable');
      const spacious = extractSpacingRem('spacious');

      expect(compact).toBeLessThan(comfortable);
      expect(comfortable).toBeLessThan(spacious);
    });
  });

  describe('2. SemanticStatusBadge & Triple Semantic Coding', () => {
    const KINDS: SemanticStatusKind[] = [
      'correct',
      'incorrect',
      'critical_weak_point',
      'moderate_weak_point',
      'in_recovery',
      'recovered',
      'staged_draft',
      'anti_spoiler_active',
    ];

    it('provides valid triple semantic descriptor for every supported status kind', () => {
      for (const kind of KINDS) {
        const desc = getSemanticStatusDescriptor(kind);
        expect(desc.kind).toBe(kind);
        expect(desc.label).toBeTruthy();
        expect(typeof desc.label).toBe('string');
        expect(desc.iconName).toBeTruthy();
        expect(desc.colorToken).toBeTruthy();
        expect(desc.description).toBeTruthy();
      }
    });

    it('enforces ZERO structural emojis in labels and descriptions', () => {
      // Regex detecting standard emoji character ranges
      const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

      for (const kind of KINDS) {
        const desc = getSemanticStatusDescriptor(kind);
        expect(emojiRegex.test(desc.label)).toBe(false);
        expect(emojiRegex.test(desc.description)).toBe(false);
      }
    });

    it('throws when querying an invalid or unsupported status kind', () => {
      expect(() => getSemanticStatusDescriptor('invalid_status' as any)).toThrow(
        /Unknown semantic status kind/
      );
    });
  });

  describe('3. ActiveAttemptBanner & Tabular Clock Formatter', () => {
    it('formats seconds to HH:MM:SS with leading zeroes', () => {
      expect(formatRemainingClock(3665)).toBe('01:01:05');
      expect(formatRemainingClock(59)).toBe('00:00:59');
      expect(formatRemainingClock(0)).toBe('00:00:00');
      expect(formatRemainingClock(7200)).toBe('02:00:00');
      expect(formatRemainingClock(360)).toBe('00:06:00');
    });

    it('clamps negative inputs to 00:00:00', () => {
      expect(formatRemainingClock(-1)).toBe('00:00:00');
      expect(formatRemainingClock(-999)).toBe('00:00:00');
    });

    it('floors fractional seconds', () => {
      expect(formatRemainingClock(59.9)).toBe('00:00:59');
      expect(formatRemainingClock(61.2)).toBe('00:01:01');
    });
  });

  describe('4. Multi-Platform Shell Navigation Items', () => {
    it('defines exactly 8 primary navigation sections matching BC-01 to BC-08', () => {
      expect(PRIMARY_NAV_ITEMS).toHaveLength(8);
    });

    it('provides unique IDs and sequential Alt+1..Alt+8 shortcuts', () => {
      const ids = new Set<string>();
      PRIMARY_NAV_ITEMS.forEach((item, index) => {
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);

        const expectedShortcut = `Alt+${index + 1}`;
        expect(item.shortcut).toBe(expectedShortcut);
        expect(item.label).toBeTruthy();
        expect(item.shortLabel).toBeTruthy();
        expect(item.iconName).toBeTruthy();
      });
    });

    it('exports the sidebar collapsed localStorage key', () => {
      expect(SIDEBAR_COLLAPSED_STORAGE_KEY).toBe('studyapp:sidebar-collapsed:v1');
    });

    it('fixes desktop sidebar in viewport and keeps main independently scrollable (Issue #14)', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          AppShell,
          { activeSection: 'dashboard', onSelectSection: () => {} },
          React.createElement('div', null, 'Conteúdo')
        )
      );

      expect(html).toContain('md:h-screen');
      expect(html).toContain('md:overflow-hidden');
      expect(html).toContain('md:h-full');
      expect(html).toContain('overflow-y-auto');
      expect(html).toContain('w-60');
      expect(html).toContain('aria-label="Minimizar barra lateral"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain('<kbd');
      expect(html).toContain('Alt+1');
      expect(html).toContain('Visão Geral');
    });

    it('renders collapsed icon-only sidebar with accessible title and aria-label (Issue #14)', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          AppShell,
          {
            activeSection: 'sync_settings',
            onSelectSection: () => {},
            defaultSidebarCollapsed: true,
          },
          React.createElement('div', null, 'Conteúdo')
        )
      );

      expect(html).toContain('w-16');
      expect(html).not.toContain('w-60');
      expect(html).toContain('aria-label="Expandir barra lateral"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('title="Sync &amp; Ajustes (Alt+8)"');
      expect(html).toContain('aria-label="Sync &amp; Ajustes (Alt+8)"');
      expect(html).not.toContain('<kbd');
      expect(html).not.toContain('<span>Visão Geral</span>');
    });
  });
});
