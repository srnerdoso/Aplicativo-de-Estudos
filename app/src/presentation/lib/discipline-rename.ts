const CONTROL_OR_INVISIBLE_CHARS_RE = /[\p{Cc}\p{Cf}\u2800]/u;

export function hasControlOrInvisibleChars(raw: string): boolean {
  return CONTROL_OR_INVISIBLE_CHARS_RE.test(raw);
}

export function isDisciplineNameEmpty(raw: string): boolean {
  if (hasControlOrInvisibleChars(raw)) {
    return false;
  }
  return raw.trim().length === 0;
}

export function sanitizeDisciplineNameInput(raw: string): string {
  return raw.trim().normalize("NFC").replace(/\s+/g, " ");
}

export function isRenameNoOp(
  mode: "create" | "rename",
  rawName: string,
  initialName: string,
): boolean {
  if (mode !== "rename") {
    return false;
  }
  if (hasControlOrInvisibleChars(rawName)) {
    return false;
  }
  return (
    sanitizeDisciplineNameInput(rawName) ===
    sanitizeDisciplineNameInput(initialName)
  );
}
