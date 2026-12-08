import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const tokensCssPath = resolve(__dirname, '../tokens.css');
const appTsxPath = resolve(__dirname, '../../../App.tsx');
const aiProviderSettingsPanelPath = resolve(
  __dirname,
  '../../components/AiProviderSettingsPanel.tsx',
);

const tokensCss = readFileSync(tokensCssPath, 'utf-8');
const appTsx = readFileSync(appTsxPath, 'utf-8');
const aiProviderSettingsPanelTsx = readFileSync(aiProviderSettingsPanelPath, 'utf-8');

function extractCssBlock(css: string, selectorPattern: RegExp): string {
  const match = css.match(selectorPattern);
  return match ? match[0] : '';
}

describe('Design System Tokens — Dark & High-Contrast <select> Readability (#19)', () => {
  it('declares color-scheme: light on :root, [data-theme="light"]', () => {
    const lightBlock = extractCssBlock(tokensCss, /:root,\s*\[data-theme="light"\]\s*\{[^}]*\}/s);
    expect(lightBlock).not.toBe('');
    expect(lightBlock).toMatch(/color-scheme:\s*light;/);
  });

  it('declares color-scheme: dark on [data-theme="dark"]', () => {
    const darkBlock = extractCssBlock(tokensCss, /\[data-theme="dark"\]\s*\{[^}]*\}/s);
    expect(darkBlock).not.toBe('');
    expect(darkBlock).toMatch(/color-scheme:\s*dark;/);
  });

  it('declares color-scheme: dark on [data-theme="high_contrast"]', () => {
    const highContrastBlock = extractCssBlock(
      tokensCss,
      /\[data-theme="high_contrast"\]\s*\{[^}]*\}/s,
    );
    expect(highContrastBlock).not.toBe('');
    expect(highContrastBlock).toMatch(/color-scheme:\s*dark;/);
  });

  it('defines semantic surface and text tokens for select, select option, and select optgroup', () => {
    const selectBlock = extractCssBlock(tokensCss, /\bselect\s*\{[^}]*\}/s);
    expect(selectBlock).not.toBe('');
    expect(selectBlock).toMatch(/background-color:\s*var\(--bg-surface\);/);
    expect(selectBlock).toMatch(/color:\s*var\(--text-primary\);/);

    const optionGroupBlock = extractCssBlock(
      tokensCss,
      /select\s+option,\s*select\s+optgroup\s*\{[^}]*\}/s,
    );
    expect(optionGroupBlock).not.toBe('');
    expect(optionGroupBlock).toMatch(/background-color:\s*var\(--bg-surface\);/);
    expect(optionGroupBlock).toMatch(/color:\s*var\(--text-primary\);/);

    const checkedBlock = extractCssBlock(tokensCss, /select\s+option:checked\s*\{[^}]*\}/s);
    expect(checkedBlock).not.toBe('');
    expect(checkedBlock).toMatch(/background-color:\s*var\(--accent-primary\);/);
    expect(checkedBlock).toMatch(/color:\s*var\(--accent-primary-fg\);/);

    const disabledBlock = extractCssBlock(tokensCss, /select\s+option:disabled\s*\{[^}]*\}/s);
    expect(disabledBlock).not.toBe('');
    expect(disabledBlock).toMatch(/color:\s*var\(--text-muted\);/);
  });

  it('styles App.tsx and AiProviderSettingsPanel.tsx settings <select> controls with explicit semantic surface and text tokens instead of bg-transparent', () => {
    const targets: Array<{
      readonly source: string;
      readonly fileLabel: string;
      readonly selectIds: readonly string[];
    }> = [
      {
        source: appTsx,
        fileLabel: 'App.tsx',
        selectIds: ['sync-provider-select'],
      },
      {
        source: aiProviderSettingsPanelTsx,
        fileLabel: 'AiProviderSettingsPanel.tsx',
        selectIds: [
          'ai-provider-select',
          'ollama-model-select',
          'ai-api-tier-select',
          'global-ai-model-select',
        ],
      },
    ];

    for (const target of targets) {
      for (const id of target.selectIds) {
        const pattern = new RegExp(`<select\\s+id="${id}"[\\s\\S]*?\\n\\s*>`, 'm');
        const match = target.source.match(pattern);
        expect(match, `Expected <select id="${id}"> in ${target.fileLabel}`).not.toBeNull();
        const selectTag = match![0];

        expect(selectTag).not.toContain('bg-transparent');
        expect(selectTag).toContain("backgroundColor: 'var(--bg-surface)'");
        expect(selectTag).toContain("color: 'var(--text-primary)'");
        expect(selectTag).toContain("borderColor: 'var(--border-subtle)'");
      }
    }
  });
});
