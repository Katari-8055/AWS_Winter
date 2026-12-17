/**
 * The primary action button. Amber on navy text (AGENTS.md colours), a visible
 * focus ring, a 44px touch target, and a busy state that keeps its own width so
 * the layout does not twitch mid-click.
 *
 * The primary variant carries a soft shine that crosses it on hover or focus.
 * It is pure decoration and goes away under prefers-reduced-motion.
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const VARIANTS: Record<Variant, string> = {
  primary:
    'wr-shine overflow-hidden bg-amber text-navy shadow-[0_6px_16px_-8px_rgb(245_165_36/0.9)] hover:brightness-[0.97] disabled:bg-amber/50',
  secondary: 'border border-line bg-surface text-ink hover:border-accent-blue/40 hover:bg-app-to',
  danger: 'border border-accent-red/35 bg-surface text-accent-red hover:bg-accent-red/5',
  ghost: 'text-ink hover:bg-ink/5',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  busy?: boolean;
  busyLabel?: string;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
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
      className={`relative inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control px-4 py-2.5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue disabled:cursor-not-allowed disabled:opacity-70 ${VARIANTS[variant]} ${className}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}
