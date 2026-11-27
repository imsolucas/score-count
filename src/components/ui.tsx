"use client";

import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "pressed" | "sky";
type Size = "sm" | "md" | "lg" | "icon";

/** The comic button: ink outline, solid offset shadow, and a press that collapses the shadow. */
const POP =
  "border-[3px] border-ink shadow-pop-sm active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:border-dashed disabled:bg-cloud disabled:text-muted disabled:shadow-none";
const VARIANT: Record<Variant, string> = {
  primary: `${POP} bg-accent text-accent-ink hover:bg-sun-300`,
  secondary: `${POP} bg-panel text-text hover:bg-panel-2`,
  ghost: "border-[3px] border-transparent text-text hover:bg-panel-2 disabled:text-muted disabled:opacity-50",
  /** A toggle that is on: ink fill, so it reads as held down beside the white buttons. */
  pressed: `${POP} bg-ink text-paper hover:bg-ink-soft`,
  /** The one primary action on a yellow bar, where the yellow primary would disappear. */
  sky: `${POP} bg-sky-500 text-ink hover:bg-sky-300`,
  danger: `${POP} bg-hero-red text-paper hover:brightness-110`,
};
const SIZE: Record<Size, string> = {
  sm: "h-9 px-3 text-sm gap-1.5",
  md: "h-11 px-4 text-sm gap-2",
  lg: "h-13 px-6 text-base gap-2",
  /** Square, icon only: give it an aria-label. */
  icon: "h-11 w-11 p-0",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-xl font-extrabold transition-[transform,box-shadow,background-color] duration-75 disabled:pointer-events-none ${VARIANT[variant]} ${SIZE[size]} ${className}`}
    />
  );
}

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`h-11 w-full min-w-0 rounded-lg border-2 border-ink bg-panel px-3 text-sm font-bold text-text placeholder:font-semibold placeholder:text-muted ${className}`}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-extrabold text-text">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span className="flex flex-col">
        <span className="text-sm font-extrabold">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="h-7 w-12 rounded-full border-[3px] border-ink bg-cloud transition peer-checked:bg-add peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-sky-700" />
        <span className="absolute left-[5px] top-[5px] h-[18px] w-[18px] rounded-full border-2 border-ink bg-paper transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

export function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-2xl border-[3px] border-ink bg-panel p-5 shadow-[4px_4px_0_var(--color-ink)] ${className}`}>{children}</section>;
}

/** Modal built on the native dialog element (focus trap and Escape come for free). */
export function Dialog({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={`m-auto w-[calc(100vw-2rem)] overflow-visible rounded-2xl border-[3px] border-ink bg-panel p-0 text-text shadow-pop-lg ${wide ? "max-w-3xl" : "max-w-md"}`}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <h2 className="rounded-t-[13px] border-b-[3px] border-ink bg-accent px-6 pb-2.5 pt-3.5 font-display text-2xl uppercase leading-none">{title}</h2>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="text-sm leading-relaxed text-muted">{message}</div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

export function TeamDot({ color, className = "" }: { color: string; className?: string }) {
  return <span className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink ${className}`} style={{ background: color }} />;
}
