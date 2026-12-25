import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/cn";

type ButtonVariant = "focal" | "ghost" | "danger" | "danger-outline";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  focal:
    "bg-accent-focal text-accent-focal-text border-accent-focal hover:enabled:bg-accent-focal-hover hover:enabled:border-accent-focal-hover",
  ghost:
    "bg-transparent text-text-primary border-border-hairline hover:enabled:border-border-strong hover:enabled:bg-bg-surface",
  danger:
    "bg-danger text-danger-text border-danger hover:enabled:bg-danger-hover hover:enabled:border-danger-hover",
  "danger-outline":
    "bg-transparent text-danger border-danger hover:enabled:bg-danger-tint",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
}

export function Button({
  variant = "ghost",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 h-9 px-[14px] rounded-sm border text-[13px] font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-[0.48] disabled:cursor-not-allowed",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
