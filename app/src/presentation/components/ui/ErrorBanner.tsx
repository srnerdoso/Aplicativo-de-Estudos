import { AlertIcon, CloseIcon } from "../Icons";

interface ErrorBannerProps {
  readonly message: string;
  readonly onDismiss?: () => void;
  readonly dismissAriaLabel?: string;
}

export function ErrorBanner({
  message,
  onDismiss,
  dismissAriaLabel,
}: ErrorBannerProps) {
  return (
    <div
      className="flex items-center justify-between gap-3 px-[14px] py-3 bg-danger-tint border border-danger border-l-[length:var(--bar-width)] border-l-danger rounded-sm text-text-primary text-[13px]"
      role="alert"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-danger inline-flex shrink-0">
          <AlertIcon size={16} />
        </span>
        <span>{message}</span>
      </div>
      {onDismiss ? (
        <button
          type="button"
          className="bg-transparent border-none text-text-secondary cursor-pointer p-1 inline-flex rounded-sm hover:text-text-primary"
          onClick={onDismiss}
          aria-label={dismissAriaLabel}
        >
          <CloseIcon size={14} />
        </button>
      ) : null}
    </div>
  );
}
