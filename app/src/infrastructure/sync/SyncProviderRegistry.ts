export type SyncProviderId = 'local_folder' | 'google_drive' | 'webdav';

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
    label: 'Google Drive (OAuth 2.0 PKCE)',
    description:
      'Sincronização direta via appDataFolder do Google Drive com tokens protegidos no cofre nativo do sistema.',
    available: true,
    targetPlaceholder: 'Ex.: Conta Google (appDataFolder)',
    availabilityNote: 'Credenciais OAuth residem exclusivamente no cofre seguro do sistema operacional.',
  },
  {
    id: 'webdav',
    label: 'WebDAV / S3 (Em breve)',
    description:
      'Sincronização compatível com Nextcloud, servidores WebDAV e buckets S3 privados.',
    available: false,
    targetPlaceholder: 'https://seu-servidor.exemplo/webdav/studyapp',
    availabilityNote: 'Provedor em desenvolvimento — disponível em breve.',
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
}

const SYNC_CONNECTION_STORAGE_KEY = 'studyapp.syncConnection';

function isValidProviderId(value: unknown): value is SyncProviderId {
  return value === 'local_folder' || value === 'google_drive' || value === 'webdav';
}

function sanitizeSyncConnectionState(raw: unknown): SyncConnectionState {
  if (!raw || typeof raw !== 'object') {
    return { ...DISCONNECTED_SYNC_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const providerId = isValidProviderId(obj.providerId) ? obj.providerId : null;
  const connected = Boolean(obj.connected) && providerId !== null;
  const targetLabel = typeof obj.targetLabel === 'string' && obj.targetLabel.trim().length > 0
    ? obj.targetLabel.trim()
    : null;
  const lastSyncedAt = typeof obj.lastSyncedAt === 'string' && obj.lastSyncedAt.trim().length > 0
    ? obj.lastSyncedAt.trim()
    : null;

  return {
    providerId: connected ? providerId : null,
    connected,
    targetLabel: connected ? targetLabel : null,
    lastSyncedAt: connected ? lastSyncedAt : null,
  };
}

/**
 * Browser/Desktop localStorage adapter for non-sensitive sync connection metadata.
 * Guardrail 5: NEVER stores OAuth tokens, refresh tokens, or API secrets.
 */
export class BrowserSyncConnectionStorage implements SyncConnectionStoragePort {
  public load(): SyncConnectionState {
    try {
      const serialized = globalThis.localStorage?.getItem(SYNC_CONNECTION_STORAGE_KEY);
      if (!serialized) return { ...DISCONNECTED_SYNC_STATE };
      return sanitizeSyncConnectionState(JSON.parse(serialized));
    } catch {
      return { ...DISCONNECTED_SYNC_STATE };
    }
  }

  public save(state: SyncConnectionState): void {
    try {
      const sanitized = sanitizeSyncConnectionState(state);
      globalThis.localStorage?.setItem(SYNC_CONNECTION_STORAGE_KEY, JSON.stringify(sanitized));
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
    this.state = sanitizeSyncConnectionState(state);
  }

  public clear(): void {
    this.state = { ...DISCONNECTED_SYNC_STATE };
  }
}
