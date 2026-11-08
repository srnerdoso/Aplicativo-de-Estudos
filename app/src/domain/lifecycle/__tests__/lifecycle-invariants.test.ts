import { describe, expect, it } from 'vitest';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  QuestionDuplicateDetector,
  TrashRetentionPolicy,
} from '../LifecycleDomainModels';

describe('BC-06 Lifecycle, Deduplication & Backup Invariants (L-01..L-11)', () => {
  it('enforces L-06..L-07: detects exact duplicates and near-duplicates via 3-gram Jaccard similarity >= 0.85', () => {
    const existing = [
      {
        id: 'q-existing-1',
        statement:
          'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico, espacial e do trabalho.',
      },
    ];

    const exact = QuestionDuplicateDetector.inspectCandidate(
      'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico, espacial e do trabalho.',
      existing,
    );
    expect(exact.status).toBe('exact_duplicate');
    expect(exact.similarity).toBe(1.0);

    const near = QuestionDuplicateDetector.inspectCandidate(
      'Compete privativamente à União legislar sobre direito civil, comercial, penal, processual, eleitoral, agrário, marítimo, aeronáutico e do trabalho.',
      existing,
    );
    expect(near.status).toBe('near_duplicate');
    expect(near.similarity).toBeGreaterThanOrEqual(0.85);
  });

  it('enforces L-04: identifies expired trash items past retention days (default 30 days)', () => {
    const expired = TrashRetentionPolicy.isExpired(
      '2026-09-15T00:00:00.000Z',
      '2026-10-29T00:00:00.000Z',
      30,
    );
    expect(expired).toBe(true);
  });

  it('enforces L-10: blocks restoring backup without a verified pre_restore safety snapshot', () => {
    const targetBackup: BackupSnapshot = {
      id: 'bkp-1',
      kind: 'manual',
      archivePath: 'backups/bkp-1.zip',
      sha256Checksum: 'abc123sha',
      schemaVersion: 1,
      createdAt: '2026-10-29T10:00:00.000Z',
    };

    expect(() =>
      BackupRestorePolicy.assertSafeToRestore({
        targetBackup,
        computedSha256: 'abc123sha',
        currentAppSchemaVersion: 1,
        preRestoreSnapshotCreated: null,
      }),
    ).toThrow(/L-10/);
  });
});
