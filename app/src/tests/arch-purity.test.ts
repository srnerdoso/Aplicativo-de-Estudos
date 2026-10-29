/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  Entity,
  AggregateRoot,
  ValueObject,
  DomainEvent,
  DomainException,
  InvariantViolationException,
  Result,
} from '../domain/shared';

function getDomainTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') {
        files = files.concat(getDomainTsFiles(fullPath));
      }
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      files.push(fullPath);
    }
  }

  return files;
}

describe('Guardrail 1: Absolute Domain Purity', () => {
  const domainDir = path.resolve(process.cwd(), 'src/domain');

  it('scans domain files and verifies zero forbidden imports', () => {
    expect(fs.existsSync(domainDir)).toBe(true);
    const domainFiles = getDomainTsFiles(domainDir);
    expect(domainFiles.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /@tauri-apps/,
      /\btauri\b/,
      /\breact\b/,
      /\breact-dom\b/,
      /\bzustand\b/,
      /\bzod\b/,
      /\bsqlite\b/,
      /\brusqlite\b/,
      /\bbetter-sqlite3\b/,
      /@google/,
      /\bnode:/,
      /['"](fs|path|crypto|os|process|child_process|net|http|https)['"]/,
    ];

    const violations: { file: string; line: number; importStatement: string }[] = [];

    const importRegex = /(?:import\s+(?:[\s\S]*?from\s+)?|export\s+[\s\S]*?from\s+|require\s*\()\s*['"]([^'"]+)['"]/g;

    for (const filePath of domainFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let match: RegExpExecArray | null;
        importRegex.lastIndex = 0;
        while ((match = importRegex.exec(line)) !== null) {
          const importSource = match[1];
          for (const pattern of forbiddenPatterns) {
            if (pattern.test(importSource)) {
              violations.push({
                file: path.relative(domainDir, filePath),
                line: i + 1,
                importStatement: line.trim(),
              });
            }
          }
        }
      }
    }

    expect(
      violations,
      `Guardrail 1 Violation: Found forbidden imports in domain layer:\n${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });

  describe('Pure DDD Primitives Behavioral Contracts', () => {
    class TestVo extends ValueObject<{ a: number; b: string }> {}

    it('ValueObject enforces deep immutability and structural equality', () => {
      const vo1 = new TestVo({ a: 1, b: 'hello' });
      const vo2 = new TestVo({ a: 1, b: 'hello' });
      const vo3 = new TestVo({ a: 2, b: 'hello' });

      expect(Object.isFrozen(vo1.props)).toBe(true);
      expect(vo1.equals(vo2)).toBe(true);
      expect(vo1.equals(vo3)).toBe(false);
      expect(vo1.equals(null)).toBe(false);
      expect(vo1.equals(undefined)).toBe(false);
    });

    class TestEntity extends Entity<string> {}

    it('Entity enforces identity-based equality', () => {
      const e1 = new TestEntity('id-1');
      const e2 = new TestEntity('id-1');
      const e3 = new TestEntity('id-2');

      expect(e1.equals(e2)).toBe(true);
      expect(e1.equals(e3)).toBe(false);
      expect(e1.equals(null)).toBe(false);
    });

    class TestAggregate extends AggregateRoot<string> {
      constructor(id: string) {
        super(id);
      }

      public doSomething(): void {
        const event: DomainEvent = {
          eventId: 'evt-1',
          eventName: 'SomethingDone',
          aggregateId: this.id,
          occurredAt: new Date().toISOString(),
        };
        this.addDomainEvent(event);
      }
    }

    it('AggregateRoot accumulates, peeks, and pulls domain events', () => {
      const agg = new TestAggregate('agg-1');
      expect(agg.peekDomainEvents().length).toBe(0);

      agg.doSomething();
      expect(agg.peekDomainEvents().length).toBe(1);
      expect(agg.peekDomainEvents()[0].eventName).toBe('SomethingDone');

      const pulled = agg.pullDomainEvents();
      expect(pulled.length).toBe(1);
      expect(pulled[0].eventName).toBe('SomethingDone');
      // Buffer drained
      expect(agg.peekDomainEvents().length).toBe(0);
      expect(agg.pullDomainEvents().length).toBe(0);
    });

    it('DomainException and InvariantViolationException preserve error hierarchy', () => {
      const domEx = new DomainException('general error', 'ERR_CODE', 'INV-01');
      expect(domEx instanceof Error).toBe(true);
      expect(domEx instanceof DomainException).toBe(true);
      expect(domEx.code).toBe('ERR_CODE');
      expect(domEx.invariantId).toBe('INV-01');

      const invEx = new InvariantViolationException('K-01', 'DAG violation');
      expect(invEx instanceof Error).toBe(true);
      expect(invEx instanceof DomainException).toBe(true);
      expect(invEx instanceof InvariantViolationException).toBe(true);
      expect(invEx.code).toBe('INVARIANT_K-01_VIOLATION');
      expect(invEx.invariantId).toBe('K-01');
      expect(invEx.message).toContain('[K-01] DAG violation');
    });

    it('Result handles success, failure, and combination', () => {
      const okResult = Result.ok<number, string>(42);
      expect(okResult.isSuccess).toBe(true);
      expect(okResult.isFailure).toBe(false);
      expect(okResult.getValue()).toBe(42);
      expect(() => okResult.getError()).toThrow();

      const failResult = Result.fail<number, string>('failed');
      expect(failResult.isSuccess).toBe(false);
      expect(failResult.isFailure).toBe(true);
      expect(failResult.getError()).toBe('failed');
      expect(() => failResult.getValue()).toThrow();

      const combinedOk = Result.combine([Result.ok(1), Result.ok('a')]);
      expect(combinedOk.isSuccess).toBe(true);

      const combinedFail = Result.combine([Result.ok(1), Result.fail('err'), Result.ok(2)]);
      expect(combinedFail.isFailure).toBe(true);
      expect(combinedFail.getError()).toBe('err');
    });
  });
});
