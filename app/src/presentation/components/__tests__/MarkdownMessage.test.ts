import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownMessage } from '../MarkdownMessage';

function renderMarkdown(content: string): string {
  return renderToStaticMarkup(React.createElement(MarkdownMessage, { content }));
}

describe('MarkdownMessage', () => {
  it('renders headings, bold text, unordered lists with list-disc, and ordered lists with list-decimal', () => {
    const md = [
      '### Título Principal',
      '',
      'Texto com **negrito** e *itálico*.',
      '',
      '- item 1',
      '- item 2',
      '',
      '1. passo um',
      '2. passo dois',
    ].join('\n');

    const html = renderMarkdown(md);

    expect(html).toContain('<h3');
    expect(html).toContain('Título Principal</h3>');
    expect(html).toContain('<strong');
    expect(html).toContain('negrito</strong>');
    expect(html).toContain('<ul');
    expect(html).toContain('list-disc');
    expect(html).toContain('<ol');
    expect(html).toContain('list-decimal');
    expect(html).toContain('<li');
    expect(html).not.toContain('### Título Principal');
    expect(html).not.toContain('**negrito**');
  });

  it('renders GFM tables inside an overflow-x-auto wrapper', () => {
    const md = [
      '| Col A | Col B |',
      '|---|---|',
      '| 1 | 2 |',
    ].join('\n');

    const html = renderMarkdown(md);

    expect(html).toContain('overflow-x-auto');
    expect(html).toContain('<table');
    expect(html).toContain('<thead');
    expect(html).toContain('<tbody');
    expect(html).toContain('<th');
    expect(html).toContain('<td');
    expect(html).toContain('Col A');
    expect(html).toContain('Col B');
  });

  it('renders inline code and fenced code blocks into <code> and <pre>', () => {
    const md = [
      'Use `const x = 1` inline.',
      '',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');

    const html = renderMarkdown(md);

    expect(html).toContain('<code');
    expect(html).toContain('<pre');
    expect(html).toContain('const x = 1');
  });

  it('safely neutralizes XSS payloads such as <script> tags and javascript: links', () => {
    const md = `<script>alert('xss')</script>\n\n[evil](javascript:alert(1))`;

    const html = renderMarkdown(md);

    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('href="javascript:');
  });

  it('renders safe external links with target="_blank" and rel="noopener noreferrer"', () => {
    const md = 'Consulte [MDN](https://developer.mozilla.org) para detalhes.';

    const html = renderMarkdown(md);

    expect(html).toContain('<a ');
    expect(html).toContain('href="https://developer.mozilla.org"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('>MDN</a>');
  });
});
