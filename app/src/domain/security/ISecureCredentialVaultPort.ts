import { CredentialVaultRef } from './CredentialVaultRef';

export interface ISecureCredentialVaultPort {
  saveCredential(vaultRef: CredentialVaultRef, rawSecret: string): Promise<void>;
  hasConfiguredCredential(vaultRef: CredentialVaultRef): Promise<boolean>;
  deleteCredential(vaultRef: CredentialVaultRef): Promise<void>;
}
