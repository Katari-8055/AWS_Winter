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
      <label htmlFor={id} className="block text-sm font-medium text-navy">
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="mt-0.5 text-xs text-navy/60">
          {hint}
        </p>
      ) : null}
      <div className="mt-1.5">{children({ id, describedBy })}</div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-sm font-medium text-urgency-critical">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  'w-full rounded-lg border border-navy/20 bg-white px-3 py-2.5 text-navy shadow-sm transition focus:border-amber focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber';
