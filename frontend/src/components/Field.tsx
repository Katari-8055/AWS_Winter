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
      <label htmlFor={id} className="block text-sm font-semibold text-ink">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="mt-0.5 text-xs leading-relaxed text-ink-soft">
          {hint}
        </p>
      ) : null}
      <div className="mt-1.5">{children({ id, describedBy })}</div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-sm font-semibold text-accent-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** 44px minimum, so a thumb can hit it (AGENTS.md UX rules). */
export const inputClass =
  'min-h-[44px] w-full rounded-control border border-line bg-surface px-3 py-2.5 text-ink shadow-sm transition focus:border-accent-blue/50 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue';
