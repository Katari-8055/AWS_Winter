/**
 * An organisation an admin has checked.
 *
 * Shown beside a name wherever one appears. Absence is not a red flag on its
 * own - a new centre simply has not been reviewed yet - so there is no
 * "unverified" badge shouting at a legitimate org. Icon plus text, never
 * colour alone.
 */

import { useTranslation } from 'react-i18next';
import { BadgeCheck } from 'lucide-react';

export function VerifiedBadge({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-accent-green/10 px-1.5 py-0.5 text-[11px] font-bold text-accent-green ${className}`}
      title={t('common.verifiedTitle')}
    >
      <BadgeCheck className="h-3 w-3" aria-hidden="true" />
      {t('common.verified')}
    </span>
  );
}

/**
 * A name with its badge, for the common case.
 *
 * `verified` is undefined while the org list is still loading; nothing is
 * rendered then, rather than a badge that pops in and out.
 */
export function OrgName({
  name,
  verified,
  className = '',
}: {
  name: string;
  verified?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {name}
      {verified ? <VerifiedBadge /> : null}
    </span>
  );
}
