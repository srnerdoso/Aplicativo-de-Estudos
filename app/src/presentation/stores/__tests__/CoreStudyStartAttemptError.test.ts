import { describe, it, expect, vi } from 'vitest';
import { createCoreStudyStore } from '../createCoreStudyStore';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

function makeStoreWithStartAttemptMock(startAttemptMock: ReturnType<typeof vi.fn>) {
  return createCoreStudyStore({
    knowledgeApp: {} as any,
    questionApp: {} as any,
    simulationApp: {} as any,
    attemptApp: {
      startAttempt: startAttemptMock,
      submitAnswer: vi.fn(),
      finishAttempt: vi.fn(),
      pauseAttempt: vi.fn(),
    } as any,
    analyticsApp: {
      listWeakPoints: vi.fn().mockResolvedValue([]),
    } as any,
  });
}

describe('CoreStudyStore startAttempt error propagation (Issue #35)', () => {
  it('propagates A-01 / A-03 invariant error directly without a second fallback startAttempt call', async () => {
    const invariantError = new InvariantViolationException(
      'A-01',
      'Simulado não possui questões elegíveis para iniciar tentativa.'
    );
    const startAttemptMock = vi.fn().mockRejectedValue(invariantError);
    const store = makeStoreWithStartAttemptMock(startAttemptMock);

    await expect(store.getState().startAttempt('sim-empty')).rejects.toThrow(invariantError);
    expect(startAttemptMock).toHaveBeenCalledTimes(1);
    expect(startAttemptMock).toHaveBeenCalledWith('sim-empty', undefined, {
      allowPausedCoexistence: true,
    });
  });

  it('propagates error in startAndFinishQuickAttempt without a second fallback startAttempt call', async () => {
    const invariantError = new InvariantViolationException(
      'A-03',
      'Tentativa já finalizada ou inválida.'
    );
    const startAttemptMock = vi.fn().mockRejectedValue(invariantError);
    const store = makeStoreWithStartAttemptMock(startAttemptMock);

    await expect(
      store.getState().startAndFinishQuickAttempt('att-1', 'sim-1', [])
    ).rejects.toThrow(invariantError);
    expect(startAttemptMock).toHaveBeenCalledTimes(1);
    expect(startAttemptMock).toHaveBeenCalledWith('sim-1', 'att-1');
  });
});
