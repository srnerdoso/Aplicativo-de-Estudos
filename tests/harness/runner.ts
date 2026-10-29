/**
 * StudyApp E2E Test Infrastructure - Test Runner
 * Deterministic test runner with ANSI pass/fail reporting, timing, and Tier filtering.
 */

import type { HarnessContext, RunnerOptions, SuiteSummary, TestResult, TestSuite, TestTier } from './types.ts';
import { TestHarness } from './TestHarness.ts';

const registeredSuites: TestSuite[] = [];

export function defineSuite(name: string, tier: TestTier, defineFn: (context: SuiteBuilder) => void): void {
  const suite: TestSuite = {
    name,
    tier,
    cases: [],
  };

  const builder: SuiteBuilder = {
    it(id: string, testName: string, featureOrContext: string, fn: (ctx: HarnessContext) => Promise<void> | void) {
      suite.cases.push({
        id,
        name: testName,
        tier,
        featureOrContext,
        fn,
      });
    },
  };

  defineFn(builder);
  registeredSuites.push(suite);
}

export interface SuiteBuilder {
  it(
    id: string,
    testName: string,
    featureOrContext: string,
    fn: (ctx: HarnessContext) => Promise<void> | void
  ): void;
}

export async function runAllSuites(options: RunnerOptions = {}): Promise<{ total: number; passed: number; failed: number; exitCode: number }> {
  const harness = TestHarness.create();
  const results: TestResult[] = [];
  const summaries: SuiteSummary[] = [];

  const tierFilter = options.tierFilter;
  const pattern = options.pattern ? new RegExp(options.pattern, 'i') : null;

  console.log('\n' + '='.repeat(80));
  console.log('   StudyApp E2E Test Suite Runner - Milestone M-TEST');
  console.log('   Mode: 100% Offline, Deterministic, Opaque-Box Requirement Verification');
  if (tierFilter) console.log(`   Filter: Tier ${tierFilter} only`);
  console.log('='.repeat(80) + '\n');

  const startTime = Date.now();

  for (const suite of registeredSuites) {
    if (tierFilter && suite.tier !== tierFilter) {
      continue;
    }
    if (pattern && !pattern.test(suite.name)) {
      continue;
    }

    console.log(`\n\x1b[1m\x1b[36m[Tier ${suite.tier}] Suite: ${suite.name}\x1b[0m`);
    let suitePassed = 0;
    let suiteFailed = 0;
    const suiteStart = Date.now();

    for (const testCase of suite.cases) {
      harness.reset();
      const testStart = Date.now();
      try {
        await testCase.fn(harness);
        const duration = Date.now() - testStart;
        suitePassed++;
        results.push({
          suiteName: suite.name,
          testId: testCase.id,
          testName: testCase.name,
          tier: suite.tier,
          passed: true,
          durationMs: duration,
        });
        console.log(`  \x1b[32m✔\x1b[0m [${testCase.id}] ${testCase.name} \x1b[90m(${duration}ms)\x1b[0m`);
      } catch (err: unknown) {
        const duration = Date.now() - testStart;
        suiteFailed++;
        const error = err as Error;
        results.push({
          suiteName: suite.name,
          testId: testCase.id,
          testName: testCase.name,
          tier: suite.tier,
          passed: false,
          durationMs: duration,
          error,
        });
        console.log(`  \x1b[31m✖\x1b[0m [${testCase.id}] ${testCase.name} \x1b[90m(${duration}ms)\x1b[0m`);
        console.log(`     \x1b[31mError:\x1b[0m ${error.message}`);
        if (error.stack) {
          const firstStackLine = error.stack.split('\n')[1] || '';
          console.log(`     \x1b[90m${firstStackLine.trim()}\x1b[0m`);
        }

        if (options.bailOnError) {
          console.log('\n\x1b[31mBailing on first failure as requested.\x1b[0m');
          break;
        }
      }
    }

    summaries.push({
      suiteName: suite.name,
      total: suite.cases.length,
      passed: suitePassed,
      failed: suiteFailed,
      durationMs: Date.now() - suiteStart,
    });
  }

  const totalDuration = Date.now() - startTime;
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n' + '='.repeat(80));
  console.log('   E2E Test Execution Summary');
  console.log('='.repeat(80));

  const tierCounts: Record<number, { total: number; passed: number; failed: number }> = {
    1: { total: 0, passed: 0, failed: 0 },
    2: { total: 0, passed: 0, failed: 0 },
    3: { total: 0, passed: 0, failed: 0 },
    4: { total: 0, passed: 0, failed: 0 },
  };

  for (const r of results) {
    if (tierCounts[r.tier]) {
      tierCounts[r.tier].total++;
      if (r.passed) tierCounts[r.tier].passed++;
      else tierCounts[r.tier].failed++;
    }
  }

  console.log(`   Tier 1 (Feature Coverage):     ${tierCounts[1].passed}/${tierCounts[1].total} passed`);
  console.log(`   Tier 2 (Boundary & Corners):   ${tierCounts[2].passed}/${tierCounts[2].total} passed`);
  console.log(`   Tier 3 (Cross-Combinations):   ${tierCounts[3].passed}/${tierCounts[3].total} passed`);
  console.log(`   Tier 4 (Real-World Scenarios): ${tierCounts[4].passed}/${tierCounts[4].total} passed`);
  console.log('-'.repeat(80));
  console.log(
    `   TOTAL: ${passed}/${total} passed (${failed} failed) in ${totalDuration}ms`
  );

  if (failed === 0) {
    console.log(`   \x1b[32m✔ SUCCESS: 100% of E2E test cases passed.\x1b[0m`);
  } else {
    console.log(`   \x1b[31m✖ FAILURE: ${failed} test cases failed.\x1b[0m`);
  }
  console.log('='.repeat(80) + '\n');

  return {
    total,
    passed,
    failed,
    exitCode: failed === 0 ? 0 : 1,
  };
}

export function getRegisteredSuites(): TestSuite[] {
  return registeredSuites;
}
