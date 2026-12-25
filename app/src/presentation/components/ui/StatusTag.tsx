import type { ReactNode } from "react";
import { cn } from "../../lib/cn";

type StatusTagVariant = "active" | "trashed";

const VARIANT_CLASSES: Record<StatusTagVariant, string> = {
  active: "border-success text-success",
  trashed: "border-danger text-danger",
};

interface StatusTagProps {
  readonly variant: StatusTagVariant;
  readonly children: ReactNode;
}

export function StatusTag({ variant, children }: StatusTagProps) {
  return (
    <span
      className={cn(
        "font-mono text-[11px] tracking-[0.03em] px-[7px] py-[2px] rounded-sm border bg-bg-primary shrink-0",
        VARIANT_CLASSES[variant],
      )}
    >
      {children}
    </span>
  );
}
