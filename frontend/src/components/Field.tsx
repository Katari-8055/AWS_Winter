/**
 * A labelled form field. The label is always a real <label>, and an error is
 * tied to the input with aria-describedby so it is announced, not just shown.
 */

import { useId, type ReactNode } from 'react';

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; describedBy: string | undefined }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div>
      <label htmlFor={id} className="block text-[13px] font-semibold text-ink">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="mt-0.5 text-xs leading-relaxed text-ink-soft">
          {hint}
        </p>
      ) : null}
      <div className="mt-1.5">{children({ id, describedBy })}</div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1.5 text-sm font-semibold text-accent-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** 44px minimum, so a thumb can hit it (AGENTS.md UX rules). */
export const inputClass =
  'min-h-[48px] w-full rounded-control border border-line-strong bg-surface-sunk px-3.5 py-2.5 text-[15px] text-ink shadow-[inset_0_1px_2px_rgb(11_31_51/0.04)] transition placeholder:text-ink-faint hover:border-line-strong focus:border-accent-blue focus:outline-none focus:ring-4 focus:ring-accent-blue/25 aria-[invalid=true]:border-accent-red aria-[invalid=true]:ring-accent-red/10';
