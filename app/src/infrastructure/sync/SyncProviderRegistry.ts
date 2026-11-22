export type SyncProviderId = 'local_folder' | 'google_drive';

export interface SyncProviderDescriptor {
  readonly id: SyncProviderId;
  readonly label: string;
  readonly description: string;
  readonly available: boolean;
  readonly targetPlaceholder: string;
  readonly availabilityNote?: string;
}

export interface SyncConnectionState {
  readonly providerId: SyncProviderId | null;
  readonly connected: boolean;
  readonly targetLabel: string | null;
  readonly lastSyncedAt: string | null;
}

export const DISCONNECTED_SYNC_STATE: SyncConnectionState = {
  providerId: null,
  connected: false,
  targetLabel: null,
  lastSyncedAt: null,
};

export const SYNC_PROVIDERS: ReadonlyArray<SyncProviderDescriptor> = [
  {
    id: 'local_folder',
    label: 'Pasta Sincronizada Local (Drive / OneDrive / Dropbox / Syncthing)',
    description:
      'Lê e grava pacotes JSON E2EE em uma pasta local sincronizada pelo cliente de nuvem de sua preferência.',
    available: true,
    targetPlaceholder: 'Ex.: ~/Drive/StudyAppSync ou C:\\Users\\Voce\\OneDrive\\StudyApp',
  },
  {
    id: 'google_drive',
    label: 'Google Drive (OAuth 2.0 PKCE — Em breve)',
    description:
      'Sincronização direta via appDataFolder do Google Drive com tokens protegidos no cofre nativo do sistema.',
    available: false,
    targetPlaceholder: 'Ex.: Conta Google (appDataFolder)',
    availabilityNote: 'Integração OAuth 2.0 PKCE em desenvolvimento — disponível em breve.',
  },
];

export function getSyncProviderDescriptor(
  providerId: SyncProviderId | null
): SyncProviderDescriptor | undefined {
  if (!providerId) return undefined;
  return SYNC_PROVIDERS.find((provider) => provider.id === providerId);
}

export interface SyncConnectionStoragePort {
  load(): SyncConnectionState;
  save(state: SyncConnectionState): void;
  clear(): void;
  hadInvalidPersistedConnection?(): boolean;
}

export interface SanitizedSyncConnectionResult {
  readonly state: SyncConnectionState;
  readonly hadInvalidPersistedConnection: boolean;
}

const SYNC_CONNECTION_STORAGE_KEY = 'studyapp.syncConnection';

function isValidProviderId(value: unknown): value is SyncProviderId {
  return value === 'local_folder' || value === 'google_drive';
}

export function isValidSyncTargetLabel(
  _providerId: SyncProviderId,
  targetLabel: unknown
): boolean {
  if (typeof targetLabel !== 'string') {
    return false;
  }
  const trimmed = targetLabel.trim();
  if (trimmed.length === 0) {
    return false;
  }
  const matchesProviderLabel = SYNC_PROVIDERS.some(
    (provider) => provider.label.trim().toLowerCase() === trimmed.toLowerCase()
  );
  return !matchesProviderLabel;
}

export function sanitizeSyncConnectionState(raw: unknown): SanitizedSyncConnectionResult {
  if (!raw || typeof raw !== 'object') {
    return {
      state: { ...DISCONNECTED_SYNC_STATE },
      hadInvalidPersistedConnection: false,
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawConnected = Boolean(obj.connected);
  const providerId = isValidProviderId(obj.providerId) ? obj.providerId : null;
  const targetLabel =
    typeof obj.targetLabel === 'string' && obj.targetLabel.trim().length > 0
      ? obj.targetLabel.trim()
      : null;
  const lastSyncedAt =
    typeof obj.lastSyncedAt === 'string' && obj.lastSyncedAt.trim().length > 0
      ? obj.lastSyncedAt.trim()
      : null;

  const hasValidTarget =
    providerId !== null && targetLabel !== null && isValidSyncTargetLabel(providerId, targetLabel);
  const connected = rawConnected && hasValidTarget;
  const hadInvalidPersistedConnection = rawConnected && !connected;

  if (!connected) {
    return {
      state: { ...DISCONNECTED_SYNC_STATE },
      hadInvalidPersistedConnection,
    };
  }

  return {
    state: {
      providerId,
      connected: true,
      targetLabel,
      lastSyncedAt,
    },
    hadInvalidPersistedConnection: false,
  };
}

/**
 * Browser/Desktop localStorage adapter for non-sensitive sync connection metadata.
 * Guardrail 5: NEVER stores OAuth tokens, refresh tokens, or API secrets.
 */
export class BrowserSyncConnectionStorage implements SyncConnectionStoragePort {
  private lastLoadWasInvalid = false;

  public load(): SyncConnectionState {
    this.lastLoadWasInvalid = false;
    try {
      const serialized = globalThis.localStorage?.getItem(SYNC_CONNECTION_STORAGE_KEY);
      if (!serialized) return { ...DISCONNECTED_SYNC_STATE };
      const sanitized = sanitizeSyncConnectionState(JSON.parse(serialized));
      if (sanitized.hadInvalidPersistedConnection) {
        this.lastLoadWasInvalid = true;
        this.clear();
      }
      return sanitized.state;
    } catch {
      return { ...DISCONNECTED_SYNC_STATE };
    }
  }

  public hadInvalidPersistedConnection(): boolean {
    return this.lastLoadWasInvalid;
  }

  public save(state: SyncConnectionState): void {
    try {
      const sanitized = sanitizeSyncConnectionState(state);
      globalThis.localStorage?.setItem(
        SYNC_CONNECTION_STORAGE_KEY,
        JSON.stringify(sanitized.state)
      );
    } catch {
      // ignore storage errors in restricted environments
    }
  }

  public clear(): void {
    try {
      globalThis.localStorage?.removeItem(SYNC_CONNECTION_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export class InMemorySyncConnectionStorage implements SyncConnectionStoragePort {
  private state: SyncConnectionState = { ...DISCONNECTED_SYNC_STATE };

  public load(): SyncConnectionState {
    return { ...this.state };
  }

  public save(state: SyncConnectionState): void {
    this.state = sanitizeSyncConnectionState(state).state;
  }

  public clear(): void {
    this.state = { ...DISCONNECTED_SYNC_STATE };
  }
}
