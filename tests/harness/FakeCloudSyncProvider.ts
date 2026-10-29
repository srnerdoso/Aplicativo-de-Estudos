/**
 * StudyApp E2E Test Infrastructure - Fake Cloud Sync Provider
 * 100% offline, deterministic in-memory mock for Google Drive OAuth / appDataFolder package storage.
 */

import type { IFakeCloudSyncProvider } from './types.ts';

export class FakeCloudSyncProvider implements IFakeCloudSyncProvider {
  public packages = new Map<number, Uint8Array>();
  public latestRevision = 0;
  public networkOnline = true;
  public simulateConflict = false;

  async uploadSyncPackage(
    payload: Uint8Array,
    baseRevision: number
  ): Promise<{ revision: number; etag: string }> {
    if (!this.networkOnline) {
      throw new Error('FakeCloudSyncProvider: Network partition (Offline Mode)');
    }

    if (this.simulateConflict || (this.latestRevision > 0 && baseRevision !== this.latestRevision)) {
      throw new Error(
        `FakeCloudSyncProvider: Conflict detected. Server revision is ${this.latestRevision}, but client base revision was ${baseRevision}`
      );
    }

    this.latestRevision++;
    this.packages.set(this.latestRevision, payload);
    const etag = `etag-rev-${this.latestRevision}`;

    return {
      revision: this.latestRevision,
      etag,
    };
  }

  async downloadSyncPackages(
    sinceRevision: number
  ): Promise<{ packages: Uint8Array[]; latestRevision: number }> {
    if (!this.networkOnline) {
      throw new Error('FakeCloudSyncProvider: Network partition (Offline Mode)');
    }

    const result: Uint8Array[] = [];
    for (let r = sinceRevision + 1; r <= this.latestRevision; r++) {
      const pkg = this.packages.get(r);
      if (pkg) {
        result.push(pkg);
      }
    }

    return {
      packages: result,
      latestRevision: this.latestRevision,
    };
  }

  reset(): void {
    this.packages.clear();
    this.latestRevision = 0;
    this.networkOnline = true;
    this.simulateConflict = false;
  }
}
