import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/t";
import {
  createDisciplinesStore,
  type DisciplinesStore,
} from "../../stores/disciplines-store";
import { DisciplineFormModal } from "../DisciplineFormModal";

type DisciplineUseCases = Parameters<typeof createDisciplinesStore>[0];

function createTestUseCases(
  overrides: Partial<DisciplineUseCases> = {},
): DisciplineUseCases {
  return {
    list: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({
      id: "disc-1",
      name: "Direito Administrativo",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    }),
    rename: vi.fn().mockResolvedValue({
      id: "disc-1",
      name: "Direito Administrativo",
      status: "active",
      trashedAt: null,
      trashBatchId: null,
    }),
    trash: vi.fn().mockResolvedValue(undefined),
    restore: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function ConnectedCreateModal({
  store,
  draftKey,
  initialName,
  onClose,
}: {
  readonly store: DisciplinesStore;
  readonly draftKey: string;
  readonly initialName?: string;
  readonly onClose: () => void;
}) {
  const isSubmitting = store((s) => s.isSubmitting);
  const fieldError = store((s) => s.fieldError);
  const bannerError = store((s) => s.bannerError);
  const createDiscipline = store((s) => s.createDiscipline);
  const clearFieldError = store((s) => s.clearFieldError);

  return (
    <DisciplineFormModal
      mode="create"
      draftKey={draftKey}
      initialName={initialName}
      isSubmitting={isSubmitting}
      fieldError={fieldError}
      bannerError={bannerError}
      onSubmit={createDiscipline}
      onClose={onClose}
      onClearError={clearFieldError}
    />
  );
}

describe("DisciplineFormModal", () => {
  it("closes automatically after a successful commit even when list reload fails", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const useCases = createTestUseCases({
      list: vi.fn().mockRejectedValue(new Error("reload failed")),
    });
    const store = createDisciplinesStore(useCases);

    render(
      <ConnectedCreateModal
        store={store}
        draftKey="test-discipline-create-reload-fail"
        onClose={onClose}
      />,
    );

    const input = screen.getByLabelText(t("disciplines.form.nameLabel"));
    await user.type(input, "Direito Administrativo");
    await user.click(
      screen.getByRole("button", { name: t("disciplines.form.submitCreate") }),
    );

    await waitFor(() => {
      expect(useCases.create).toHaveBeenCalledWith({
        name: "Direito Administrativo",
      });
      expect(store.getState().bannerError).toBe("errors.RELOAD_AFTER_MUTATION");
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("renders inline error on submit for INVALID_NODE_NAME (tab/newline) and NODE_NAME_TOO_LONG", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const useCases = createTestUseCases();
    const store = createDisciplinesStore(useCases);

    const { rerender } = render(
      <ConnectedCreateModal
        store={store}
        draftKey="test-discipline-invalid-tab"
        onClose={onClose}
      />,
    );

    const input = screen.getByLabelText(t("disciplines.form.nameLabel"));
    fireEvent.change(input, { target: { value: "Nome\tInvalido" } });
    await user.click(
      screen.getByRole("button", { name: t("disciplines.form.submitCreate") }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        t("errors.INVALID_NODE_NAME"),
      );
    });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();
    expect(useCases.create).not.toHaveBeenCalled();

    store.getState().clearFieldError();
    rerender(
      <ConnectedCreateModal
        store={store}
        draftKey="test-discipline-invalid-newline"
        initialName={"Nome\nInvalido"}
        onClose={onClose}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: t("disciplines.form.submitCreate") }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        t("errors.INVALID_NODE_NAME"),
      );
    });
    expect(
      screen.getByLabelText(t("disciplines.form.nameLabel")),
    ).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();
    expect(useCases.create).not.toHaveBeenCalled();

    store.getState().clearFieldError();
    rerender(
      <ConnectedCreateModal
        store={store}
        draftKey="test-discipline-too-long"
        initialName={"A".repeat(121)}
        onClose={onClose}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: t("disciplines.form.submitCreate") }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        t("errors.NODE_NAME_TOO_LONG"),
      );
    });
    expect(
      screen.getByLabelText(t("disciplines.form.nameLabel")),
    ).toHaveAttribute("aria-invalid", "true");
    expect(onClose).not.toHaveBeenCalled();
    expect(useCases.create).not.toHaveBeenCalled();
  });
});
