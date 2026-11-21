# Issue #16 — Markdown Rendering in Tutor IA Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render Gemini assistant replies in the **Tutor Pedagógico IA & Skills** chat as rich, XSS-safe formatted Markdown (headings, bold/italic, ordered/unordered lists, GFM tables, blockquotes, inline code, and fenced code blocks) using `react-markdown` + `remark-gfm`.

**Architecture:** Install `react-markdown` and `remark-gfm` in `app/`. Build a dedicated, pure presentation component `app/src/presentation/components/MarkdownMessage.tsx` that wraps `<ReactMarkdown remarkPlugins={[remarkGfm]}>` with theme-aware semantic styling (using CSS custom properties from `tokens.css` so it adapts seamlessly to `light`, `dark`, and `high_contrast` themes, including monospace code blocks and horizontally scrollable tables). Wire `<MarkdownMessage>` into assistant messages in `App.tsx` while keeping user messages rendered as safe plain text (`whitespace-pre-wrap`) and widening assistant chat bubbles (`max-w-2xl`) so tables and code blocks read comfortably.

**Tech Stack:** `react-markdown`, `remark-gfm`, React 19, TypeScript (Strict Mode), Tailwind CSS + Design System CSS tokens, Vitest (`react-dom/server` `renderToStaticMarkup`).

**Spec:** GitHub Issue #16 (`[BUG]: Respostas do Tutor Pedagógico IA exibem Markdown bruto sem renderização`), `AGENTS.md` (Guardrail 1, 5), user decision to adopt `react-markdown` + `remark-gfm`.

## Global Constraints

- Installing `react-markdown` and `remark-gfm` via `pnpm add` on Windows MUST run with `BypassSandbox: true`.
- NEVER use `dangerouslySetInnerHTML` or `rehype-raw` — raw HTML tags inside AI output MUST be escaped/stripped safely by `react-markdown`'s default AST pipeline (XSS protection).
- All visual styles MUST use semantic CSS tokens (`--bg-surface`, `--bg-elevated`, `--text-primary`, `--border-subtle`, `--accent-primary`, `--app-font-mono`) so `light`, `dark`, and `high_contrast` themes stay readable.
- User messages MUST remain plain text (not parsed as arbitrary Markdown).

## Review Focus

1. **XSS / Raw HTML injection in AI reply**: Input containing `<script>alert(1)</script>` or `[click](javascript:alert(1))` MUST NOT render a `<script>` tag or an active `javascript:` `href`.
2. **GFM tables on narrow viewports**: Wide Markdown tables MUST be wrapped in an `overflow-x-auto` container with crisp `--border-subtle` cell borders so they never break the chat container layout.
3. **Code blocks & inline code contrast**: Fenced code blocks (`<pre><code>`) and inline `<code>` MUST use `--app-font-mono`, readable background (`--bg-surface` / `--bg-canvas`), and `overflow-x-auto` in all 3 themes.
4. **Lists & Tailwind preflight reset**: Tailwind v4 Preflight resets `ul`/`ol` list-style to `none`; custom component overrides MUST explicitly apply `list-disc pl-5` (`ul`) and `list-decimal pl-5` (`ol`) so bullets and numbering actually appear!
5. **External links**: Links inside AI responses MUST include `target="_blank"` and `rel="noopener noreferrer"` and use `--accent-primary` with underline for WCAG visibility.

---

### Task 1: Install `react-markdown` and `remark-gfm`

**Files:**
- Modify: `app/package.json`
- Modify: `app/pnpm-lock.yaml`

**Interfaces:**
- Produces: `react-markdown` and `remark-gfm` installed as production dependencies in `app/package.json`.

- [ ] **Step 1: Install packages via `pnpm add`**

Run (with `BypassSandbox: true` on Windows): `cd app && pnpm add react-markdown remark-gfm`
Expected: Dependencies added cleanly to `app/package.json` and `app/pnpm-lock.yaml`.

- [ ] **Step 2: Verify existing tests still pass**

Run: `cd app && pnpm test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add app/package.json app/pnpm-lock.yaml
git commit -m "chore(deps): add react-markdown and remark-gfm for Tutor IA chat rendering (#16)"
```

---

### Task 2: Create `MarkdownMessage` Component & Integrate into Tutor IA Chat (TDD)

**Files:**
- Create: `app/src/presentation/components/MarkdownMessage.tsx`
- Modify: `app/src/App.tsx:780-793` (render `<MarkdownMessage content={msg.content} />` for assistant bubbles, widen bubble to `max-w-2xl`)
- Test: `app/src/presentation/components/__tests__/MarkdownMessage.test.ts` (Create)

**Interfaces:**
- Consumes: `react-markdown`, `remark-gfm`.
- Produces:
  ```ts
  export interface MarkdownMessageProps {
    readonly content: string;
  }
  export const MarkdownMessage: React.FC<MarkdownMessageProps>;
  ```

- [ ] **Step 1: Write failing tests in `app/src/presentation/components/__tests__/MarkdownMessage.test.ts`**

Using `renderToStaticMarkup`:
1. Renders headings (`### Título`), bold (`**negrito**`), unordered lists (`- item 1\n- item 2` with `list-disc`), and ordered lists (`1. passo` with `list-decimal`) into proper HTML tags (`<h3>`, `<strong>`, `<ul>`, `<ol>`, `<li>`) instead of raw `###` or `**` markers.
2. Renders GFM tables (`| Col A | Col B |\n|---|---|\n| 1 | 2 |`) into `<table>`, `<thead>`, `<tbody>`, `<th>`, `<td>` inside an `overflow-x-auto` wrapper.
3. Renders inline code (`` `const x = 1` ``) and fenced code blocks (```` ```ts\nconst x = 1;\n``` ````) into `<code>` and `<pre>`.
4. Safely neutralizes XSS payloads: `<script>alert('xss')</script>` produces zero `<script` tags; `[evil](javascript:alert(1))` does not emit `href="javascript:`.
5. Renders safe links `[MDN](https://developer.mozilla.org)` with `target="_blank"` and `rel="noopener noreferrer"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/components/__tests__/MarkdownMessage.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `MarkdownMessage.tsx` and wire it in `App.tsx`**

1. Create `app/src/presentation/components/MarkdownMessage.tsx`:
   - Use `<ReactMarkdown remarkPlugins={[remarkGfm]} components={...}>` with semantic styling for `h1`..`h4`, `p`, `ul` (`list-disc pl-5`), `ol` (`list-decimal pl-5`), `li`, `strong`, `blockquote`, `code`, `pre`, `table` (wrapped in `<div className="overflow-x-auto my-2">`), `th`, `td`, `a` (`target="_blank" rel="noopener noreferrer"`), and `hr`.
2. In `app/src/App.tsx:780-793`:
   - For `msg.role === 'user'`: render plain text with `whitespace-pre-wrap`.
   - For `msg.role !== 'user'` (assistant/system): render `<MarkdownMessage content={msg.content} />` and use `max-w-2xl` on the message container so formatted content and tables breathe cleanly.
   - Increase chat viewport height slightly (e.g., `h-96` instead of `h-72`) for better readability of formatted tutor answers.

- [ ] **Step 4: Run full Vitest suite**

Run: `cd app && pnpm test`
Expected: PASS (new Markdown tests + all existing tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/MarkdownMessage.tsx app/src/presentation/components/__tests__/MarkdownMessage.test.ts app/src/App.tsx
git commit -m "fix(ui): render Tutor IA responses with react-markdown and remark-gfm (#16)"
```
