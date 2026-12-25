import { create, StoreApi, UseBoundStore } from "zustand";
import {
  DisciplineDto,
  DisciplineUseCases,
} from "../../application/knowledge";
import { LifecycleStatus } from "../../domain/knowledge";
import { TranslationKey } from "../i18n/pt-br";
import {
  mapDisciplineErrorToKey,
  validateDisciplineName,
} from "./discipline-errors";

export type ThemeMode = "light" | "dark";

export const SIDEBAR_COLLAPSE_MEDIA_QUERY = "(max-width: 1023px)";

export function resolveInitialSidebarCollapsed(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(SIDEBAR_COLLAPSE_MEDIA_QUERY).matches;
}

export interface DisciplinesState {
  readonly items: readonly DisciplineDto[];
  readonly filter: LifecycleStatus;
  readonly selectedId: string | null;
  readonly isLoading: boolean;
  readonly isSubmitting: boolean;
  readonly bannerError: TranslationKey | null;
  readonly fieldError: TranslationKey | null;
  readonly theme: ThemeMode;
  readonly sidebarCollapsed: boolean;

  readonly loadDisciplines: (status?: LifecycleStatus) => Promise<void>;
  readonly setFilter: (filter: LifecycleStatus) => Promise<void>;
  readonly selectDiscipline: (id: string | null) => void;
  readonly createDiscipline: (rawName: string) => Promise<boolean>;
  readonly renameDiscipline: (
    disciplineId: string,
    rawName: string,
  ) => Promise<boolean>;
  readonly trashDiscipline: (disciplineId: string) => Promise<boolean>;
  readonly restoreDiscipline: (disciplineId: string) => Promise<boolean>;
  readonly clearErrors: () => void;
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

export function createDisciplinesStore(
  useCases: DisciplineUseCases,
): DisciplinesStore {
  let loadSeq = 0;

  return create<DisciplinesState>((set, get) => ({
    items: [],
    filter: "active",
    selectedId: null,
    isLoading: false,
    isSubmitting: false,
    bannerError: null,
    fieldError: null,
    theme: "light",
    sidebarCollapsed: resolveInitialSidebarCollapsed(),

    async loadDisciplines(status) {
      const requestSeq = ++loadSeq;
      const targetFilter = status ?? get().filter;
      set({ isLoading: true, bannerError: null });
      try {
        const items = await useCases.list({ status: targetFilter });
        if (requestSeq !== loadSeq) {
          return;
        }
        set((state) => ({
          items,
          filter: targetFilter,
          selectedId: pickSelectedId(items, state.selectedId),
          isLoading: false,
        }));
      } catch (error) {
        if (requestSeq !== loadSeq) {
          return;
        }
        set({
          isLoading: false,
          bannerError: mapDisciplineErrorToKey(error),
        });
      }
    },

    async setFilter(filter) {
      set({ items: [], filter, selectedId: null, fieldError: null });
      await get().loadDisciplines(filter);
    },

    selectDiscipline(id) {
      set({ selectedId: id });
    },

    async createDiscipline(rawName) {
      const validationError = validateDisciplineName(rawName);
      if (validationError !== null) {
        set({ fieldError: validationError });
        return false;
      }

      set({ isSubmitting: true, fieldError: null, bannerError: null });
      try {
        const created = await useCases.create({ name: rawName });
        const requestSeq = ++loadSeq;
        const items = await useCases.list({ status: "active" });
        if (requestSeq === loadSeq) {
          set({
            items,
            filter: "active",
            selectedId: pickSelectedId(items, created.id),
            isSubmitting: false,
          });
        } else {
          set({ isSubmitting: false });
        }
        return true;
      } catch (error) {
        const key = mapDisciplineErrorToKey(error);
        if (
          key === "errors.EMPTY_NODE_NAME" ||
          key === "errors.DUPLICATE_DISCIPLINE_NAME"
        ) {
          set({ isSubmitting: false, fieldError: key });
        } else {
          set({ isSubmitting: false, bannerError: key });
        }
        return false;
      }
    },

    async renameDiscipline(disciplineId, rawName) {
      const validationError = validateDisciplineName(rawName);
      if (validationError !== null) {
        set({ fieldError: validationError });
        return false;
      }

      set({ isSubmitting: true, fieldError: null, bannerError: null });
      try {
        const updated = await useCases.rename({
          disciplineId,
          name: rawName,
        });
        const requestSeq = ++loadSeq;
        const items = await useCases.list({ status: get().filter });
        if (requestSeq === loadSeq) {
          set({
            items,
            selectedId: pickSelectedId(items, updated.id),
            isSubmitting: false,
          });
        } else {
          set({ isSubmitting: false });
        }
        return true;
      } catch (error) {
        const key = mapDisciplineErrorToKey(error);
        if (
          key === "errors.EMPTY_NODE_NAME" ||
          key === "errors.DUPLICATE_DISCIPLINE_NAME"
        ) {
          set({ isSubmitting: false, fieldError: key });
        } else {
          set({ isSubmitting: false, bannerError: key });
        }
        return false;
      }
    },

    async trashDiscipline(disciplineId) {
      set({ isSubmitting: true, bannerError: null, fieldError: null });
      try {
        await useCases.trash({ disciplineId });
        const requestSeq = ++loadSeq;
        const items = await useCases.list({ status: get().filter });
        if (requestSeq === loadSeq) {
          set((state) => ({
            items,
            selectedId: pickSelectedId(items, state.selectedId),
            isSubmitting: false,
          }));
        } else {
          set({ isSubmitting: false });
        }
        return true;
      } catch (error) {
        set({
          isSubmitting: false,
          bannerError: mapDisciplineErrorToKey(error),
        });
        return false;
      }
    },

    async restoreDiscipline(disciplineId) {
      set({ isSubmitting: true, bannerError: null, fieldError: null });
      try {
        await useCases.restore({ disciplineId });
        const requestSeq = ++loadSeq;
        const items = await useCases.list({ status: get().filter });
        if (requestSeq === loadSeq) {
          set((state) => ({
            items,
            selectedId: pickSelectedId(items, state.selectedId),
            isSubmitting: false,
          }));
        } else {
          set({ isSubmitting: false });
        }
        return true;
      } catch (error) {
        set({
          isSubmitting: false,
          bannerError: mapDisciplineErrorToKey(error),
        });
        return false;
      }
    },

    clearErrors() {
      set({ bannerError: null, fieldError: null });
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
  }));
}
