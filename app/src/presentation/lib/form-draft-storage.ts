export interface DraftStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DRAFT_STORAGE_KEY_PREFIX = "studyapp:draft:v1:";
export const DRAFT_STORAGE_VERSION = 1;

interface DraftEnvelope<T> {
  readonly version: number;
  readonly data: T;
}

const SENSITIVE_KEY_SUBSTRINGS = [
  "apikey",
  "secret",
  "password",
  "passwd",
  "passphrase",
  "credential",
  "authorization",
  "privatekey",
  "sessionid",
  "cookie",
  "authheader",
] as const;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSensitiveKeyName(key: string): boolean {
  const normalized = normalizeKey(key);
  if (normalized === "token" || normalized.endsWith("token")) {
    return true;
  }
  return SENSITIVE_KEY_SUBSTRINGS.some((token) => normalized.includes(token));
}

export function containsSensitiveField(value: unknown, seen = new WeakSet<object>()): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  if (seen.has(value)) {
    return false;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveField(item, seen));
  }

  for (const [key, entryValue] of Object.entries(value)) {
    if (isSensitiveKeyName(key)) {
      return true;
    }
    if (containsSensitiveField(entryValue, seen)) {
      return true;
    }
  }

  return false;
}

export function getDefaultDraftStorage(): DraftStorageAdapter | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function buildStorageKey(draftKey: string): string {
  return `${DRAFT_STORAGE_KEY_PREFIX}${draftKey}`;
}

function resolveStorage(storage?: DraftStorageAdapter | null): DraftStorageAdapter | null {
  if (storage !== undefined) {
    return storage;
  }
  return getDefaultDraftStorage();
}

export interface ReadFormDraftOptions<T> {
  readonly storage?: DraftStorageAdapter | null;
  readonly validate?: (value: unknown) => value is T;
}

export function readFormDraft<T>(
  draftKey: string,
  options: ReadFormDraftOptions<T> = {},
): T | null {
  const storage = resolveStorage(options.storage);
  if (!storage) {
    return null;
  }

  const fullKey = buildStorageKey(draftKey);
  let raw: string | null = null;
  try {
    raw = storage.getItem(fullKey);
  } catch {
    return null;
  }

  if (raw === null) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      storage.removeItem(fullKey);
    } catch {
      // Ignore cleanup failures when storage is unavailable.
    }
    return null;
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("version" in parsed) ||
    !("data" in parsed)
  ) {
    return null;
  }

  const envelope = parsed as Partial<DraftEnvelope<unknown>>;
  if (envelope.version !== DRAFT_STORAGE_VERSION) {
    return null;
  }

  if (options.validate && !options.validate(envelope.data)) {
    return null;
  }

  return envelope.data as T;
}

export interface WriteFormDraftOptions {
  readonly storage?: DraftStorageAdapter | null;
}

export function writeFormDraft<T>(
  draftKey: string,
  data: T,
  options: WriteFormDraftOptions = {},
): boolean {
  if (containsSensitiveField(data)) {
    return false;
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return false;
  }

  const envelope: DraftEnvelope<T> = {
    version: DRAFT_STORAGE_VERSION,
    data,
  };

  try {
    storage.setItem(buildStorageKey(draftKey), JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function clearFormDraft(
  draftKey: string,
  options: WriteFormDraftOptions = {},
): void {
  const storage = resolveStorage(options.storage);
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(buildStorageKey(draftKey));
  } catch {
    // Ignore storage errors on clear.
  }
}

export interface DraftState<T> {
  readonly value: T;
  readonly isDraftRestored: boolean;
}

export interface InitialDraftStateParams<T> {
  readonly draftKey: string;
  readonly initialValue: T;
  readonly validate?: (value: unknown) => value is T;
  readonly isEqual?: (a: T, b: T) => boolean;
  readonly storage?: DraftStorageAdapter | null;
}

export function createInitialDraftState<T>({
  draftKey,
  initialValue,
  validate,
  isEqual = Object.is,
  storage,
}: InitialDraftStateParams<T>): DraftState<T> {
  const stored = readFormDraft<T>(draftKey, { storage, validate });
  if (stored !== null && !isEqual(stored, initialValue)) {
    return { value: stored, isDraftRestored: true };
  }
  return { value: initialValue, isDraftRestored: false };
}

export interface UpdateDraftStateParams<T> {
  readonly draftKey: string;
  readonly initialValue: T;
  readonly nextValue: T;
  readonly currentIsRestored: boolean;
  readonly isEqual?: (a: T, b: T) => boolean;
  readonly storage?: DraftStorageAdapter | null;
}

export function updateDraftState<T>({
  draftKey,
  initialValue,
  nextValue,
  currentIsRestored,
  isEqual = Object.is,
  storage,
}: UpdateDraftStateParams<T>): DraftState<T> {
  if (isEqual(nextValue, initialValue)) {
    clearFormDraft(draftKey, { storage });
    return { value: nextValue, isDraftRestored: false };
  }

  writeFormDraft(draftKey, nextValue, { storage });
  return { value: nextValue, isDraftRestored: currentIsRestored };
}

export interface DiscardDraftStateParams<T> {
  readonly draftKey: string;
  readonly initialValue: T;
  readonly storage?: DraftStorageAdapter | null;
}

export function discardDraftState<T>({
  draftKey,
  initialValue,
  storage,
}: DiscardDraftStateParams<T>): DraftState<T> {
  clearFormDraft(draftKey, { storage });
  return { value: initialValue, isDraftRestored: false };
}

export function syncDraftInitialValue<T>(
  currentState: DraftState<T>,
  previousInitialValue: T,
  nextInitialValue: T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): DraftState<T> {
  if (
    !currentState.isDraftRestored &&
    isEqual(currentState.value, previousInitialValue)
  ) {
    return { value: nextInitialValue, isDraftRestored: false };
  }
  return currentState;
}
