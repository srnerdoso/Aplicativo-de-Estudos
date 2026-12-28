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
  return (
    sanitizeDisciplineNameInput(rawName) ===
    sanitizeDisciplineNameInput(initialName)
  );
}
