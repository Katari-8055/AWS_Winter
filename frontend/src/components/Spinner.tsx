import { Loader2 } from 'lucide-react';

/**
 * A spinner always carries a label for a screen reader, even when the label is
 * visually hidden: "something is happening" is useless if you cannot see it.
 */
export function Spinner({ label, className = '' }: { label: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function FullPageSpinner({ label }: { label: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-ink-soft">
      <Loader2 className="h-8 w-8 animate-spin text-amber" aria-hidden="true" />
      <p className="text-sm" role="status">
        {label}…
      </p>
    </div>
  );
}
