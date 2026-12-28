import { describe, expect, it } from "vitest";
import {
  isRenameNoOp,
  sanitizeDisciplineNameInput,
} from "../discipline-rename";

describe("sanitizeDisciplineNameInput", () => {
  it("trims, normalizes to NFC, and collapses internal whitespace", () => {
    expect(sanitizeDisciplineNameInput("  Fi\u0301sica   Moderna  ")).toBe(
      "Física Moderna",
    );
    expect(sanitizeDisciplineNameInput("Direito\t\nCivil")).toBe(
      "Direito Civil",
    );
  });
});

describe("isRenameNoOp", () => {
  it("returns false in create mode even when input matches initial name", () => {
    expect(isRenameNoOp("create", "Física", "Física")).toBe(false);
    expect(isRenameNoOp("create", "", "")).toBe(false);
  });

  it("returns true in rename mode when input equals initial name exactly", () => {
    expect(isRenameNoOp("rename", "Física", "Física")).toBe(true);
  });

  it("returns true in rename mode when difference is only outer or repeated internal whitespace", () => {
    expect(isRenameNoOp("rename", "  Física  ", "Física")).toBe(true);
    expect(isRenameNoOp("rename", "Direito   Civil", "Direito Civil")).toBe(
      true,
    );
  });

  it("returns true in rename mode when difference is only Unicode NFC vs NFD normalization", () => {
    expect(isRenameNoOp("rename", "Fi\u0301sica", "Física")).toBe(true);
  });

  it("returns false in rename mode when only letter casing changes", () => {
    expect(isRenameNoOp("rename", "calculus", "Calculus")).toBe(false);
  });

  it("returns false in rename mode when name content changes", () => {
    expect(isRenameNoOp("rename", "Física I", "Física")).toBe(false);
  });
});
