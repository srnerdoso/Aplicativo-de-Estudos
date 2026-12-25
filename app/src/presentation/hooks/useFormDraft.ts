import { useCallback, useState } from "react";
import {
  clearFormDraft,
  createInitialDraftState,
  discardDraftState,
  type DraftStorageAdapter,
  syncDraftInitialValue,
  writeFormDraft,
} from "../lib/form-draft-storage";

export interface UseFormDraftOptions<T> {
  readonly draftKey: string;
  readonly initialValue: T;
  readonly validate?: (value: unknown) => value is T;
  readonly isEqual?: (a: T, b: T) => boolean;
  readonly storage?: DraftStorageAdapter | null;
}

export interface UseFormDraftResult<T> {
  readonly value: T;
  readonly setValue: (next: T) => void;
  readonly isDraftRestored: boolean;
  readonly discardDraft: () => void;
  readonly clearDraft: () => void;
}

export function useFormDraft<T>({
  draftKey,
  initialValue,
  validate,
  isEqual = Object.is,
  storage,
}: UseFormDraftOptions<T>): UseFormDraftResult<T> {
  const [state, setState] = useState(() =>
    createInitialDraftState({ draftKey, initialValue, validate, isEqual, storage }),
  );
  const [prevKey, setPrevKey] = useState(draftKey);
  const [prevInitialValue, setPrevInitialValue] = useState(initialValue);

  if (prevKey !== draftKey) {
    setPrevKey(draftKey);
    setPrevInitialValue(initialValue);
    setState(
      createInitialDraftState({ draftKey, initialValue, validate, isEqual, storage }),
    );
  } else if (!isEqual(prevInitialValue, initialValue)) {
    setPrevInitialValue(initialValue);
    setState((current) =>
      syncDraftInitialValue(current, prevInitialValue, initialValue, isEqual),
    );
  }

  const setValue = useCallback(
    (next: T) => {
      if (isEqual(next, initialValue)) {
        clearFormDraft(draftKey, { storage });
        setState({ value: next, isDraftRestored: false });
        return;
      }

      writeFormDraft(draftKey, next, { storage });
      setState((current) => ({
        value: next,
        isDraftRestored: current.isDraftRestored,
      }));
    },
    [draftKey, initialValue, isEqual, storage],
  );

  const discardDraft = useCallback(() => {
    setState(discardDraftState({ draftKey, initialValue, storage }));
  }, [draftKey, initialValue, storage]);

  const clearDraft = useCallback(() => {
    clearFormDraft(draftKey, { storage });
    setState((current) =>
      current.isDraftRestored ? { ...current, isDraftRestored: false } : current,
    );
  }, [draftKey, storage]);

  return {
    value: state.value,
    setValue,
    isDraftRestored: state.isDraftRestored,
    discardDraft,
    clearDraft,
  };
}
