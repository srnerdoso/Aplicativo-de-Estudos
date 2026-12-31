import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/t";
import { DisciplineFormModal } from "../DisciplineFormModal";

describe("DisciplineFormModal", () => {
  it("closes automatically after a successful commit even when list reload fails", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onClearError = vi.fn();

    render(
      <DisciplineFormModal
        mode="create"
        draftKey="test-discipline-create-success"
        isSubmitting={false}
        fieldError={null}
        bannerError={null}
        onSubmit={onSubmit}
        onClose={onClose}
        onClearError={onClearError}
      />,
    );

    const input = screen.getByLabelText(t("disciplines.form.nameLabel"));
    await user.type(input, "Direito Administrativo");
    await user.click(
      screen.getByRole("button", { name: t("disciplines.form.submitCreate") }),
    );

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith("Direito Administrativo");
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("renders inline error for INVALID_NODE_NAME and NODE_NAME_TOO_LONG", () => {
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(false);
    const onClearError = vi.fn();

    const { rerender } = render(
      <DisciplineFormModal
        mode="create"
        draftKey="test-discipline-invalid-name"
        initialName={"Nome\tInvalido\n"}
        isSubmitting={false}
        fieldError="errors.INVALID_NODE_NAME"
        bannerError={null}
        onSubmit={onSubmit}
        onClose={onClose}
        onClearError={onClearError}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      t("errors.INVALID_NODE_NAME"),
    );
    expect(screen.getByLabelText(t("disciplines.form.nameLabel"))).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    rerender(
      <DisciplineFormModal
        mode="create"
        draftKey="test-discipline-too-long"
        initialName={"A".repeat(121)}
        isSubmitting={false}
        fieldError="errors.NODE_NAME_TOO_LONG"
        bannerError={null}
        onSubmit={onSubmit}
        onClose={onClose}
        onClearError={onClearError}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      t("errors.NODE_NAME_TOO_LONG"),
    );
  });
});
