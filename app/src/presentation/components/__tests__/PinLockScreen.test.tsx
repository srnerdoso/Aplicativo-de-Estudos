import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PinLockScreen, sanitizePinInput, validatePinInput } from '../PinLockScreen';

describe('PinLockScreen (RF-120)', () => {
  it('sanitizes non-digit characters and enforces max 12 digits', () => {
    expect(sanitizePinInput('12ab3456')).toBe('123456');
    expect(sanitizePinInput('123456789012345')).toBe('123456789012');
    expect(sanitizePinInput('abcd')).toBe('');
  });

  it('validates PIN length between 4 and 12 digits', () => {
    expect(validatePinInput('123')).not.toBeNull();
    expect(validatePinInput('1234')).toBeNull();
    expect(validatePinInput('123456789012')).toBeNull();
    expect(validatePinInput('1234567890123')).not.toBeNull();
    expect(validatePinInput('12a4')).not.toBeNull();
  });

  it('renders accessible dialog markup with password numeric input and submit button', () => {
    const html = renderToStaticMarkup(
      React.createElement(PinLockScreen, {
        onUnlock: vi.fn(),
        verifyPin: vi.fn().mockResolvedValue(true),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('StudyApp Bloqueado');
    expect(html).toContain('type="password"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('Desbloquear');
  });
});
