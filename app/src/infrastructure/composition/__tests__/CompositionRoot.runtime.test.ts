import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  isTauriRuntime,
  createProductionCompositionRoot,
  createRuntimeCompositionRoot,
} from '../CompositionRoot';
import { SqliteUnitOfWork } from '../../db/SqliteUnitOfWork';
import { InMemoryUnitOfWork } from '../../db/InMemoryUnitOfWork';
import { ISqliteConnection } from '../../repositories/ISqliteConnection';
import { IUnitOfWork } from '../../../domain/shared/IUnitOfWork';

function createMockSqliteConnection(): ISqliteConnection {
  return {
    execute: vi.fn().mockResolvedValue(1),
    query: vi.fn().mockResolvedValue([]),
  };
}

function createMockUnitOfWork(): IUnitOfWork {
  return {
    begin: vi.fn().mockResolvedValue('tx-mock'),
    commit: vi.fn().mockResolvedValue(undefined),
    rollback: vi.fn().mockResolvedValue(undefined),
    getActiveTransactionId: vi.fn().mockReturnValue(null),
    collectEventsFrom: vi.fn(),
    addDomainEvents: vi.fn(),
    execute: vi.fn(async (work) => work('tx-mock', createMockUnitOfWork())),
  };
}

describe('CompositionRoot runtime & production wiring', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      delete (window as any).__TAURI_INTERNALS__;
    }
    if ('__TAURI_INTERNALS__' in globalThis) {
      delete (globalThis as any).__TAURI_INTERNALS__;
    }
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
  });

  describe('isTauriRuntime', () => {
    it('returns false when __TAURI_INTERNALS__ is absent', () => {
      expect(isTauriRuntime()).toBe(false);
    });

    it('returns true when __TAURI_INTERNALS__ is defined on window/globalThis', () => {
      if (typeof window === 'undefined') {
        (globalThis as any).window = globalThis;
      }
      (window as any).__TAURI_INTERNALS__ = {};
      expect(isTauriRuntime()).toBe(true);
    });
  });

  describe('createProductionCompositionRoot', () => {
    it('defaults root.uow to SqliteUnitOfWork when uow option is omitted', () => {
      const mockConn = createMockSqliteConnection();
      const root = createProductionCompositionRoot(mockConn, { deviceId: 'prod-1' });

      expect(root.uow).toBeInstanceOf(SqliteUnitOfWork);
      expect(typeof root.questionApp.createPublishedQuestion).toBe('function');
    });

    it('uses the provided uow option and exposes it as root.uow', () => {
      const mockConn = createMockSqliteConnection();
      const customUow = createMockUnitOfWork();
      const root = createProductionCompositionRoot(mockConn, {
        deviceId: 'prod-2',
        uow: customUow,
      });

      expect(root.uow).toBe(customUow);
      expect(typeof root.questionApp.createPublishedQuestion).toBe('function');
    });
  });

  describe('createRuntimeCompositionRoot', () => {
    it('returns In-Memory root when not running in Tauri', () => {
      const root = createRuntimeCompositionRoot('dev-1');

      expect(root.uow).toBeInstanceOf(InMemoryUnitOfWork);
    });

    it('returns production root with SqliteUnitOfWork when __TAURI_INTERNALS__ is present', () => {
      if (typeof window === 'undefined') {
        (globalThis as any).window = globalThis;
      }
      (window as any).__TAURI_INTERNALS__ = {};

      const root = createRuntimeCompositionRoot('dev-1');

      expect(root.uow).toBeInstanceOf(SqliteUnitOfWork);
      expect(typeof root.questionApp.createPublishedQuestion).toBe('function');
    });
  });
});
