import { ValueObject } from '../shared/ValueObject';
import { InvariantViolationException } from '../shared/DomainException';

export type CredentialProvider = 'gemini' | 'google_drive_oauth' | string;

export interface CredentialVaultRefProps {
  readonly provider: CredentialProvider;
  readonly vaultUri: string;
}

export class CredentialVaultRef extends ValueObject<CredentialVaultRefProps> {
  constructor(props: CredentialVaultRefProps) {
    if (!props.provider || typeof props.provider !== 'string' || props.provider.trim().length === 0) {
      throw new InvariantViolationException('SEC-01', 'provider cannot be empty');
    }
    if (
      !props.vaultUri ||
      typeof props.vaultUri !== 'string' ||
      !props.vaultUri.startsWith('keychain://')
    ) {
      throw new InvariantViolationException(
        'SEC-01',
        `vaultUri must strictly use the 'keychain://' scheme (e.g., 'keychain://studyapp/gemini-api-key'). Received: '${props.vaultUri}'. Plaintext secrets are strictly prohibited.`
      );
    }
    super({
      provider: props.provider.trim(),
      vaultUri: props.vaultUri.trim(),
    });
  }

  public get provider(): CredentialProvider {
    return this.props.provider;
  }

  public get vaultUri(): string {
    return this.props.vaultUri;
  }

  public static create(provider: CredentialProvider, vaultUri: string): CredentialVaultRef {
    return new CredentialVaultRef({ provider, vaultUri });
  }

  public static forGemini(keyName: string = 'gemini-api-key'): CredentialVaultRef {
    return new CredentialVaultRef({
      provider: 'gemini',
      vaultUri: `keychain://studyapp/${keyName}`,
    });
  }

  public static forGoogleDrive(tokenName: string = 'google-drive-oauth'): CredentialVaultRef {
    return new CredentialVaultRef({
      provider: 'google_drive_oauth',
      vaultUri: `keychain://studyapp/${tokenName}`,
    });
  }
}
