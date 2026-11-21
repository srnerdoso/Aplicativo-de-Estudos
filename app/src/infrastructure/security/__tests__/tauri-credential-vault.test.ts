import { describe, it, expect, vi } from 'vitest';
import { TauriCredentialVault, TauriInvokeFn } from '../TauriCredentialVault';
import { CredentialVaultRef } from '../../../domain/security/CredentialVaultRef';
import { InvariantViolationException } from '../../../domain/shared/DomainException';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';
import { StudyAppCompositionRoot } from '../../composition/CompositionRoot';

describe('TauriCredentialVault', () => {
  const validRef = CredentialVaultRef.forGemini('gemini-api-key');
  const validKey = 'AIzaSyA1234567890abcdefghijklmnopqrst';

  it('1. saveCredential validates ref and key, trims rawSecret before calling invokeFn with vault_save_secret', async () => {
    const mockInvoke = vi.fn().mockResolvedValue(undefined);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    const untrimmedKey = `   ${validKey}   `;
    await vault.saveCredential(validRef, untrimmedKey);

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('vault_save_secret', {
      key: 'keychain://studyapp/gemini-api-key',
      secret: validKey,
    });
  });

  it('2. JSON.stringify(vault) never contains the secret string', async () => {
    const mockInvoke = vi.fn().mockResolvedValue(undefined);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    await vault.saveCredential(validRef, validKey);

    const serialized = JSON.stringify(vault);
    expect(serialized).not.toContain(validKey);
    expect(serialized).toBe('{}');
  });

  it('3. hasConfiguredCredential calls invokeFn with vault_has_secret and returns boolean result', async () => {
    const mockInvoke = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    const resultTrue = await vault.hasConfiguredCredential(validRef);
    expect(resultTrue).toBe(true);
    expect(mockInvoke).toHaveBeenNthCalledWith(1, 'vault_has_secret', {
      key: 'keychain://studyapp/gemini-api-key',
    });

    const resultFalse = await vault.hasConfiguredCredential(validRef);
    expect(resultFalse).toBe(false);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, 'vault_has_secret', {
      key: 'keychain://studyapp/gemini-api-key',
    });
  });

  it('4. deleteCredential calls invokeFn with vault_delete_secret', async () => {
    const mockInvoke = vi.fn().mockResolvedValue(undefined);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    await vault.deleteCredential(validRef);

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(mockInvoke).toHaveBeenCalledWith('vault_delete_secret', {
      key: 'keychain://studyapp/gemini-api-key',
    });
  });

  it('5. short/empty/whitespace API keys throw InvariantViolationException (SEC-01) WITHOUT calling invokeFn', async () => {
    const mockInvoke = vi.fn();
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    const invalidKeys = [
      '',
      '   ',
      'short',
      '1234567',
      'key with spaces inside 123456',
    ];

    for (const key of invalidKeys) {
      await expect(vault.saveCredential(validRef, key)).rejects.toThrow(
        InvariantViolationException
      );
      await expect(vault.saveCredential(validRef, key)).rejects.toThrow(/SEC-01/);
    }

    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('6. empty/invalid CredentialVaultRef fails validation WITHOUT calling invokeFn', async () => {
    const mockInvoke = vi.fn();
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    const invalidRefs = [
      null as unknown as CredentialVaultRef,
      undefined as unknown as CredentialVaultRef,
      {} as unknown as CredentialVaultRef,
      { provider: 'gemini', vaultUri: 'invalid://uri' } as unknown as CredentialVaultRef,
    ];

    for (const invalidRef of invalidRefs) {
      await expect(vault.saveCredential(invalidRef, validKey)).rejects.toThrow(
        InvariantViolationException
      );
      await expect(vault.hasConfiguredCredential(invalidRef)).rejects.toThrow(
        InvariantViolationException
      );
      await expect(vault.deleteCredential(invalidRef)).rejects.toThrow(
        InvariantViolationException
      );
    }

    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('7. IPC error propagation: if invokeFn rejects, the rejection propagates cleanly without swallowing errors', async () => {
    const ipcError = new Error('OS Keyring unavailable or locked');
    const mockInvoke = vi.fn().mockRejectedValue(ipcError);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);

    await expect(vault.saveCredential(validRef, validKey)).rejects.toThrow(
      'OS Keyring unavailable or locked'
    );
    await expect(vault.hasConfiguredCredential(validRef)).rejects.toThrow(
      'OS Keyring unavailable or locked'
    );
    await expect(vault.deleteCredential(validRef)).rejects.toThrow(
      'OS Keyring unavailable or locked'
    );

    expect(mockInvoke).toHaveBeenCalledTimes(3);
  });

  it('8. default constructor instantiates without requiring invokeFn parameter', () => {
    const defaultVault = new TauriCredentialVault();
    expect(defaultVault).toBeInstanceOf(TauriCredentialVault);
  });

  it('9. hydrateCredentialStatus updates hasConfiguredAiKey to true when vault already has a persisted key', async () => {
    const mockInvoke = vi.fn().mockResolvedValue(true);
    const vault = new TauriCredentialVault(mockInvoke as unknown as TauriInvokeFn);
    const mockRoot = {
      credentialVault: vault,
    } as unknown as StudyAppCompositionRoot;

    const store = createSupportingFlowsStore(mockRoot);
    expect(store.getState().hasConfiguredAiKey).toBe(false);

    const hasKey = await store.getState().hydrateCredentialStatus();

    expect(hasKey).toBe(true);
    expect(store.getState().hasConfiguredAiKey).toBe(true);
    expect(mockInvoke).toHaveBeenCalledWith('vault_has_secret', {
      key: 'keychain://studyapp/gemini-api-key',
    });
  });
});
