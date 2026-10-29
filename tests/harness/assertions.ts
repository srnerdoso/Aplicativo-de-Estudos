/**
 * StudyApp E2E Test Infrastructure - Assertion Library
 * Provides precise assertions for domain rules, mathematical tolerances, and formal invariants.
 */

import assert from 'node:assert';

export class InvariantAssertionError extends Error {
  public readonly expectedInvariant: string;
  public readonly actualMessage: string;

  constructor(expectedInvariant: string, actualMessage: string, message: string) {
    super(message);
    this.expectedInvariant = expectedInvariant;
    this.actualMessage = actualMessage;
    this.name = 'InvariantAssertionError';
  }
}

export function assertEqual<T>(actual: T, expected: T, message?: string): void {
  assert.strictEqual(actual, expected, message || `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
}

export function assertNotEqual<T>(actual: T, expected: T, message?: string): void {
  assert.notStrictEqual(actual, expected, message || `Expected ${JSON.stringify(actual)} to NOT equal ${JSON.stringify(expected)}`);
}

export function assertDeepEqual<T>(actual: T, expected: T, message?: string): void {
  assert.deepStrictEqual(actual, expected, message || `Deep equality assertion failed`);
}

export function assertTrue(value: boolean, message?: string): void {
  assert.strictEqual(value, true, message || `Expected value to be true, got ${value}`);
}

export function assertFalse(value: boolean, message?: string): void {
  assert.strictEqual(value, false, message || `Expected value to be false, got ${value}`);
}

export function assertContains(haystack: string, needle: string, message?: string): void {
  assert.ok(
    haystack.includes(needle),
    message || `Expected string "${haystack.slice(0, 100)}..." to contain "${needle}"`
  );
}

export function assertNotContains(haystack: string, needle: string, message?: string): void {
  assert.ok(
    !haystack.includes(needle),
    message || `Expected string "${haystack.slice(0, 100)}..." to NOT contain "${needle}"`
  );
}

export function assertMatchesRegex(actual: string, pattern: RegExp, message?: string): void {
  assert.ok(
    pattern.test(actual),
    message || `Expected "${actual}" to match pattern ${pattern.toString()}`
  );
}

export function assertAlmostEqual(actual: number, expected: number, tolerance: number = 0.001, message?: string): void {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    message || `Expected ${actual} to be within ${tolerance} of ${expected} (actual diff: ${diff})`
  );
}

export function assertThrowsInvariant(fn: () => unknown, expectedInvariant: string, message?: string): void {
  let thrown = false;
  let caughtError: Error | null = null;
  try {
    fn();
  } catch (err: unknown) {
    thrown = true;
    caughtError = err as Error;
  }

  if (!thrown) {
    throw new InvariantAssertionError(
      expectedInvariant,
      'No error was thrown',
      message || `Expected function to throw InvariantViolationException with code [${expectedInvariant}], but nothing was thrown.`
    );
  }

  const errStr = String(caughtError?.message || caughtError);
  if (!errStr.includes(expectedInvariant)) {
    throw new InvariantAssertionError(
      expectedInvariant,
      errStr,
      message || `Expected error to contain invariant code [${expectedInvariant}], but caught: "${errStr}"`
    );
  }
}

export async function assertRejectsInvariant(
  action: Promise<unknown> | (() => Promise<unknown>),
  expectedInvariant: string,
  message?: string
): Promise<void> {
  let thrown = false;
  let caughtError: Error | null = null;
  try {
    const promise = typeof action === 'function' ? action() : action;
    await promise;
  } catch (err: unknown) {
    thrown = true;
    caughtError = err as Error;
  }

  if (!thrown) {
    throw new InvariantAssertionError(
      expectedInvariant,
      'No rejection occurred',
      message || `Expected async operation to reject with invariant [${expectedInvariant}], but resolved successfully.`
    );
  }

  const errStr = String(caughtError?.message || caughtError);
  if (!errStr.includes(expectedInvariant)) {
    throw new InvariantAssertionError(
      expectedInvariant,
      errStr,
      message || `Expected rejection to contain invariant code [${expectedInvariant}], but caught: "${errStr}"`
    );
  }
}
