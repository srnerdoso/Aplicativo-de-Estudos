import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App, AppProps, pickSyncFolderPath, SyncTargetField } from '../../App';
import type { IFolderPickerPort } from '../../infrastructure/sync/TauriFolderPicker';

describe('SyncFolderPickerUi (Issue #18)', () => {
  it('pickSyncFolderPath returns the selected folder path when picker resolves a non-empty string', async () => {
    const picker: IFolderPickerPort = {
      isSupported: () => true,
      pickDirectory: vi.fn().mockResolvedValue('C:\\Users\\aluno\\StudyAppSync'),
    };

    const result = await pickSyncFolderPath(picker, 'C:\\Users\\aluno\\OldSync');

    expect(result).toBe('C:\\Users\\aluno\\StudyAppSync');
    expect(picker.pickDirectory).toHaveBeenCalledWith({
      title: 'Selecionar pasta de sincronização do StudyApp',
      defaultPath: 'C:\\Users\\aluno\\OldSync',
    });
  });

  it('pickSyncFolderPath preserves currentPath untouched when picker resolves null (user canceled)', async () => {
    const picker: IFolderPickerPort = {
      isSupported: () => true,
      pickDirectory: vi.fn().mockResolvedValue(null),
    };

    const result = await pickSyncFolderPath(picker, 'C:\\Users\\aluno\\ExistingSync');

    expect(result).toBe('C:\\Users\\aluno\\ExistingSync');
  });

  it('renders "Selecionar Pasta" button for local_folder in App sync_settings', () => {
    const mockPicker: IFolderPickerPort = {
      isSupported: () => true,
      pickDirectory: vi.fn().mockResolvedValue(null),
    };

    const appProps: AppProps = { initialSection: 'sync_settings', folderPicker: mockPicker };
    const html = renderToStaticMarkup(createElement(App as (props: AppProps) => ReturnType<typeof App>, appProps));

    expect(html).toContain('Selecionar Pasta');
    expect(html).toContain('sync-target-input');
  });

  it('does not render "Selecionar Pasta" button when provider is google_drive', () => {
    const html = renderToStaticMarkup(
      createElement(SyncTargetField, {
        providerId: 'google_drive',
        value: 'usuario@gmail.com',
        placeholder: 'Conta Google',
        disabled: false,
        isNativePickerSupported: true,
        onChange: () => {},
        onPickFolder: () => {},
      }),
    );

    expect(html).not.toContain('Selecionar Pasta');
    expect(html).toContain('sync-target-input');
  });

  it('disables "Selecionar Pasta" button when already connected or syncing', () => {
    const html = renderToStaticMarkup(
      createElement(SyncTargetField, {
        providerId: 'local_folder',
        value: 'C:\\Sync\\StudyApp',
        placeholder: 'Selecione a pasta',
        disabled: true,
        isNativePickerSupported: true,
        onChange: () => {},
        onPickFolder: () => {},
      }),
    );

    expect(html).toContain('Selecionar Pasta');
    expect(html).toContain('disabled=""');
  });
});
