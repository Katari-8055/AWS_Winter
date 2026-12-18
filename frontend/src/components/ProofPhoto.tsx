/**
 * Shows a delivery's proof photo behind a short-lived signed link.
 *
 * The link is fetched on demand and never cached, because it expires; a stale
 * one would show a broken image to the shelter that needs to see the handover.
 *
 * The onError branch is not decoration. Storage accepts a file on its magic
 * bytes, so something that starts like a JPEG but is not a decodable image
 * will download with a 200 and then render as nothing at all. Saying so beats
 * a blank rectangle that a shelter cannot tell from a slow network.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageOff } from 'lucide-react';
import { useProofUrl } from '../hooks/useApi.js';
import { Skeleton } from './Skeleton.jsx';

function ProofProblem({ children }: { children: string }) {
  return (
    <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-control border border-line bg-surface-sunk px-4 text-center text-sm text-ink-soft">
      <ImageOff className="h-6 w-6" aria-hidden="true" />
      {children}
    </div>
  );
}

export function ProofPhoto({ claimId }: { claimId: string }) {
  const { t } = useTranslation();
  const { data, isPending, isError } = useProofUrl(claimId, true);
  const [broken, setBroken] = useState(false);

  // A new link for a new photo deserves a fresh attempt.
  useEffect(() => {
    setBroken(false);
  }, [data?.url]);

  if (isPending) return <Skeleton className="h-44 w-full" />;
  if (isError || !data) {
    return <ProofProblem>{t('proof.missing')}</ProofProblem>;
  }
  if (broken) {
    return <ProofProblem>{t('proof.broken')}</ProofProblem>;
  }

  return (
    <figure>
      <img
        src={data.url}
        alt={`Proof of delivery for claim ${claimId}`}
        loading="lazy"
        decoding="async"
        onError={() => {
          setBroken(true);
        }}
        className="h-44 w-full rounded-control border border-line bg-surface-sunk object-cover"
      />
      <figcaption className="mt-1 text-[11px] text-ink-soft">
        Uploaded by the volunteer at handover.
      </figcaption>
    </figure>
  );
}
