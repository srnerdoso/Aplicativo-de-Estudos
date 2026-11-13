import {
  CredentialVaultRef,
  ISecureCredentialVaultPort,
  SecurityPolicy,
} from '../../domain/security';

export class InMemoryCredentialVault implements ISecureCredentialVaultPort {
  private readonly secrets = new Map<string, string>();

  public async saveCredential(vaultRef: CredentialVaultRef, rawSecret: string): Promise<void> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    SecurityPolicy.validateApiKeyFormat(vaultRef.provider, rawSecret);
    this.secrets.set(vaultRef.vaultUri, rawSecret.trim());
  }

  public async hasConfiguredCredential(vaultRef: CredentialVaultRef): Promise<boolean> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    const val = this.secrets.get(vaultRef.vaultUri);
    return typeof val === 'string' && val.length > 0;
  }

  public async deleteCredential(vaultRef: CredentialVaultRef): Promise<void> {
    SecurityPolicy.validateCredentialVaultRef(vaultRef);
    this.secrets.delete(vaultRef.vaultUri);
  }
}
