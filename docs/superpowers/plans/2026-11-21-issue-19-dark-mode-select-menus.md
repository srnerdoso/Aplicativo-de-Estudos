# Issue #19 — Dark Mode Native `<select>` Dropdown Readability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix illegible `<select>` and `<option>` dropdown popups in dark and high-contrast themes on Windows WebView2/Chromium by applying explicit `color-scheme` declarations and semantic surface/text tokens to native form controls.

**Architecture:** `tokens.css` defines custom CSS variables for `[data-theme="light"]`, `[data-theme="dark"]`, and `[data-theme="high_contrast"]`, but omits `color-scheme` and `<select>`/`<option>` surface rules. On Windows WebView2, native `<select>` popups default to light OS surfaces while inheriting light text color from the dark theme, producing white-on-white unreadable items outside `:hover`. Adding `color-scheme: light` / `color-scheme: dark` per theme plus explicit `select`, `select option`, and `select optgroup` rules using semantic tokens fixes all selects globally across the app, including `App.tsx` Settings selects.

**Tech Stack:** CSS (Design System 3-layer tokens in `tokens.css`), React/TypeScript, Vitest.

**Spec:** GitHub Issue #19 (`[BUG]: Menus dropdown (<select>) ilegíveis no modo escuro`), `docs/StudyApp/architecture/seguranca-observabilidade-ui.md` (Section 4 — WCAG themes).

## Global Constraints

- MUST support all three themes cleanly: `light`, `dark`, and `high_contrast` (WCAG AAA >= 7:1).
- MUST use existing semantic CSS variables (`--bg-surface`, `--bg-elevated`, `--text-primary`, `--text-muted`, `--accent-primary`, `--accent-primary-fg`) — no hardcoded hex colors outside Layer 2 theme definitions.
- MUST NOT break existing layout density (`[data-density]`) or font scale (`--app-font-scale`).

## Review Focus

1. **`[data-theme="high_contrast"]` dropdowns**: High-contrast mode has pure black (`#000000`) canvas and pure white (`#ffffff`) text — it MUST also set `color-scheme: dark` and render options on `--bg-surface` with `--text-primary`.
2. **`[data-theme="light"]` regressions**: Light theme MUST explicitly declare `color-scheme: light` so toggling from `dark` back to `light` restores native light scrollbars/dropdowns cleanly.
3. **Disabled `<select>` and `<option>` states**: Disabled selects (e.g., `#global-ai-model-select` when no API key is configured) must remain readable with subtle contrast rather than disappearing.
4. **Input/textarea/select surfaces in `App.tsx`**: `App.tsx` selects at lines 1012, 1180, 1198 currently use `bg-transparent`; using `style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}` ensures consistent surface contrast even if WebView2 ignores inherited transparency.
5. **Scrollbars & native widgets**: Setting `color-scheme` on `:root, [data-theme="light"]` and `[data-theme="dark"], [data-theme="high_contrast"]` automatically themes native Windows WebView2 scrollbars and form controls coherently.

---

### Task 1: Add `color-scheme` and Semantic `<select>` / `<option>` Rules in `tokens.css` & `App.tsx`

**Files:**
- Modify: `app/src/presentation/design-system/tokens.css:10-76` (add `color-scheme` per theme and form control dark-mode rules at the bottom)
- Modify: `app/src/App.tsx:1012-1025,1180-1211` (replace `bg-transparent` on `<select>` with explicit semantic surface/text tokens)
- Test: `app/src/presentation/design-system/__tests__/tokens.darkSelect.test.ts` (Create)

**Interfaces:**
- Consumes: Existing `tokens.css` theme selectors `[data-theme="light"]`, `[data-theme="dark"]`, `[data-theme="high_contrast"]`.
- Produces: Global CSS styling ensuring every `<select>`, `<option>`, and `<optgroup>` renders with high contrast in all 3 themes.

- [ ] **Step 1: Write failing test verifying `tokens.css` defines `color-scheme` and `<select>`/`<option>` rules**

Create `app/src/presentation/design-system/__tests__/tokens.darkSelect.test.ts` reading `tokens.css` via `fs.readFileSync`:
1. Assert `[data-theme="light"]` block sets `color-scheme: light;`.
2. Assert `[data-theme="dark"]` block sets `color-scheme: dark;`.
3. Assert `[data-theme="high_contrast"]` block sets `color-scheme: dark;`.
4. Assert `tokens.css` defines `select option` (and `optgroup`) with `background-color: var(--bg-surface)` and `color: var(--text-primary)`.
5. Assert `App.tsx` `<select>` controls do not rely on unstyled `bg-transparent` without explicit `color: 'var(--text-primary)'` and `backgroundColor: 'var(--bg-surface)'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/design-system/__tests__/tokens.darkSelect.test.ts`
Expected: FAIL (`color-scheme: dark` and `select option` rules absent).

- [ ] **Step 3: Update `tokens.css` and `App.tsx` `<select>` styles**

1. In `app/src/presentation/design-system/tokens.css`:
   - Add `color-scheme: light;` inside `:root, [data-theme="light"]`.
   - Add `color-scheme: dark;` inside `[data-theme="dark"]` and inside `[data-theme="high_contrast"]`.
   - Add native select contrast rules at the bottom of `tokens.css`:
     ```css
     /* Native Form Controls Theme Parity (Windows WebView2 / Chromium) */
     select {
       background-color: var(--bg-surface);
       color: var(--text-primary);
     }

     select option,
     select optgroup {
       background-color: var(--bg-surface);
       color: var(--text-primary);
     }

     select option:checked {
       background-color: var(--accent-primary);
       color: var(--accent-primary-fg);
     }

     select option:disabled {
       color: var(--text-muted);
     }
     ```
2. In `app/src/App.tsx`:
   - Update the three `<select>` elements (`#sync-provider-select`, `#ai-api-tier-select`, `#global-ai-model-select`) to remove `bg-transparent` and apply `style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}`.

- [ ] **Step 4: Run test suite to verify pass**

Run: `cd app && pnpm test`
Expected: PASS (new dark select test + all existing tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/design-system/tokens.css app/src/presentation/design-system/__tests__/tokens.darkSelect.test.ts app/src/App.tsx
git commit -m "fix(ui): enforce color-scheme and dark/high-contrast styles for native select dropdowns (#19)"
```
