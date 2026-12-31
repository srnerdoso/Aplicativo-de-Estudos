import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../../../application/shared";
import { t } from "../../i18n/t";
import { createDisciplinesStore } from "../../stores/disciplines-store";
import { DisciplinesPage } from "../DisciplinesPage";

type DisciplineUseCases = Parameters<typeof createDisciplinesStore>[0];

function createTestUseCases(
  overrides: Partial<DisciplineUseCases> = {},
): DisciplineUseCases {
  return {
    list: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({
      id: "disc-1",
      name: "Direito Constitucional",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    }),
    rename: vi.fn().mockResolvedValue({
      id: "disc-1",
      name: "Direito Constitucional",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    }),
    trash: vi.fn().mockResolvedValue(undefined),
    restore: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("DisciplinesPage", () => {
  it("triggers a new load when clicking 'Tentar novamente' in the load error state", async () => {
    const user = userEvent.setup();
    const list = vi
      .fn()
      .mockRejectedValueOnce(new Error("network failure"))
      .mockResolvedValueOnce([
        {
          id: "disc-1",
          name: "Direito Constitucional",
          status: "active",
          trashedAt: null,
          trashBatchId: null,
        },
      ]);
    const store = createDisciplinesStore(createTestUseCases({ list }));

    render(<DisciplinesPage store={store} />);

    const retryButton = await screen.findByRole("button", {
      name: t("disciplines.loadError.retry"),
    });
    expect(list).toHaveBeenCalledTimes(1);

    await user.click(retryButton);

    await waitFor(() => {
      expect(list).toHaveBeenCalledTimes(2);
      expect(
        screen.getAllByText("Direito Constitucional").length,
      ).toBeGreaterThan(0);
    });
  });

  it("switches to the Ativas tab when clicking 'Ver em Ativas' in restore feedback", async () => {
    const user = userEvent.setup();
    const trashedDiscipline = {
      id: "disc-1",
      name: "Direito Penal",
      status: "trashed" as const,
      trashedAt: "2026-01-05T12:00:00.000Z",
      trashBatchId: "batch-1",
    };
    const activeDiscipline = {
      id: "disc-1",
      name: "Direito Penal",
      status: "active" as const,
      trashedAt: null,
      trashBatchId: null,
    };
    let isRestored = false;
    const list = vi.fn().mockImplementation(
      async (input?: { readonly status?: string }) => {
        if (input?.status === "trashed") {
          return isRestored ? [] : [trashedDiscipline];
        }
        return isRestored ? [activeDiscipline] : [];
      },
    );
    const restore = vi.fn().mockImplementation(async () => {
      isRestored = true;
      return activeDiscipline;
    });
    const store = createDisciplinesStore(createTestUseCases({ list, restore }));

    render(<DisciplinesPage store={store} />);

    const trashTab = screen.getByRole("tab", {
      name: t("disciplines.tabs.trashed"),
    });
    await user.click(trashTab);

    await screen.findAllByText("Direito Penal");
    await store.getState().restoreDiscipline("disc-1");

    const viewInActiveButton = await screen.findByRole("button", {
      name: t("disciplines.restoreFeedback.viewInActive"),
    });
    await user.click(viewInActiveButton);

    const activeTab = screen.getByRole("tab", {
      name: t("disciplines.tabs.active"),
    });

    await waitFor(() => {
      expect(activeTab).toHaveAttribute("aria-selected", "true");
      expect(trashTab).toHaveAttribute("aria-selected", "false");
      expect(
        screen.getByText(t("disciplines.list.headerActive")),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: t("disciplines.restoreFeedback.viewInActive"),
        }),
      ).not.toBeInTheDocument();
      expect(
        screen.getAllByText("Direito Penal").length,
      ).toBeGreaterThan(0);
    });
  });

  it("renders the retention label in the Lixeira tab", async () => {
    const fixedClock: Clock = {
      nowIso: () => "2026-01-10T12:00:00.000Z",
    };
    const list = vi.fn().mockResolvedValue([
      {
        id: "disc-trashed-1",
        name: "Direito Tributário",
        status: "trashed" as const,
        trashedAt: "2026-01-05T12:00:00.000Z",
        trashBatchId: "batch-1",
      },
    ]);
    const store = createDisciplinesStore(createTestUseCases({ list }));

    render(<DisciplinesPage store={store} clock={fixedClock} />);

    const trashTab = screen.getByRole("tab", {
      name: t("disciplines.tabs.trashed"),
    });
    await userEvent.setup().click(trashTab);

    const retentionLabels = await screen.findAllByText(
      t("disciplines.retention.daysRemaining", { count: 25 }),
    );
    expect(retentionLabels.length).toBeGreaterThanOrEqual(1);
  });
});
