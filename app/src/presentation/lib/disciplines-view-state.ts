export type DisciplinesListViewState = "loading" | "error" | "empty" | "list";

export interface DisciplinesListViewParams {
  readonly isLoading: boolean;
  readonly itemCount: number;
  readonly loadError: string | null;
}

export function resolveDisciplinesListViewState(
  params: DisciplinesListViewParams,
): DisciplinesListViewState {
  if (params.isLoading) {
    return "loading";
  }
  if (params.itemCount === 0 && params.loadError !== null) {
    return "error";
  }
  if (params.itemCount === 0) {
    return "empty";
  }
  return "list";
}

export function shouldShowLoadErrorBanner(
  params: DisciplinesListViewParams,
): boolean {
  return !params.isLoading && params.itemCount > 0 && params.loadError !== null;
}
