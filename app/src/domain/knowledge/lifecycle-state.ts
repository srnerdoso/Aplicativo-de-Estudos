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

export function createActiveState(): ActiveLifecycleState {
  return { status: "active" };
}

export function createTrashedState(
  trashedAt: string,
  batchId: TrashBatchId,
): TrashedLifecycleState {
  const trimmed = trashedAt.trim();
  if (trimmed.length === 0) {
    throw new KnowledgeDomainError(
      "INVALID_TRASH_TIMESTAMP",
      "Trash timestamp cannot be empty.",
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
