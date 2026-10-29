/**
 * Tier 1: Feature Coverage - BC-08 Security & Settings
 * Covers Features 14-15, 44 from PROJECT.md in isolation.
 */

import { assertContains, assertEqual, assertFalse, assertNotContains, assertThrowsInvariant, assertTrue } from '../../harness/assertions.ts';
import { defineSuite } from '../../harness/runner.ts';
import { SYNC_FIXTURES } from '../../fixtures/sync-fixtures.ts';

defineSuite('Tier 1: BC-08 Security & Settings', 1, (suite) => {
  suite.it(
    'T1-BC08-01',
    'Masks Google Gemini API keys in observability logs (SEC-01, Guardrail 5)',
    'BC-08 Sensitive Content Redaction (SEC-01)',
    async (ctx) => {
      const masked = ctx.engine.maskSensitiveContent(SYNC_FIXTURES.sampleLogsWithSecrets[0]);
      assertContains(masked, '[REDACTED_GEMINI_KEY]');
      assertNotContains(masked, 'AIzaSyD-1234567890abcdefghijklmnopqrstuv');
    }
  );

  suite.it(
    'T1-BC08-02',
    'Masks Google Drive OAuth tokens in observability logs (SEC-01, Guardrail 5)',
    'BC-08 OAuth Token Masking (SEC-01)',
    async (ctx) => {
      const masked = ctx.engine.maskSensitiveContent(SYNC_FIXTURES.sampleLogsWithSecrets[1]);
      assertContains(masked, '[REDACTED_OAUTH_TOKEN]');
      assertNotContains(masked, 'ya29.a0AfH6SMCx1234567890abcdefghijklmnopqrstuvwxyz-secret');
    }
  );

  suite.it(
    'T1-BC08-03',
    'Preserves benign logs without alteration',
    'BC-08 Log Fidelity Preservation',
    async (ctx) => {
      const clean = SYNC_FIXTURES.sampleLogsWithSecrets[2];
      const result = ctx.engine.maskSensitiveContent(clean);
      assertEqual(result, clean);
    }
  );

  suite.it(
    'T1-BC08-04',
    'Generates SHA-256 salted PIN hash and verifies matching input (SEC-02)',
    'BC-08 Device PIN Security (SEC-02)',
    async (ctx) => {
      const salt = 'dev-salt-12345';
      const pin = '4829';
      const hash = ctx.engine.createPinHash(salt, pin);

      assertTrue(ctx.engine.verifyPin(salt, pin, hash));
      assertFalse(ctx.engine.verifyPin(salt, '9999', hash));
    }
  );

  suite.it(
    'T1-BC08-05',
    'Rejects PINs with invalid lengths (shorter than 4 or longer than 12 digits)',
    'BC-08 PIN Boundary Validation (SEC-02)',
    async (ctx) => {
      assertThrowsInvariant(() => {
        ctx.engine.createPinHash('salt', '123'); // 3 digits (< 4)
      }, 'SEC-02');

      assertThrowsInvariant(() => {
        ctx.engine.createPinHash('salt', '1234567890123'); // 13 digits (> 12)
      }, 'SEC-02');
    }
  );

  suite.it(
    'T1-BC08-06',
    'Validates that fontScalePercent must fall between 85% and 150% (UI-01)',
    'BC-08 Visual Accessibility Bounds (UI-01)',
    async (ctx) => {
      // Valid settings
      ctx.engine.validateDeviceSettings({
        theme: 'high_contrast',
        fontScalePercent: 125,
        density: 'comfortable',
      });

      // Out of bounds (< 85%)
      assertThrowsInvariant(() => {
        ctx.engine.validateDeviceSettings({
          theme: 'light',
          fontScalePercent: 80,
          density: 'compact',
        });
      }, 'UI-01');

      // Out of bounds (> 150%)
      assertThrowsInvariant(() => {
        ctx.engine.validateDeviceSettings({
          theme: 'dark',
          fontScalePercent: 160,
          density: 'comfortable',
        });
      }, 'UI-01');
    }
  );
});
