import { KnowledgeDomainError } from "./knowledge-errors";
import { TrashBatchId } from "./trash-batch-id";

export interface ActiveLifecycleState {
  readonly status: "active";
}

export interface TrashedLifecycleState {
  readonly status: "trashed";
  readonly trashedAt: string;
  readonly batchId: TrashBatchId;
}

export type LifecycleState = ActiveLifecycleState | TrashedLifecycleState;
export type LifecycleStatus = LifecycleState["status"];

const ISO_8601_WITH_TIMEZONE_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|([+-])(\d{2}):(\d{2}))$/;

function isValidIso8601WithTimezone(value: string): boolean {
  const match = ISO_8601_WITH_TIMEZONE_REGEX.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return false;
  }

  const offsetSign = match[7];
  if (offsetSign !== undefined) {
    const offsetHour = Number(match[8]);
    const offsetMinute = Number(match[9]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return false;
    }
  }

  const calendarCheck = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second),
  );
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return false;
  }

  return !Number.isNaN(Date.parse(value));
}

export function createActiveState(): ActiveLifecycleState {
  return { status: "active" };
}

export function createTrashedState(
  trashedAt: string,
  batchId: TrashBatchId,
): TrashedLifecycleState {
  const trimmed = trashedAt.trim();
  if (!isValidIso8601WithTimezone(trimmed)) {
    throw new KnowledgeDomainError(
      "INVALID_TRASH_TIMESTAMP",
      "Trash timestamp must be a valid ISO-8601 timestamp with timezone.",
    );
  }
  return { status: "trashed", trashedAt: trimmed, batchId };
}

export function isActiveState(
  state: LifecycleState,
): state is ActiveLifecycleState {
  return state.status === "active";
}

export function isTrashedState(
  state: LifecycleState,
): state is TrashedLifecycleState {
  return state.status === "trashed";
}

export function transitionToTrashed(
  current: LifecycleState,
  batchId: TrashBatchId,
  trashedAt: string,
): TrashedLifecycleState {
  if (!isActiveState(current)) {
    throw new KnowledgeDomainError(
      "INVALID_LIFECYCLE_TRANSITION",
      "Cannot move a non-active discipline to trash.",
    );
  }
  return createTrashedState(trashedAt, batchId);
}

export function transitionToActive(
  current: LifecycleState,
): ActiveLifecycleState {
  if (!isTrashedState(current)) {
    throw new KnowledgeDomainError(
      "INVALID_LIFECYCLE_TRANSITION",
      "Cannot restore a discipline that is not in trash.",
    );
  }
  return createActiveState();
}
