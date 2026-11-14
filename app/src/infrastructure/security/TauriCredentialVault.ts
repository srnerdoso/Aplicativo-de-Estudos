import { invoke } from '@tauri-apps/api/core';
import {
  CredentialVaultRef,
  ISecureCredentialVaultPort,
  SecurityPolicy,
} from '../../domain/security';

export type TauriInvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export class TauriCredentialVault implements ISecureCredentialVaultPort {
  constructor(private readonly invokeFn: TauriInvokeFn = invoke) {}

  public async saveCredential(vaultRef: CredentialVaultRef, rawSecret: string): Promise<void> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    SecurityPolicy.validateApiKeyFormat(vaultRef.provider, rawSecret);
    await this.invokeFn<void>('vault_save_secret', {
      key: vaultRef.vaultUri,
      secret: rawSecret.trim(),
    });
  }

  public async hasConfiguredCredential(vaultRef: CredentialVaultRef): Promise<boolean> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    return await this.invokeFn<boolean>('vault_has_secret', {
      key: vaultRef.vaultUri,
    });
  }

  public async deleteCredential(vaultRef: CredentialVaultRef): Promise<void> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    await this.invokeFn<void>('vault_delete_secret', {
      key: vaultRef.vaultUri,
    });
  }

  public toJSON(): Record<string, unknown> {
    return {};
  }
}
