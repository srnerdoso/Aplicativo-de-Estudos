import React, { useState } from 'react';

export interface PinLockScreenProps {
  onUnlock: () => void;
  verifyPin: (pin: string) => Promise<boolean>;
  title?: string;
  subtitle?: string;
  maxAttempts?: number;
}

export function sanitizePinInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 12);
}

export function validatePinInput(pin: string): string | null {
  if (pin.length < 4 || pin.length > 12 || !/^\d+$/.test(pin)) {
    return 'O PIN deve conter entre 4 e 12 dígitos.';
  }
  return null;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  onUnlock,
  verifyPin,
  title = 'StudyApp Bloqueado',
  subtitle = 'Digite seu PIN de 4 a 12 dígitos para desbloquear.',
  maxAttempts = 5,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);

  const isLockedOut = failedAttempts >= maxAttempts;

  const handlePinChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = sanitizePinInput(event.target.value);
    setPin(digitsOnly);
    if (error) setError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLockedOut || isVerifying) return;

    const validationError = validatePinInput(pin);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsVerifying(true);
    setError(null);

    try {
      const isValid = await verifyPin(pin);
      if (isValid) {
        setPin('');
        setFailedAttempts(0);
        onUnlock();
      } else {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        setPin('');
        if (nextAttempts >= maxAttempts) {
          setError('Número máximo de tentativas excedido. Aguarde antes de tentar novamente.');
        } else {
          setError(`PIN incorreto. Tentativa ${nextAttempts} de ${maxAttempts}.`);
        }
      }
    } catch {
      setError('Falha ao verificar o PIN. Tente novamente.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-lock-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl">
        <div className="mb-6 text-center">
          <h1 id="pin-lock-title" className="text-xl font-semibold tracking-tight">
            {title}
          </h1>
          <p className="mt-2 text-sm text-slate-400">{subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="pin-lock-input" className="sr-only">
              PIN de desbloqueio
            </label>
            <input
              id="pin-lock-input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              disabled={isVerifying || isLockedOut}
              value={pin}
              onChange={handlePinChange}
              placeholder="••••"
              aria-invalid={error ? 'true' : 'false'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center text-2xl tracking-[0.4em] text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50"
            />
          </div>

          {error && (
            <p
              role="alert"
              aria-live="assertive"
              className="text-center text-sm font-medium text-rose-400"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isVerifying || isLockedOut || pin.length < 4}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isVerifying ? 'Verificando...' : 'Desbloquear'}
          </button>
        </form>
      </div>
    </div>
  );
};
