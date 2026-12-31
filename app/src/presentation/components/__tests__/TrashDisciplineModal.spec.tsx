import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TrashDisciplineModal } from "../TrashDisciplineModal";

describe("TrashDisciplineModal", () => {
  it("blocks Escape key and backdrop click while isSubmitting is true", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockResolvedValue(true);

    render(
      <TrashDisciplineModal
        disciplineName="Direito Constitucional"
        isSubmitting={true}
        bannerError={null}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(screen.getByRole("presentation"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("allows closing via Escape key and backdrop click when isSubmitting is false", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockResolvedValue(true);

    render(
      <TrashDisciplineModal
        disciplineName="Direito Constitucional"
        isSubmitting={false}
        bannerError={null}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole("presentation"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
