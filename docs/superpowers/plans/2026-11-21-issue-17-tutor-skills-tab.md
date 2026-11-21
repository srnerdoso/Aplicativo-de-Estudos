# Issue #17 — Dedicated Skills Tab & Management Panel in Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dedicated **Skills** tab inside **Tutor Pedagógico IA & Skills** (`BC-05`) so users can view all registered/built-in skills (name, slug, description, target specialist agent, closed-catalog allowed tools, prompt template, enabled/disabled status), toggle them on/off persistently in SQLite, and register custom skills validated by domain invariants (`AI-06`, `AI-07`).

**Architecture:** The SQLite schema (`skills` table in `V001__initial_schema.sql`) already has an `enabled INTEGER` column and `SqliteSkillRepository` persists skills, while `Skill` in `AiDomainModels.ts` did not yet model the `enabled` toggle or expose `listSkills`/`toggleSkillEnabled` in `AiApplicationService`. We add `enabled` (defaulting to `true`, backward-compatible) to `Skill` + `SqliteSkillRepository`, add `listSkills()`, `toggleSkillEnabled()`, and idempotent `ensureBuiltinSkills()` (seeding 3 pedagogical built-in skills strictly using `ToolExecutionGuard.ALLOWED_TOOLS`) to `AiApplicationService`, expose skills state/actions on `createSupportingFlowsStore`, build a dedicated `TutorSkillsPanel.tsx` component, and add accessible **"Chat com Tutor"** / **"Skills"** tabs in `App.tsx`.

**Tech Stack:** TypeScript (Strict Mode), DDD Domain + UnitOfWork (`BC-05`), SQLite (`SqliteSkillRepository`), React 19, Zustand, Vitest (`react-dom/server` `renderToStaticMarkup`).

**Spec:** GitHub Issue #17 (`[FEATURE]: Adicionar aba dedicada para visualização e gerenciamento de Skills no Tutor IA`), `AGENTS.md` (Guardrails 1, 2, 5), `docs/StudyApp/architecture/arquitetura-ia-skills.md` (`AI-01`..`AI-12`, `ToolExecutionGuard`).

## Global Constraints

- `app/src/domain/ai/` MUST remain 100% pure TypeScript with zero UI/SQLite/Tauri imports (Guardrail 1).
- Every write mutation (`registerSkill`, `toggleSkillEnabled`, `ensureBuiltinSkills`) MUST run inside `this.uow.execute(...)` (Guardrail 2).
- Every skill's `manifest.allowedTools` MUST be validated against `ToolExecutionGuard.ALLOWED_TOOLS` (`read_pdf`, `search_documents`, `get_question`, `search_questions`, `get_performance`) — enforcing invariant `AI-06` (`RN-13`).
- `Skill.create` and `Skill.reconstitute` MUST remain backward-compatible with all existing tests by defaulting `enabled?: boolean` to `true`.

## Review Focus

1. **Duplicate slug registration**: Attempting to register a custom skill with a slug that already exists (case-insensitive / trimmed) MUST fail cleanly with a clear error message instead of silently overwriting a built-in skill or crashing with a raw SQLite constraint error.
2. **Unauthorized tool in manifest (`AI-06`)**: Attempting to create a skill requesting any tool outside `ToolExecutionGuard.ALLOWED_TOOLS` MUST throw `InvariantViolationException('AI-06', ...)` and display the error cleanly in the UI.
3. **Idempotent built-in seeding**: Calling `ensureBuiltinSkills()` / `loadSkills()` multiple times (across app restarts or tab switches) MUST NOT duplicate built-in skills or reset a user's `enabled: false` preference on an existing built-in skill.
4. **Active skills awareness in Tutor chat**: Enabled skills targeting `'tutor'` can be displayed/summarized cleanly, and toggling a skill updates both Zustand state and SQLite `skills.enabled` persistently.
5. **Accessible tab navigation**: The **Chat com Tutor** and **Skills** tabs MUST use `role="tablist"`, `role="tab"`, `aria-selected`, and `role="tabpanel"` with clear visual active state across `light`, `dark`, and `high_contrast` themes.

---

### Task 1: Add `enabled` Support to `Skill` Aggregate & `SqliteSkillRepository` (TDD)

**Files:**
- Modify: `app/src/domain/ai/AiDomainModels.ts:98-204`
- Modify: `app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts:147-257`
- Test: `app/src/domain/ai/__tests__/SkillEnabled.test.ts` (Create)
- Test: `app/src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts` (add `enabled` persistence assertion if file exists, or create)

**Interfaces:**
- Consumes: `ToolExecutionGuard.ALLOWED_TOOLS`, `LifecycleState`, `SyncMetadata`.
- Produces:
  - `Skill.create({ ..., enabled?: boolean })` (defaults to `true`)
  - `Skill.reconstitute({ ..., enabled?: boolean })` (defaults to `true`)
  - `skill.enabled: boolean` getter
  - `skill.setEnabled(enabled: boolean): void`

- [ ] **Step 1: Write failing tests in `app/src/domain/ai/__tests__/SkillEnabled.test.ts`**

Test cases:
1. `Skill.create` defaults `enabled` to `true` and preserves explicit `enabled: false`.
2. `skill.setEnabled(false)` and `skill.setEnabled(true)` toggle `skill.enabled`, and `skill.clone()` preserves `enabled`.
3. `SqliteSkillRepository.save` writes `skill.enabled ? 1 : 0` to column `enabled` (instead of hardcoded `1`), and `mapRowToEntity` reconstitutes `enabled: Boolean(row.enabled)`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/domain/ai/__tests__/SkillEnabled.test.ts`
Expected: FAIL (`enabled` property / `setEnabled` not defined).

- [ ] **Step 3: Update `Skill` in `AiDomainModels.ts` and `SqliteSkillRepository` in `SqliteAiRepositories.ts`**

1. In `AiDomainModels.ts`:
   - Add `private _enabled: boolean` to `Skill` (default `true` in `create` and `reconstitute`).
   - Add `get enabled(): boolean` and `public setEnabled(enabled: boolean): void`.
   - Preserve `_enabled` in `clone()`.
2. In `SqliteAiRepositories.ts`:
   - Pass `skill.enabled ? 1 : 0` in `SqliteSkillRepository.save` (line 185).
   - Pass `enabled: Boolean(row.enabled)` in `SqliteSkillRepository.mapRowToEntity` (line 246).

- [ ] **Step 4: Run tests to verify pass**

Run: `cd app && pnpm test src/domain/ai src/infrastructure/repositories/ai`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/AiDomainModels.ts app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts app/src/domain/ai/__tests__/SkillEnabled.test.ts
git commit -m "feat(ai): add persistent enabled state to Skill aggregate and SqliteSkillRepository (#17)"
```

---

### Task 2: Add `listSkills`, `toggleSkillEnabled`, and Idempotent `ensureBuiltinSkills` to `AiApplicationService` & Store (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts`
- Test: `app/src/presentation/stores/__tests__/TutorSkillsStore.test.ts` (Create)

**Interfaces:**
- Consumes: `Skill`, `ISkillRepository`, `IUnitOfWork` from Task 1.
- Produces:
  - `AiApplicationService.listSkills(): Promise<Skill[]>`
  - `AiApplicationService.ensureBuiltinSkills(): Promise<Skill[]>` (idempotently seeds 3 built-in skills if absent by slug: `tutor-socratico`, `explicador-rag`, `analista-pontos-fracos`)
  - `AiApplicationService.toggleSkillEnabled(skillId: string, enabled: boolean): Promise<Skill>`
  - Duplicate-slug guard inside `AiApplicationService.registerSkill`
  - On `SupportingFlowsState`:
    - `skills: ReadonlyArray<Skill>`
    - `isLoadingSkills: boolean`
    - `skillsError: string | null`
    - `loadSkills(): Promise<void>`
    - `toggleSkillEnabled(skillId: string, enabled: boolean): Promise<void>`
    - `registerSkill(input: { name: string; slug: string; description: string; targetAgent: SpecialistAgentRole; systemPromptTemplate: string; allowedTools: ReadonlyArray<string> }): Promise<void>`

- [ ] **Step 1: Write failing tests in `app/src/presentation/stores/__tests__/TutorSkillsStore.test.ts`**

Test cases:
1. `store.getState().loadSkills()` seeds the 3 built-in skills on first run and populates `skills` with length 3; calling `loadSkills()` a second time keeps length 3 without resetting toggles.
2. `store.getState().toggleSkillEnabled(id, false)` persists `enabled: false` and updates `skills` in store.
3. `store.getState().registerSkill(...)` creates a custom skill (`isBuiltin: false`) and appends it to `skills`.
4. Registering a skill with a duplicate slug or an unauthorized tool sets `skillsError` and rejects cleanly without corrupting state.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/stores/__tests__/TutorSkillsStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `AiApplicationService` skill use cases and `createSupportingFlowsStore` actions**

1. In `AiUseCases.ts`:
   - Export `BUILTIN_SKILLS_SEED` (3 skills using strictly valid `SpecialistAgentRole` and `ToolExecutionGuard.ALLOWED_TOOLS`).
   - Add `listSkills()`, `ensureBuiltinSkills()` (inside `uow.execute`, checking `findBySlug` before inserting each built-in), `toggleSkillEnabled(skillId, enabled)` (inside `uow.execute`), and duplicate-slug check in `registerSkill`.
2. In `createSupportingFlowsStore.ts`:
   - Add `skills`, `isLoadingSkills`, `skillsError`, `loadSkills`, `toggleSkillEnabled`, `registerSkill`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd app && pnpm test src/presentation/stores/__tests__/TutorSkillsStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/stores/__tests__/TutorSkillsStore.test.ts
git commit -m "feat(ai): add skill listing, built-in seeding, toggle, and custom registration use cases (#17)"
```

---

### Task 3: Create `TutorSkillsPanel` Component & Add **Chat / Skills** Tabs in `App.tsx` (TDD)

**Files:**
- Create: `app/src/presentation/components/TutorSkillsPanel.tsx`
- Modify: `app/src/App.tsx` (add `tutorTab: 'chat' | 'skills'` state, `useEffect` calling `loadSkills()` when entering `ai_tutor`, accessible tablist header, and render `<TutorSkillsPanel />` when `tutorTab === 'skills'`)
- Test: `app/src/presentation/components/__tests__/TutorSkillsPanel.test.ts` (Create)

**Interfaces:**
- Consumes: `Skill`, `SpecialistAgentRole`, `ToolExecutionGuard.ALLOWED_TOOLS` and store actions from Task 2.
- Produces:
  ```ts
  export interface TutorSkillsPanelProps {
    skills: ReadonlyArray<Skill>;
    isLoading: boolean;
    error: string | null;
    onToggleEnabled: (skillId: string, enabled: boolean) => Promise<void>;
    onRegisterSkill: (input: {
      name: string;
      slug: string;
      description: string;
      targetAgent: SpecialistAgentRole;
      systemPromptTemplate: string;
      allowedTools: ReadonlyArray<string>;
    }) => Promise<void>;
  }
  export const TutorSkillsPanel: React.FC<TutorSkillsPanelProps>;
  ```

- [ ] **Step 1: Write failing tests in `app/src/presentation/components/__tests__/TutorSkillsPanel.test.ts`**

Using `renderToStaticMarkup`:
1. Renders skill cards showing name, slug, description, target agent badge, allowed tools chips, built-in vs custom badge, and active/inactive toggle button.
2. Renders empty state when `skills` is empty and not loading.
3. Renders loading state when `isLoading === true` and `role="alert"` when `error` is non-null.
4. Renders the closed tool catalog checkboxes (`read_pdf`, `search_documents`, `get_question`, `search_questions`, `get_performance`) in the **"Nova Skill"** form.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/components/__tests__/TutorSkillsPanel.test.ts`
Expected: FAIL (module does not exist).

- [ ] **Step 3: Implement `TutorSkillsPanel.tsx` and wire tabs into `App.tsx`**

1. Create `app/src/presentation/components/TutorSkillsPanel.tsx`:
   - Summary bar showing total skills and active count.
   - Grid/list of skill cards with expandable/visible prompt template preview, target agent label, allowed tools chips, `Builtin` / `Custom` badge, and toggle button (`Ativa` / `Inativa`).
   - Collapsible or clean inline **"Nova Skill Customizada"** form with name, auto-generated/editable slug, description, targetAgent `<select>`, systemPromptTemplate `<textarea>`, and checkboxes restricted to `ToolExecutionGuard.ALLOWED_TOOLS`.
2. In `app/src/App.tsx`:
   - Add `const [tutorTab, setTutorTab] = useState<'chat' | 'skills'>('chat');`.
   - Hydrate skills (`supportingStore.getState().loadSkills()`) on mount / when visiting `ai_tutor`.
   - Inside `case 'ai_tutor':`, render an accessible `role="tablist"` with two `role="tab"` buttons: **"Chat com Tutor"** and **"Skills (N)"**, rendering the chat `role="tabpanel"` or `<TutorSkillsPanel />` accordingly.

- [ ] **Step 4: Run full Vitest suite**

Run: `cd app && pnpm test`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/TutorSkillsPanel.tsx app/src/presentation/components/__tests__/TutorSkillsPanel.test.ts app/src/App.tsx
git commit -m "feat(ui): add dedicated Skills tab and management panel to Tutor IA (#17)"
```
