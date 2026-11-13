import { CredentialVaultRef } from './CredentialVaultRef';
import { InvariantViolationException } from '../shared/DomainException';

export * from './CredentialVaultRef';

export class SecurityPolicy {
  public static readonly MIN_PIN_LENGTH = 4;
  public static readonly MAX_PIN_LENGTH = 12;

  public static validatePin(pin: string): void {
    if (typeof pin !== 'string') {
      throw new InvariantViolationException('SEC-02', 'PIN must be a string');
    }
    const trimmed = pin.trim();
    if (trimmed.length < SecurityPolicy.MIN_PIN_LENGTH || trimmed.length > SecurityPolicy.MAX_PIN_LENGTH) {
      throw new InvariantViolationException(
        'SEC-02',
        `PIN length must be between ${SecurityPolicy.MIN_PIN_LENGTH} and ${SecurityPolicy.MAX_PIN_LENGTH} digits`
      );
    }
    if (!/^\d+$/.test(trimmed)) {
      throw new InvariantViolationException('SEC-02', 'PIN must contain only numeric digits');
    }
  }

  public static validateCredentialVaultRef(vaultRef: CredentialVaultRef): void {
    if (!vaultRef || !(vaultRef instanceof CredentialVaultRef)) {
      throw new InvariantViolationException('SEC-01', 'Invalid CredentialVaultRef instance');
    }
    if (!vaultRef.vaultUri.startsWith('keychain://')) {
      throw new InvariantViolationException('SEC-01', "vaultUri must start with 'keychain://'");
    }
  }

  public static validateApiKeyFormat(provider: string, rawApiKey: string): void {
    if (!provider || typeof provider !== 'string' || provider.trim().length === 0) {
      throw new InvariantViolationException('SEC-01', 'Credential provider cannot be empty');
    }
    if (typeof rawApiKey !== 'string') {
      throw new InvariantViolationException('SEC-01', 'API key must be a string');
    }
    const trimmed = rawApiKey.trim();
    if (trimmed.length < 8) {
      throw new InvariantViolationException(
        'SEC-01',
        'API key must contain at least 8 non-whitespace characters'
      );
    }
    if (/\s/.test(trimmed)) {
      throw new InvariantViolationException(
        'SEC-01',
        'API key cannot contain whitespace characters'
      );
    }
  }
}
