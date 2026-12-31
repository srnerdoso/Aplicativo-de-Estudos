import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { create } from "zustand";
import type { Clock } from "../../../application/shared";
import { t } from "../../i18n/t";
import type {
  DisciplinesState,
  DisciplinesStore,
} from "../../stores/disciplines-store";
import { DisciplinesPage } from "../DisciplinesPage";

function createMockDisciplinesStore(
  overrides: Partial<DisciplinesState> = {},
): DisciplinesStore {
  return create<DisciplinesState>()(() => ({
    items: [],
    filter: "active",
    selectedId: null,
    isLoading: false,
    isSubmitting: false,
    loadError: null,
    bannerError: null,
    fieldError: null,
    restoreFeedback: null,
    loadDisciplines: vi.fn().mockResolvedValue(undefined),
    setFilter: vi.fn().mockResolvedValue(undefined),
    selectDiscipline: vi.fn(),
    createDiscipline: vi.fn().mockResolvedValue(true),
    renameDiscipline: vi.fn().mockResolvedValue(true),
    trashDiscipline: vi.fn().mockResolvedValue(true),
    restoreDiscipline: vi.fn().mockResolvedValue(true),
    dismissRestoreFeedback: vi.fn(),
    viewRestoredInActive: vi.fn().mockResolvedValue(undefined),
    clearErrors: vi.fn(),
    clearLoadError: vi.fn(),
    clearFieldError: vi.fn(),
    clearBannerError: vi.fn(),
    theme: "light",
    sidebarCollapsed: false,
    toggleTheme: vi.fn(),
    toggleSidebar: vi.fn(),
    setSidebarCollapsed: vi.fn(),
    ...overrides,
  }));
}

describe("DisciplinesPage", () => {
  it("triggers a new load when clicking 'Tentar novamente' in the load error state", async () => {
    const user = userEvent.setup();
    const loadDisciplines = vi.fn().mockResolvedValue(undefined);
    const store = createMockDisciplinesStore({
      items: [],
      isLoading: false,
      loadError: "errors.GENERIC",
      loadDisciplines,
    });

    render(<DisciplinesPage store={store} />);

    // Initial mount triggers loadDisciplines once
    expect(loadDisciplines).toHaveBeenCalledTimes(1);

    const retryButton = screen.getByRole("button", {
      name: t("disciplines.loadError.retry"),
    });
    await user.click(retryButton);

    await waitFor(() => {
      expect(loadDisciplines).toHaveBeenCalledTimes(2);
    });
  });

  it("switches to the Ativas tab when clicking 'Ver em Ativas' in restore feedback", async () => {
    const user = userEvent.setup();
    const viewRestoredInActive = vi.fn().mockResolvedValue(undefined);
    const store = createMockDisciplinesStore({
      filter: "trashed",
      restoreFeedback: {
        disciplineId: "disc-1",
        disciplineName: "Direito Penal",
      },
      viewRestoredInActive,
    });

    render(<DisciplinesPage store={store} />);

    const viewInActiveButton = screen.getByRole("button", {
      name: t("disciplines.restoreFeedback.viewInActive"),
    });
    await user.click(viewInActiveButton);

    expect(viewRestoredInActive).toHaveBeenCalledTimes(1);
  });

  it("renders the retention label in the Lixeira tab", () => {
    const fixedClock: Clock = {
      nowIso: () => "2026-01-10T12:00:00.000Z",
    };
    const store = createMockDisciplinesStore({
      filter: "trashed",
      items: [
        {
          id: "disc-trashed-1",
          name: "Direito Tributário",
          status: "trashed",
          trashedAt: "2026-01-05T12:00:00.000Z",
          trashBatchId: "batch-1",
        },
      ],
    });

    render(<DisciplinesPage store={store} clock={fixedClock} />);

    // 30 days retention - 5 days elapsed = 25 days remaining
    expect(
      screen.getByText(t("disciplines.retention.daysRemaining", { count: 25 })),
    ).toBeInTheDocument();
  });
});
