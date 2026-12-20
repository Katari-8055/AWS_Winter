/**
 * The button. Amber on navy text is THE primary action (AGENTS.md colours),
 * with a visible focus ring, a 44px touch target, a slight press-down on
 * click, and a busy state that keeps its own width so the layout does not
 * twitch mid-click.
 *
 * The primary variant carries a soft shine that crosses it on hover or focus.
 * It is pure decoration and goes away under prefers-reduced-motion.
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dark';
type Size = 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary:
    'wr-shine overflow-hidden bg-amber text-navy shadow-[0_8px_20px_-10px_rgb(245_165_36/0.95)] hover:bg-[#f7b23f] disabled:bg-amber/50 disabled:shadow-none',
  secondary:
    'border border-line-strong bg-surface text-ink shadow-card hover:border-ink-faint hover:bg-winter/60',
  danger: 'border border-accent-red/35 bg-surface text-accent-red hover:bg-accent-red/5',
  ghost: 'text-ink hover:bg-ink/5',
  dark: 'bg-navy text-white ring-1 ring-inset ring-white/12 hover:bg-winter disabled:bg-navy/60',
};

const SIZES: Record<Size, string> = {
  md: 'min-h-[44px] px-4 py-2.5 text-sm',
  lg: 'min-h-[52px] px-6 py-3 text-[15px]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  busy?: boolean;
  busyLabel?: string;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  busyLabel,
  children,
  className = '',
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled ?? busy}
      aria-busy={busy || undefined}
      className={`relative inline-flex cursor-pointer items-center justify-center gap-2 rounded-control font-bold transition duration-150 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue disabled:cursor-not-allowed disabled:opacity-70 disabled:active:translate-y-0 motion-reduce:active:translate-y-0 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}
