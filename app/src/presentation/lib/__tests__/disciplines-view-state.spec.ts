import { describe, expect, it } from "vitest";
import {
  resolveDisciplinesListViewState,
  shouldShowLoadErrorBanner,
} from "../disciplines-view-state";

describe("resolveDisciplinesListViewState", () => {
  it("returns loading while loading regardless of items or loadError", () => {
    expect(
      resolveDisciplinesListViewState({
        isLoading: true,
        itemCount: 0,
        loadError: null,
      }),
    ).toBe("loading");
    expect(
      resolveDisciplinesListViewState({
        isLoading: true,
        itemCount: 0,
        loadError: "errors.GENERIC",
      }),
    ).toBe("loading");
    expect(
      resolveDisciplinesListViewState({
        isLoading: true,
        itemCount: 3,
        loadError: "errors.GENERIC",
      }),
    ).toBe("loading");
  });

  it("returns error when list is empty, not loading, and loadError is present", () => {
    expect(
      resolveDisciplinesListViewState({
        isLoading: false,
        itemCount: 0,
        loadError: "errors.GENERIC",
      }),
    ).toBe("error");
  });

  it("returns empty when list is empty, not loading, and loadError is null", () => {
    expect(
      resolveDisciplinesListViewState({
        isLoading: false,
        itemCount: 0,
        loadError: null,
      }),
    ).toBe("empty");
  });

  it("returns list when items exist even if loadError is present", () => {
    expect(
      resolveDisciplinesListViewState({
        isLoading: false,
        itemCount: 2,
        loadError: null,
      }),
    ).toBe("list");
    expect(
      resolveDisciplinesListViewState({
        isLoading: false,
        itemCount: 2,
        loadError: "errors.GENERIC",
      }),
    ).toBe("list");
  });
});

describe("shouldShowLoadErrorBanner", () => {
  it("shows load error banner only when items exist, not loading, and loadError is present", () => {
    expect(
      shouldShowLoadErrorBanner({
        isLoading: false,
        itemCount: 1,
        loadError: "errors.GENERIC",
      }),
    ).toBe(true);
    expect(
      shouldShowLoadErrorBanner({
        isLoading: true,
        itemCount: 1,
        loadError: "errors.GENERIC",
      }),
    ).toBe(false);
    expect(
      shouldShowLoadErrorBanner({
        isLoading: false,
        itemCount: 0,
        loadError: "errors.GENERIC",
      }),
    ).toBe(false);
    expect(
      shouldShowLoadErrorBanner({
        isLoading: false,
        itemCount: 2,
        loadError: null,
      }),
    ).toBe(false);
  });
});
