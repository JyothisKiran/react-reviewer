import type { ReactNode } from "react";

type Props = {
  label: string;
  variant: "error" | "notice" | "info";
  role?: "alert" | "status";
  className?: string;
  children: ReactNode;
};

const styles = {
  error: {
    panel: "border-status-error bg-status-error-surface",
    icon: "text-status-error",
    label: "text-status-error",
  },
  notice: {
    panel: "border-status-notice bg-status-notice-surface",
    icon: "text-status-notice",
    label: "text-status-notice",
  },
  info: {
    panel: "border-rule bg-paper",
    icon: "text-ink",
    label: "text-ink",
  },
} as const;

export function StatusBanner({ label, variant, role, className = "", children }: Props) {
  const style = styles[variant];

  return (
    <div
      role={role}
      className={`flex min-w-0 items-start gap-3 rounded-control border p-3 sm:p-4 ${style.panel} ${className}`}
    >
      <span aria-hidden="true" className={`mt-0.5 shrink-0 ${style.icon}`}>
        {variant === "error" ? (
          <svg viewBox="0 0 20 20" fill="none" className="size-5">
            <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="m7.5 7.5 5 5m0-5-5 5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          </svg>
        ) : variant === "notice" ? (
          <svg viewBox="0 0 20 20" fill="none" className="size-5">
            <path d="m10 2.5 8 14H2l8-14Z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" />
            <path d="M10 7v4m0 2.5v.1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" fill="none" className="size-5">
            <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10 9v4m0-6v.1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
          </svg>
        )}
      </span>
      <div className="min-w-0 flex-1 text-sm text-ink">
        <p className={`mb-1 font-bold ${style.label}`}>{label}</p>
        {children}
      </div>
    </div>
  );
}
