import { describe, expect, it } from "vitest";
import {
  hasControlOrInvisibleChars,
  isDisciplineNameEmpty,
  isRenameNoOp,
  sanitizeDisciplineNameInput,
} from "../discipline-rename";

describe("sanitizeDisciplineNameInput", () => {
  it("trims, normalizes to NFC, and collapses internal spaces", () => {
    expect(sanitizeDisciplineNameInput("  Fi\u0301sica   Moderna  ")).toBe(
      "Física Moderna",
    );
    expect(sanitizeDisciplineNameInput("Direito   Civil")).toBe(
      "Direito Civil",
    );
  });
});

describe("isDisciplineNameEmpty", () => {
  it("returns true for empty or space-only strings", () => {
    expect(isDisciplineNameEmpty("")).toBe(true);
    expect(isDisciplineNameEmpty("   ")).toBe(true);
  });

  it("returns false for valid non-empty names", () => {
    expect(isDisciplineNameEmpty("Física")).toBe(false);
    expect(isDisciplineNameEmpty("  Direito Civil  ")).toBe(false);
  });

  it("returns false when input contains control or invisible characters", () => {
    expect(isDisciplineNameEmpty("  \t  ")).toBe(false);
    expect(isDisciplineNameEmpty("  \n  ")).toBe(false);
    expect(isDisciplineNameEmpty("\r")).toBe(false);
    expect(isDisciplineNameEmpty("\u200B")).toBe(false);
    expect(isDisciplineNameEmpty("\u2800")).toBe(false);
    expect(isDisciplineNameEmpty("  \uFEFF  ")).toBe(false);
  });
});

describe("hasControlOrInvisibleChars", () => {
  it("detects Unicode Cc, Cf, and Braille blank characters", () => {
    expect(hasControlOrInvisibleChars("\u2060")).toBe(true);
    expect(hasControlOrInvisibleChars("\u200E")).toBe(true);
    expect(hasControlOrInvisibleChars("\u00AD")).toBe(true);
    expect(hasControlOrInvisibleChars("Física")).toBe(false);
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

  it("returns false in rename mode when input contains control or invisible characters", () => {
    expect(isRenameNoOp("rename", "Direito\tCivil", "Direito Civil")).toBe(
      false,
    );
    expect(isRenameNoOp("rename", "Física\n", "Física")).toBe(false);
    expect(isRenameNoOp("rename", "Física\r", "Física")).toBe(false);
    expect(isRenameNoOp("rename", "Física\u200B", "Física")).toBe(false);
    expect(isRenameNoOp("rename", "Física\u2800", "Física")).toBe(false);
    expect(isRenameNoOp("rename", "Física\uFEFF", "Física")).toBe(false);
    expect(isRenameNoOp("rename", "Direito\uFEFFCivil", "Direito Civil")).toBe(
      false,
    );
  });
});
