import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  formatOllamaModelOptionLabel,
  OllamaToolsWarningPopover,
  resolveWarningPopoverOpenState,
  shouldCloseWarningPopoverOnKeyDown,
  shouldCloseWarningPopoverOnOutsideTarget,
} from '../OllamaToolsWarningPopover';

describe('OllamaToolsWarningPopover (Issue #71)', () => {
  it('formats option label only when supportsTools === false', () => {
    expect(
      formatOllamaModelOptionLabel({
        displayName: 'gemma3:4b (4B)',
        supportsTools: false,
      }),
    ).toBe('gemma3:4b (4B) (sem suporte a ferramentas)');

    expect(
      formatOllamaModelOptionLabel({
        displayName: 'qwen2.5:7b (7B)',
        supportsTools: true,
      }),
    ).toBe('qwen2.5:7b (7B)');

    expect(
      formatOllamaModelOptionLabel({
        displayName: 'legacy:1b (1B)',
        supportsTools: null,
      }),
    ).toBe('legacy:1b (1B)');

    expect(
      formatOllamaModelOptionLabel({
        displayName: 'unknown:1b (1B)',
        supportsTools: undefined,
      }),
    ).toBe('unknown:1b (1B)');
  });

  it('resolves open state from hovered, focused, or pinnedByClick', () => {
    expect(
      resolveWarningPopoverOpenState({ hovered: false, focused: false, pinnedByClick: false }),
    ).toBe(false);
    expect(
      resolveWarningPopoverOpenState({ hovered: true, focused: false, pinnedByClick: false }),
    ).toBe(true);
    expect(
      resolveWarningPopoverOpenState({ hovered: false, focused: true, pinnedByClick: false }),
    ).toBe(true);
    expect(
      resolveWarningPopoverOpenState({ hovered: false, focused: false, pinnedByClick: true }),
    ).toBe(true);
  });

  it('closes on Escape key and outside target click', () => {
    expect(shouldCloseWarningPopoverOnKeyDown('Escape')).toBe(true);
    expect(shouldCloseWarningPopoverOnKeyDown('Enter')).toBe(false);

    const container = {
      contains: (node: Node | null) => node !== null && (node as unknown as string) === 'inside',
    };
    expect(
      shouldCloseWarningPopoverOnOutsideTarget(container, 'inside' as unknown as Node),
    ).toBe(false);
    expect(
      shouldCloseWarningPopoverOnOutsideTarget(container, 'outside' as unknown as Node),
    ).toBe(true);
    expect(shouldCloseWarningPopoverOnOutsideTarget(null, null)).toBe(false);
  });

  it('renders closed trigger with ARIA, warning-triangle SVG, --status-warning, and zero emojis', () => {
    const html = renderToStaticMarkup(<OllamaToolsWarningPopover modelName="gemma3:4b" />);

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Modelo sem suporte a ferramentas');
    expect(html).toContain('var(--status-warning)');
    expect(html).toContain('<svg');
    expect(html).toContain('<path');
    expect(html).not.toContain('role="tooltip"');
    expect(html).not.toContain('⚠️');
  });

  it('renders open tooltip with RAG/PDFs, question bank, performance, staging AI-05, hallucination risk, and recommended models', () => {
    const html = renderToStaticMarkup(
      <OllamaToolsWarningPopover modelName="gemma3:4b" defaultOpen />,
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain('gemma3:4b');
    expect(html).toContain('RAG/PDFs');
    expect(html).toContain('banco de questões');
    expect(html).toContain('desempenho');
    expect(html).toContain('AI-05');
    expect(html).toContain('alucinação');
    expect(html).toContain('qwen2.5');
    expect(html).toContain('llama3.1');
    expect(html).toContain('llama3.2');
  });

  it('renders compact variant with optional Trocar modelo button', () => {
    const onOpenSettings = vi.fn();
    const html = renderToStaticMarkup(
      <OllamaToolsWarningPopover
        compact
        modelName="gemma3:4b"
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(html).toContain('Sem suporte a ferramentas');
    expect(html).toContain('Trocar modelo');
  });
});
