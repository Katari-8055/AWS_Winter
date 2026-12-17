import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Friendly empty states (AGENTS.md UX rules). An empty board is good news in
 * this app - everybody is covered - so it should not read like a failure.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-navy/20 bg-white/60 px-6 py-12 text-center">
      <Icon className="mx-auto h-10 w-10 text-navy/30" aria-hidden="true" />
      <h3 className="mt-4 text-base font-semibold text-navy">{title}</h3>
      {children ? <div className="mt-2 text-sm text-navy/70">{children}</div> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
