import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App, SyncTargetField } from '../../App';
import { createTestingCompositionRoot } from '../../infrastructure/composition/CompositionRoot';

describe('SyncTargetValidationUi WCAG 3.3.1 (#30)', () => {
  it('renders required input and disabled Connect button when sync target is empty', () => {
    const root = createTestingCompositionRoot({ deviceId: 'ui-sync-val-1' });
    const html = renderToStaticMarkup(
      React.createElement(App as React.FC<any>, {
        compositionRoot: root,
        initialSection: 'sync_settings',
      })
    );

    expect(html).toContain('id="sync-target-input"');
    expect(html).toMatch(/id="sync-target-input"[^>]*required=""/);
    expect(html).toMatch(/id="sync-target-input"[^>]*aria-required="true"/);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Conectar<\/button>/);
  });

  it('does not set aria-invalid when SyncTargetField has a valid value and no error', () => {
    const html = renderToStaticMarkup(
      React.createElement(SyncTargetField, {
        providerId: 'local_folder',
        value: 'C:\\Users\\Estudo\\Sync',
        placeholder: 'Pasta local',
        disabled: false,
        isNativePickerSupported: true,
        required: true,
        invalid: false,
        errorMessage: null,
        onChange: () => {},
        onPickFolder: () => {},
      })
    );

    expect(html).toContain('required=""');
    expect(html).toContain('aria-required="true"');
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toContain('role="alert"');
  });

  it('sets aria-invalid="true" and renders role="alert" error message when invalid', () => {
    const html = renderToStaticMarkup(
      React.createElement(SyncTargetField, {
        providerId: 'local_folder',
        value: '',
        placeholder: 'Pasta local',
        disabled: false,
        isNativePickerSupported: true,
        required: true,
        invalid: true,
        errorMessage: 'Informe a pasta ou conta de destino',
        onChange: () => {},
        onPickFolder: () => {},
      })
    );

    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="sync-target-error"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Informe a pasta ou conta de destino');
  });

  it('applies required, aria-required, and aria-invalid for non-local_folder providers', () => {
    const html = renderToStaticMarkup(
      React.createElement(SyncTargetField, {
        providerId: 'google_drive',
        value: '',
        placeholder: 'Conta Google',
        disabled: false,
        isNativePickerSupported: false,
        required: true,
        invalid: true,
        errorMessage: 'Informe a pasta ou conta de destino',
        onChange: () => {},
        onPickFolder: () => {},
      })
    );

    expect(html).toContain('required=""');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Informe a pasta ou conta de destino');
  });
});
