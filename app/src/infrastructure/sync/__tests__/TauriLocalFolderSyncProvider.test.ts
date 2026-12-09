import { describe, expect, it, vi } from 'vitest';
import { TauriLocalFolderSyncProvider } from '../TauriLocalFolderSyncProvider';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';

describe('TauriLocalFolderSyncProvider', () => {
  it('invokes sync_local_folder_pull, sync_local_folder_push, and sync_local_folder_gc_blobs', async () => {
    const invokeMock = vi.mocked(invoke);
    invokeMock.mockResolvedValueOnce({
      exists: true,
      etag: 'etag-1',
      deviceId: 'dev-B',
      items: [
        {
          entityType: 'disciplines',
          entityId: 'd-1',
          syncRevision: 'hlc-1',
          syncBaseRevision: null,
          syncContentHash: 'hash-1',
          payloadJson: '{"id":"d-1"}',
        },
      ],
      tombstones: [],
    });

    const provider = new TauriLocalFolderSyncProvider({
      getTargetFolder: () => 'C:\\SyncFolder',
    });

    const pulled = await provider.pullManifestPackage('dev-A');
    expect(pulled?.etag).toBe('etag-1');
    expect(pulled?.items).toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith('sync_local_folder_pull', { folderPath: 'C:\\SyncFolder' });

    invokeMock.mockResolvedValueOnce({ etag: 'etag-2' });
    const pushed = await provider.pushManifestPackage({
      deviceId: 'dev-A',
      expectedEtag: 'etag-1',
      items: [],
      tombstones: [],
    });
    expect(pushed.etag).toBe('etag-2');

    invokeMock.mockResolvedValueOnce({ removedCount: 2, retainedCount: 5 });
    const gc = await provider.gcOrphanBlobs();
    expect(gc).toEqual({ removedCount: 2, retainedCount: 5 });
  });
});
