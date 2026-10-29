/**
 * StudyApp E2E Test Infrastructure - Sync and Security Fixtures
 */

export const SYNC_FIXTURES = {
  syncItemFastForward: {
    entityType: 'questions',
    entityId: 'q-sync-01',
    localRevision: 10,
    localBaseRevision: 9,
    localHash: 'hash-loc-10',
    remoteRevision: 11,
    remoteBaseRevision: 10,
    remoteHash: 'hash-rem-11',
  },
  syncItemDivergentConflict: {
    entityType: 'questions',
    entityId: 'q-sync-02',
    localRevision: 15,
    localBaseRevision: 12,
    localHash: 'hash-loc-15',
    remoteRevision: 16,
    remoteBaseRevision: 12,
    remoteHash: 'hash-rem-16',
  },
  syncItemIdenticalNoOp: {
    entityType: 'disciplines',
    entityId: 'disc-sync-01',
    localRevision: 5,
    localBaseRevision: 4,
    localHash: 'hash-5',
    remoteRevision: 5,
    remoteBaseRevision: 4,
    remoteHash: 'hash-5',
  },
  derivedTableAttempt: {
    entityType: 'derived_weak_points',
    entityId: 'node-derived-01',
    localRevision: 1,
    localBaseRevision: 0,
    localHash: 'hash-der',
    remoteRevision: 2,
    remoteBaseRevision: 1,
    remoteHash: 'hash-der-2',
  },
  siblingNamesCollision: [
    'Direito Tributário',
    'Direito Tributário_copy_1',
    'Direito Tributário_copy_2',
  ],
  sampleLogsWithSecrets: [
    '2026-10-29 12:00:00 [DEBUG] Initializing Gemini client with key AIzaSyD-1234567890abcdefghijklmnopqrstuv and model gemini-1.5-pro',
    '2026-10-29 12:00:01 [INFO] Google Drive OAuth token received: ya29.a0AfH6SMCx1234567890abcdefghijklmnopqrstuvwxyz-secret',
    '2026-10-29 12:00:02 [DEBUG] Regular log message with no secrets present in text',
  ],
};
