/**
 * StudyApp E2E Test Infrastructure - Test Harness
 * Coordinates lifecycle, test isolation, mock providers, and engine adapter state.
 */

import { CompositionRootEngineAdapter } from './CompositionRootEngineAdapter.ts';
import { FakeAiProvider } from './FakeAiProvider.ts';
import { FakeCloudSyncProvider } from './FakeCloudSyncProvider.ts';
import type { HarnessContext, IFakeAiProvider, IFakeCloudSyncProvider, IStudyAppEngine } from './types.ts';

export class TestHarness implements HarnessContext {
  public aiProvider: IFakeAiProvider;
  public syncProvider: IFakeCloudSyncProvider;
  public engine: IStudyAppEngine;

  constructor() {
    this.aiProvider = new FakeAiProvider();
    this.syncProvider = new FakeCloudSyncProvider();
    this.engine = new CompositionRootEngineAdapter(this.aiProvider, this.syncProvider);
  }

  reset(): void {
    this.aiProvider.reset();
    this.syncProvider.reset();
    this.engine = new CompositionRootEngineAdapter(this.aiProvider, this.syncProvider);
  }

  static create(): TestHarness {
    return new TestHarness();
  }
}
