import { describe, expect, it, vi } from 'vitest';
import { TauriFolderPicker } from '../TauriFolderPicker';

describe('TauriFolderPicker', () => {
  it('returns selected directory path when Tauri dialog resolves a string', async () => {
    const openFn = vi.fn().mockResolvedValue('C:\\Users\\aluno\\StudyAppSync');
    const picker = new TauriFolderPicker({ isTauri: true, openFn });

    expect(picker.isSupported()).toBe(true);

    const selected = await picker.pickDirectory({
      title: 'Selecionar pasta de sincronização do StudyApp',
      defaultPath: 'C:\\Users\\aluno',
    });

    expect(selected).toBe('C:\\Users\\aluno\\StudyAppSync');
    expect(openFn).toHaveBeenCalledTimes(1);
    expect(openFn).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: 'Selecionar pasta de sincronização do StudyApp',
      defaultPath: 'C:\\Users\\aluno',
    });
  });

  it('returns first entry when dialog resolves an array of paths', async () => {
    const openFn = vi.fn().mockResolvedValue([
      'C:\\Users\\aluno\\SyncA',
      'C:\\Users\\aluno\\SyncB',
    ]);
    const picker = new TauriFolderPicker({ isTauri: true, openFn });

    const selected = await picker.pickDirectory();

    expect(selected).toBe('C:\\Users\\aluno\\SyncA');
  });

  it('returns null cleanly when user cancels dialog (resolves null)', async () => {
    const openFn = vi.fn().mockResolvedValue(null);
    const picker = new TauriFolderPicker({ isTauri: true, openFn });

    const selected = await picker.pickDirectory();

    expect(selected).toBeNull();
  });

  it('isSupported() returns false outside Tauri runtime and pickDirectory returns null without calling dialog', async () => {
    const openFn = vi.fn().mockResolvedValue('C:\\should-not-be-called');
    const picker = new TauriFolderPicker({ isTauri: false, openFn });

    expect(picker.isSupported()).toBe(false);
    const selected = await picker.pickDirectory();

    expect(selected).toBeNull();
    expect(openFn).not.toHaveBeenCalled();
  });
});
