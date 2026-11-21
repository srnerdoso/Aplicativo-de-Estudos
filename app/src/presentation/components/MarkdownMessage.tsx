import React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface MarkdownMessageProps {
  readonly content: string;
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="text-lg font-bold mt-3 mb-1.5 first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-base font-bold mt-3 mb-1.5 first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-bold mt-2.5 mb-1 first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="text-sm font-semibold mt-2 mb-1 first:mt-0">{children}</h4>
  ),
  p: ({ children }) => (
    <p className="my-1.5 first:mt-0 last:mb-0 leading-relaxed">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="list-disc pl-5 my-1.5 space-y-1">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 my-1.5 space-y-1">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote
      className="border-l-2 pl-3 my-2 italic opacity-90"
      style={{ borderColor: 'var(--accent-primary)' }}
    >
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre
      className="my-2 p-3 rounded-lg border overflow-x-auto text-xs leading-relaxed"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        fontFamily: 'var(--app-font-mono)',
      }}
    >
      {children}
    </pre>
  ),
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className && className.includes('language-'));
    if (isBlock) {
      return (
        <code
          className={className}
          style={{ fontFamily: 'var(--app-font-mono)' }}
          {...props}
        >
          {children}
        </code>
      );
    }
    return (
      <code
        className="px-1.5 py-0.5 rounded text-xs border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          fontFamily: 'var(--app-font-mono)',
        }}
        {...props}
      >
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="overflow-x-auto my-2">
      <table
        className="w-full border-collapse text-xs"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead style={{ backgroundColor: 'var(--bg-surface)' }}>{children}</thead>
  ),
  th: ({ children }) => (
    <th
      className="border px-2.5 py-1.5 text-left font-semibold"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td
      className="border px-2.5 py-1.5 align-top"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {children}
    </td>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline font-medium"
      style={{ color: 'var(--accent-primary)' }}
    >
      {children}
    </a>
  ),
  hr: () => (
    <hr className="my-3 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
  ),
};

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ content }) => {
  return (
    <div className="text-sm break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {content}
      </ReactMarkdown>
    </div>
  );
};
