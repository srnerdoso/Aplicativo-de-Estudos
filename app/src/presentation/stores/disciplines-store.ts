import { create, StoreApi, UseBoundStore } from "zustand";
import {
  DisciplineDto,
  DisciplineUseCases,
  SubjectDto,
  SubjectUseCases,
} from "../../application/knowledge";
import { LifecycleStatus } from "../../domain/knowledge";
import { TranslationKey } from "../i18n/pt-br";
import { clearFormDraft } from "../lib/form-draft-storage";
import {
  KnowledgeNodeSelection,
  buildTrashTreeRoots,
} from "../lib/knowledge-tree";
import {
  mapDisciplineErrorToKey,
  validateDisciplineName,
} from "./discipline-errors";

export type ThemeMode = "light" | "dark";

export const SIDEBAR_COLLAPSE_MEDIA_QUERY = "(max-width: 1023px)";
export const DISCIPLINE_CREATE_DRAFT_KEY = "discipline:create";

export function getDisciplineRenameDraftKey(disciplineId: string): string {
  return `discipline:rename:${disciplineId}`;
}

export function resolveInitialSidebarCollapsed(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(SIDEBAR_COLLAPSE_MEDIA_QUERY).matches;
}

export interface RestoreFeedback {
  readonly disciplineId: string;
  readonly disciplineName: string;
}

export interface DisciplinesState {
  readonly items: readonly DisciplineDto[];
  readonly subjects: readonly SubjectDto[];
  readonly disciplineNamesById: Readonly<Record<string, string>>;
  readonly filter: LifecycleStatus;
  readonly selectedId: string | null;
  readonly selectedNode: KnowledgeNodeSelection | null;
  readonly expandedIds: readonly string[];
  readonly isLoading: boolean;
  readonly isSubmitting: boolean;
  readonly loadError: TranslationKey | null;
  readonly bannerError: TranslationKey | null;
  readonly fieldError: TranslationKey | null;
  readonly restoreFeedback: RestoreFeedback | null;
  readonly theme: ThemeMode;
  readonly sidebarCollapsed: boolean;

  readonly loadDisciplines: (status?: LifecycleStatus) => Promise<void>;
  readonly setFilter: (filter: LifecycleStatus) => Promise<void>;
  readonly selectDiscipline: (id: string | null) => void;
  readonly selectNode: (node: KnowledgeNodeSelection | null) => void;
  readonly toggleExpanded: (id: string) => void;
  readonly createDiscipline: (rawName: string) => Promise<boolean>;
  readonly renameDiscipline: (
    disciplineId: string,
    rawName: string,
  ) => Promise<boolean>;
  readonly trashDiscipline: (disciplineId: string) => Promise<boolean>;
  readonly restoreDiscipline: (disciplineId: string) => Promise<boolean>;
  readonly dismissRestoreFeedback: () => void;
  readonly viewRestoredInActive: () => Promise<void>;
  readonly clearErrors: () => void;
  readonly clearLoadError: () => void;
  readonly clearFieldError: () => void;
  readonly clearBannerError: () => void;
  readonly toggleTheme: () => void;
  readonly toggleSidebar: () => void;
  readonly setSidebarCollapsed: (collapsed: boolean) => void;
}

export type DisciplinesStore = UseBoundStore<StoreApi<DisciplinesState>>;

function pickSelectedId(
  items: readonly DisciplineDto[],
  currentSelectedId: string | null,
): string | null {
  if (
    currentSelectedId !== null &&
    items.some((item) => item.id === currentSelectedId)
  ) {
    return currentSelectedId;
  }
  return items[0]?.id ?? null;
}

function isNameFieldError(key: TranslationKey): boolean {
  return (
    key === "errors.EMPTY_NODE_NAME" ||
    key === "errors.INVALID_NODE_NAME" ||
    key === "errors.NODE_NAME_TOO_LONG" ||
    key === "errors.DUPLICATE_DISCIPLINE_NAME"
  );
}

function pickSelectedNode(
  filter: LifecycleStatus,
  items: readonly DisciplineDto[],
  subjects: readonly SubjectDto[],
  disciplineNamesById: Readonly<Record<string, string>>,
  currentSelectedNode: KnowledgeNodeSelection | null,
  preferredDisciplineId?: string,
): KnowledgeNodeSelection | null {
  if (preferredDisciplineId !== undefined) {
    if (items.some((item) => item.id === preferredDisciplineId)) {
      return { kind: "discipline", id: preferredDisciplineId };
    }
  }

  if (currentSelectedNode !== null) {
    if (
      currentSelectedNode.kind === "discipline" &&
      items.some((item) => item.id === currentSelectedNode.id)
    ) {
      return currentSelectedNode;
    }
    if (
      currentSelectedNode.kind === "subject" &&
      subjects.some((item) => item.id === currentSelectedNode.id)
    ) {
      return currentSelectedNode;
    }
  }

  if (filter === "trashed" && subjects.length > 0) {
    const roots = buildTrashTreeRoots(items, subjects, disciplineNamesById);
    const firstRoot = roots[0];
    if (!firstRoot) {
      return null;
    }
    return firstRoot.kind === "discipline"
      ? { kind: "discipline", id: firstRoot.discipline.id }
      : { kind: "subject", id: firstRoot.subject.id };
  }

  return items[0] ? { kind: "discipline", id: items[0].id } : null;
}

const emptySubjectUseCases: SubjectUseCases = {
  list: async () => [],
};

export function createDisciplinesStore(
  useCases: DisciplineUseCases,
  subjectUseCases: SubjectUseCases = emptySubjectUseCases,
): DisciplinesStore {
  let loadSeq = 0;

  return create<DisciplinesState>((set, get) => {
    async function reloadAfterCommit(
      targetStatus: LifecycleStatus,
      onSuccess: (
        items: readonly DisciplineDto[],
        subjects: readonly SubjectDto[],
        disciplineNamesById: Readonly<Record<string, string>>,
      ) => void,
    ): Promise<void> {
      const requestSeq = ++loadSeq;
      try {
        const [items, subjects] = await Promise.all([
          useCases.list({ status: targetStatus }),
          subjectUseCases.list({ status: targetStatus }),
        ]);
        if (requestSeq !== loadSeq) {
          set({ isSubmitting: false });
          return;
        }
        const activeForNames =
          targetStatus === "trashed" && subjects.length > 0
            ? await useCases.list({ status: "active" })
            : ([] as readonly DisciplineDto[]);
        if (requestSeq !== loadSeq) {
          set({ isSubmitting: false });
          return;
        }
        const disciplineNamesById: Record<string, string> = {};
        for (const d of activeForNames) {
          disciplineNamesById[d.id] = d.name;
        }
        for (const d of items) {
          disciplineNamesById[d.id] = d.name;
        }
        onSuccess(items, subjects, disciplineNamesById);
      } catch {
        if (requestSeq === loadSeq) {
          set({
            isSubmitting: false,
            bannerError: "errors.RELOAD_AFTER_MUTATION",
          });
        } else {
          set({ isSubmitting: false });
        }
      }
    }

    async function runLoad(
      targetFilter: LifecycleStatus,
      options?: {
        readonly preferredSelectedId?: string;
        readonly initialPatch?: Partial<DisciplinesState>;
      },
    ): Promise<void> {
      const requestSeq = ++loadSeq;
      set({
        ...options?.initialPatch,
        isLoading: true,
        loadError: null,
      });
      try {
        const [items, subjects] = await Promise.all([
          useCases.list({ status: targetFilter }),
          subjectUseCases.list({ status: targetFilter }),
        ]);
        if (requestSeq !== loadSeq) {
          return;
        }
        const activeForNames =
          targetFilter === "trashed" && subjects.length > 0
            ? await useCases.list({ status: "active" })
            : ([] as readonly DisciplineDto[]);
        if (requestSeq !== loadSeq) {
          return;
        }
        const disciplineNamesById: Record<string, string> = {};
        for (const d of activeForNames) {
          disciplineNamesById[d.id] = d.name;
        }
        for (const d of items) {
          disciplineNamesById[d.id] = d.name;
        }
        set((state) => {
          const nextNode = pickSelectedNode(
            targetFilter,
            items,
            subjects,
            disciplineNamesById,
            state.selectedNode,
            options?.preferredSelectedId,
          );
          return {
            items,
            subjects,
            disciplineNamesById,
            filter: targetFilter,
            selectedNode: nextNode,
            selectedId:
              nextNode?.kind === "discipline" ? nextNode.id : null,
            isLoading: false,
            loadError: null,
            bannerError:
              state.bannerError === "errors.RELOAD_AFTER_MUTATION"
                ? null
                : state.bannerError,
          };
        });
      } catch (error) {
        if (requestSeq !== loadSeq) {
          return;
        }
        set({
          isLoading: false,
          loadError: mapDisciplineErrorToKey(error),
        });
      }
    }

    return {
      items: [],
      subjects: [],
      disciplineNamesById: {},
      filter: "active",
      selectedId: null,
      selectedNode: null,
      expandedIds: [],
      isLoading: false,
      isSubmitting: false,
      loadError: null,
      bannerError: null,
      fieldError: null,
      restoreFeedback: null,
      theme: "light",
      sidebarCollapsed: resolveInitialSidebarCollapsed(),

      async loadDisciplines(status) {
        await runLoad(status ?? get().filter);
      },

      async setFilter(filter) {
        set((state) => ({
          items: [],
          subjects: [],
          disciplineNamesById: {},
          filter,
          selectedId: null,
          selectedNode: null,
          expandedIds: [],
          fieldError: null,
          loadError: null,
          restoreFeedback:
            filter === "active" ? null : state.restoreFeedback,
        }));
        await get().loadDisciplines(filter);
      },

      selectDiscipline(id) {
        set({
          selectedId: id,
          selectedNode: id !== null ? { kind: "discipline", id } : null,
        });
      },

      selectNode(node) {
        set({
          selectedNode: node,
          selectedId: node?.kind === "discipline" ? node.id : null,
        });
      },

      toggleExpanded(id) {
        set((state) => {
          const exists = state.expandedIds.includes(id);
          return {
            expandedIds: exists
              ? state.expandedIds.filter((item) => item !== id)
              : [...state.expandedIds, id],
          };
        });
      },

      async createDiscipline(rawName) {
        if (get().isSubmitting) {
          return false;
        }

        const validationError = validateDisciplineName(rawName);
        if (validationError !== null) {
          set({ fieldError: validationError });
          return false;
        }

        set({ isSubmitting: true, fieldError: null, bannerError: null });
        let created: DisciplineDto;
        try {
          created = await useCases.create({ name: rawName });
        } catch (error) {
          const key = mapDisciplineErrorToKey(error);
          if (isNameFieldError(key)) {
            set({ isSubmitting: false, fieldError: key });
          } else {
            set({ isSubmitting: false, bannerError: key });
          }
          return false;
        }

        clearFormDraft(DISCIPLINE_CREATE_DRAFT_KEY);
        await reloadAfterCommit(
          "active",
          (items, subjects, disciplineNamesById) => {
            const nextId = pickSelectedId(items, created.id);
            set({
              items,
              subjects,
              disciplineNamesById,
              filter: "active",
              selectedId: nextId,
              selectedNode:
                nextId !== null ? { kind: "discipline", id: nextId } : null,
              expandedIds: get().filter === "trashed" ? [] : get().expandedIds,
              isSubmitting: false,
              loadError: null,
              restoreFeedback: null,
            });
          },
        );
        return true;
      },

      async renameDiscipline(disciplineId, rawName) {
        if (get().isSubmitting) {
          return false;
        }

        const validationError = validateDisciplineName(rawName);
        if (validationError !== null) {
          set({ fieldError: validationError });
          return false;
        }

        set({ isSubmitting: true, fieldError: null, bannerError: null });
        let updated: DisciplineDto;
        try {
          updated = await useCases.rename({
            disciplineId,
            name: rawName,
          });
        } catch (error) {
          const key = mapDisciplineErrorToKey(error);
          if (isNameFieldError(key)) {
            set({ isSubmitting: false, fieldError: key });
          } else {
            set({ isSubmitting: false, bannerError: key });
          }
          return false;
        }

        clearFormDraft(getDisciplineRenameDraftKey(disciplineId));
        await reloadAfterCommit(
          get().filter,
          (items, subjects, disciplineNamesById) => {
            const nextId = pickSelectedId(items, updated.id);
            set({
              items,
              subjects,
              disciplineNamesById,
              selectedId: nextId,
              selectedNode:
                nextId !== null ? { kind: "discipline", id: nextId } : null,
              isSubmitting: false,
              loadError: null,
            });
          },
        );
        return true;
      },

      async trashDiscipline(disciplineId) {
        if (get().isSubmitting) {
          return false;
        }

        set({ isSubmitting: true, bannerError: null, fieldError: null });
        try {
          await useCases.trash({ disciplineId });
        } catch (error) {
          set({
            isSubmitting: false,
            bannerError: mapDisciplineErrorToKey(error),
          });
          return false;
        }

        clearFormDraft(getDisciplineRenameDraftKey(disciplineId));
        await reloadAfterCommit(
          get().filter,
          (items, subjects, disciplineNamesById) => {
            set((state) => {
              const nextNode = pickSelectedNode(
                state.filter,
                items,
                subjects,
                disciplineNamesById,
                state.selectedNode,
              );
              return {
                items,
                subjects,
                disciplineNamesById,
                selectedNode: nextNode,
                selectedId:
                  nextNode?.kind === "discipline" ? nextNode.id : null,
                isSubmitting: false,
                loadError: null,
              };
            });
          },
        );
        return true;
      },

      async restoreDiscipline(disciplineId) {
        if (get().isSubmitting) {
          return false;
        }

        set({
          isSubmitting: true,
          bannerError: null,
          fieldError: null,
          restoreFeedback: null,
        });
        let restored: DisciplineDto;
        try {
          restored = await useCases.restore({ disciplineId });
        } catch (error) {
          set({
            isSubmitting: false,
            bannerError: mapDisciplineErrorToKey(error),
          });
          return false;
        }

        set({
          restoreFeedback: {
            disciplineId: restored.id,
            disciplineName: restored.name,
          },
        });
        await reloadAfterCommit(
          get().filter,
          (items, subjects, disciplineNamesById) => {
            set((state) => {
              const nextNode = pickSelectedNode(
                state.filter,
                items,
                subjects,
                disciplineNamesById,
                state.selectedNode,
              );
              return {
                items,
                subjects,
                disciplineNamesById,
                selectedNode: nextNode,
                selectedId:
                  nextNode?.kind === "discipline" ? nextNode.id : null,
                isSubmitting: false,
                loadError: null,
              };
            });
          },
        );
        return true;
      },

      dismissRestoreFeedback() {
        set({ restoreFeedback: null });
      },

      async viewRestoredInActive() {
        const feedback = get().restoreFeedback;
        if (feedback === null) {
          return;
        }

        const targetId = feedback.disciplineId;
        await runLoad("active", {
          preferredSelectedId: targetId,
          initialPatch: {
            restoreFeedback: null,
            items: [],
            subjects: [],
            disciplineNamesById: {},
            filter: "active",
            selectedId: null,
            selectedNode: null,
            expandedIds: [],
            fieldError: null,
          },
        });
      },

      clearErrors() {
        set({ bannerError: null, fieldError: null });
      },

      clearLoadError() {
        set({ loadError: null });
      },

      clearFieldError() {
        set({ fieldError: null });
      },

      clearBannerError() {
        set({ bannerError: null });
      },

      toggleTheme() {
        set((state) => ({
          theme: state.theme === "light" ? "dark" : "light",
        }));
      },

      toggleSidebar() {
        set((state) => ({
          sidebarCollapsed: !state.sidebarCollapsed,
        }));
      },

      setSidebarCollapsed(collapsed) {
        set({ sidebarCollapsed: collapsed });
      },
    };
  });
}
