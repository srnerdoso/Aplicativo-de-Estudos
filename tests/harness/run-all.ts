/**
 * StudyApp E2E Test Suite - Master CLI Runner
 * Executes all 4 Tiers of E2E test suites with ANSI reporting and exit codes.
 */

import { runAllSuites } from './runner.ts';
import type { RunnerOptions, TestTier } from './types.ts';

// -------------------------------------------------------------
// Import Tier 1 Suites (Feature Coverage in Isolation)
// -------------------------------------------------------------
import '../e2e/tier1-features/bc01-knowledge-questions.test.ts';
import '../e2e/tier1-features/bc02-simulations-attempts.test.ts';
import '../e2e/tier1-features/bc03-analytics-weakpoints.test.ts';
import '../e2e/tier1-features/bc04-materials-rag.test.ts';
import '../e2e/tier1-features/bc05-ai-orchestration.test.ts';
import '../e2e/tier1-features/bc06-lifecycle-backup.test.ts';
import '../e2e/tier1-features/bc07-sync-engine.test.ts';
import '../e2e/tier1-features/bc08-security-settings.test.ts';
import '../e2e/tier1-features/guardrails-architecture.test.ts';

// -------------------------------------------------------------
// Import Tier 2 Suites (Boundary & Corner Cases)
// -------------------------------------------------------------
import '../e2e/tier2-boundaries/knowledge-dag-boundaries.test.ts';
import '../e2e/tier2-boundaries/analytics-scoring-boundaries.test.ts';
import '../e2e/tier2-boundaries/import-dedup-boundaries.test.ts';
import '../e2e/tier2-boundaries/hlc-sync-boundaries.test.ts';
import '../e2e/tier2-boundaries/backup-restore-boundaries.test.ts';
import '../e2e/tier2-boundaries/security-redaction-boundaries.test.ts';

// -------------------------------------------------------------
// Import Tier 3 Suites (Cross-Feature Combinations)
// -------------------------------------------------------------
import '../e2e/tier3-combinations/cross-bc-snapshot-immutability.test.ts';
import '../e2e/tier3-combinations/cross-bc-simulation-to-weakpoints.test.ts';
import '../e2e/tier3-combinations/cross-bc-anti-spoiler-lifecycle.test.ts';
import '../e2e/tier3-combinations/cross-bc-cascade-trashing-restore.test.ts';
import '../e2e/tier3-combinations/cross-bc-ai-staging-to-question.test.ts';
import '../e2e/tier3-combinations/cross-bc-sync-derived-table-isolation.test.ts';

// -------------------------------------------------------------
// Import Tier 4 Suites (Real-World Application Scenarios)
// -------------------------------------------------------------
import '../e2e/tier4-scenarios/scenario-01-full-study-exam-lifecycle.test.ts';
import '../e2e/tier4-scenarios/scenario-02-ai-tutor-anti-spoiler-workflow.test.ts';
import '../e2e/tier4-scenarios/scenario-03-study-material-rag-pipeline.test.ts';
import '../e2e/tier4-scenarios/scenario-04-multi-device-sync-conflict-resolution.test.ts';
import '../e2e/tier4-scenarios/scenario-05-disaster-recovery-and-derived-rebuild.test.ts';

async function main() {
  const args = process.argv.slice(2);
  const options: RunnerOptions = {};

  for (const arg of args) {
    if (arg.startsWith('--tier=')) {
      const tierNum = parseInt(arg.split('=')[1], 10) as TestTier;
      if ([1, 2, 3, 4].includes(tierNum)) {
        options.tierFilter = tierNum;
      }
    } else if (arg.startsWith('--filter=')) {
      options.pattern = arg.split('=')[1];
    } else if (arg === '--bail') {
      options.bailOnError = true;
    }
  }

  const result = await runAllSuites(options);
  process.exit(result.exitCode);
}

main().catch((err) => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});
