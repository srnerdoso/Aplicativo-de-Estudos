import type { Clock } from "../../application/shared";

export const TRASH_RETENTION_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type TrashRetentionResult =
  | { readonly status: "remaining"; readonly daysRemaining: number }
  | { readonly status: "expired"; readonly daysRemaining: 0 };

export const SYSTEM_CLOCK: Clock = {
  nowIso: () => new Date().toISOString(),
};

export function calculateTrashRetention(
  trashedAt: string | null,
  clock: Clock = SYSTEM_CLOCK,
): TrashRetentionResult | null {
  if (!trashedAt || trashedAt.trim().length === 0) {
    return null;
  }

  const trashedAtMs = Date.parse(trashedAt);
  if (Number.isNaN(trashedAtMs)) {
    return null;
  }

  const nowMs = Date.parse(clock.nowIso());
  if (Number.isNaN(nowMs)) {
    return null;
  }

  const expiresAtMs = trashedAtMs + TRASH_RETENTION_DAYS * MS_PER_DAY;
  const remainingMs = expiresAtMs - nowMs;

  if (remainingMs <= 0) {
    return { status: "expired", daysRemaining: 0 };
  }

  const daysRemaining = Math.min(
    TRASH_RETENTION_DAYS,
    Math.ceil(remainingMs / MS_PER_DAY),
  );

  return { status: "remaining", daysRemaining };
}
