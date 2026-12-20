/**
 * One request, with everything a shelter can do to it.
 *
 * There is no GET /requests/:id, so the request comes from the shelter's own
 * list and its claims from GET /claims (which a shelter sees scoped to its own
 * requests). Both are already polled, so this page stays current for free.
 *
 * Lowering the need is a reconciliation (AGENTS.md rule 9): the server trims
 * the newest claims and returns the stock. This page therefore reports what the
 * server says it did, rather than guessing at the effect.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CalendarDays,
  Check,
  FileSearch,
  Pencil,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import type { Claim, RequestStatus } from '../api/types.js';
import {
  useAdvanceClaim,
  useCancelRequest,
  useClaims,
  useEditRequest,
  useOrgs,
  useRequests,
} from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { OrgName } from '../components/VerifiedBadge.jsx';
import { indexOrgs, type OrgIndex } from '../lib/orgs.js';
import { CoverageBar } from '../components/CoverageBar.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { ProofPhoto } from '../components/ProofPhoto.jsx';
import { SkeletonCard } from '../components/Skeleton.jsx';
import { StepTracker } from '../components/StepTracker.jsx';
import { UrgencyChip } from '../components/UrgencyChip.jsx';
import { ArtImage } from '../components/ui/Art.jsx';
import { ProgressRing } from '../components/ui/Viz.jsx';
import { Reveal } from '../components/ui/Reveal.jsx';
import { TONES, type Tone } from '../components/ui/tokens.js';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { countOf } from '../lib/text.js';
import { useToast } from '../components/ToastProvider.jsx';

/** Claims that still count against the need (AGENTS.md rule 8). */
const ACTIVE: Claim['status'][] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CONFIRMED'];

/** The derived status, as a tone. Mirrors the list screen. */
const STATUS_TONE: Record<RequestStatus, Tone> = {
  Open: 'blue',
  'Partially covered': 'amber',
  Covered: 'purple',
  Completed: 'green',
  Cancelled: 'navy',
};

function ClaimRow({ claim, orgs }: { claim: Claim; orgs: OrgIndex }) {
  const { t, i18n } = useTranslation();
  const catalog = useCatalogNames();
  const advance = useAdvanceClaim();
  const { push } = useToast();

  const arrived = claim.status === 'DELIVERED' || claim.status === 'CONFIRMED';
  return (
    <article
      className={`overflow-hidden rounded-card border bg-surface shadow-card transition duration-200 ${
        claim.status === 'DELIVERED' ? 'border-amber/60 ring-4 ring-amber/10' : 'border-line'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${
              arrived ? 'bg-pine-soft text-pine' : 'bg-ice text-accent-blue'
            }`}
          >
            <Truck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-1.5 font-bold leading-snug text-ink">
              {t('requests.fromCentre', {
                what: countOf(claim.qty, catalog.lower(claim.itemId), i18n.language),
              })}{' '}
              <OrgName
                name={orgs.nameOf(claim.centreId, claim.centreId)}
                verified={orgs.isVerified(claim.centreId)}
              />
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-ink-faint">
              {t('requests.claimRef', { ref: claim.claimId.slice(0, 8) })}
            </p>
          </div>
        </div>
        <span className="wr-eyebrow rounded-full bg-surface-sunk px-2.5 py-1 text-ink-soft ring-1 ring-inset ring-line">
          {t(`claimStatus.${claim.status}`)}
        </span>
      </div>

      <div className="space-y-4 p-5 pt-4">
        <div className="rounded-control border border-line bg-surface-sunk px-3 py-3.5">
          <StepTracker status={claim.status} />
        </div>

        {arrived ? <ProofPhoto claimId={claim.claimId} /> : null}

        {advance.isError ? <ErrorText error={advance.error} /> : null}

        {claim.status === 'DELIVERED' ? (
          <Button
            size="lg"
            className="w-full"
            busy={advance.isPending}
            busyLabel={t('requests.confirmingReceipt')}
            onClick={() => {
              advance.mutate(
                { claimId: claim.claimId, status: 'CONFIRMED' },
                {
                  onSuccess: () => {
                    push(t('requests.receiptConfirmed'), 'success');
                  },
                },
              );
            }}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {t('requests.confirmReceipt')}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

export default function ShelterRequestDetailPage() {
  const { t, i18n } = useTranslation();
  const catalog = useCatalogNames();
  const { id = '' } = useParams();
  const requests = useRequests();
  const claims = useClaims();
  const orgsQuery = useOrgs();
  const orgs = indexOrgs(orgsQuery.data?.orgs);
  const edit = useEditRequest();
  const cancel = useCancelRequest();
  const { push } = useToast();

  const [editing, setEditing] = useState(false);
  const [newNeed, setNewNeed] = useState('');
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const request = requests.data?.requests.find((r) => r.reqId === id);

  const forThisRequest = useMemo(
    () => (claims.data?.claims ?? []).filter((c) => c.requestId === id),
    [claims.data?.claims, id],
  );
  const active = forThisRequest.filter((c) => ACTIVE.includes(c.status));

  if (requests.isPending) return <SkeletonCard />;
  if (requests.isError) {
    return <ErrorText error={requests.error} onRetry={() => void requests.refetch()} />;
  }
  if (!request) {
    return (
      <EmptyState
        icon={FileSearch}
        title={t('requests.notFoundTitle')}
        action={
          <Link to="/shelter">
            <Button variant="secondary">{t('requests.backToRequests')}</Button>
          </Link>
        }
      >
        {t('requests.notFoundBody')}
      </EmptyState>
    );
  }

  const cancelled = Boolean(request.cancelledAt);

  const submitEdit = () => {
    const qty = Number.parseInt(newNeed, 10);
    if (Number.isNaN(qty) || qty < 1) return;

    edit.mutate(
      { reqId: request.reqId, qtyNeeded: qty },
      {
        onSuccess: (result) => {
          setEditing(false);
          const returned = result.trims.reduce((sum, t) => sum + t.returnedToAvailable, 0);
          if (returned > 0) {
            push(
              `${countOf(returned, catalog.lower(request.itemId))} returned to stock.`,
              'warning',
            );
          } else {
            push('Request updated.', 'success');
          }
        },
      },
    );
  };

  const received = Math.min(request.confirmedQty, request.qtyNeeded);
  const waiting = active.filter((c) => c.status === 'DELIVERED').length;

  return (
    <div className="space-y-6">
      <Link
        to="/shelter"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control text-sm font-bold text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t('requests.back')}
      </Link>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ---------------------------------------------- the request sheet */}
        <header className="overflow-hidden rounded-card border border-line bg-surface shadow-card lg:sticky lg:top-24">
          <div className="relative isolate overflow-hidden bg-navy px-5 pb-5 pt-6 text-white">
            <ArtImage
              name="sidebar"
              className="absolute inset-0 -z-10 opacity-35"
              objectPosition="50% 80%"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-gradient-to-b from-navy/60 via-navy/80 to-navy"
            />
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <span className="inline-flex rounded-full bg-surface">
                  <span
                    className={`wr-eyebrow inline-flex rounded-full px-2.5 py-1 ${TONES[STATUS_TONE[request.status]].soft}`}
                  >
                    {t(`status.${request.status}`)}
                  </span>
                </span>
                <h1 className="wr-display mt-3 text-3xl leading-tight">
                  {request.qtyNeeded} × {catalog.name(request.itemId)}
                </h1>
              </div>
              <ProgressRing
                value={received}
                max={request.qtyNeeded}
                size={92}
                stroke={8}
                tone="amber"
                onDark
                label={t('requests.receivedAria', { received, needed: request.qtyNeeded })}
              >
                <span className="wr-figure text-2xl leading-none">{received}</span>
                <span className="text-[10px] font-semibold text-white/60">
                  / {request.qtyNeeded}
                </span>
              </ProgressRing>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded-full bg-surface">
                <UrgencyChip urgency={request.urgency} className="shrink-0" />
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ring-white/15">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {t('requests.forPeopleShort', { count: request.peopleCount })}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ring-white/15">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                {t('requests.raised', {
                  when: new Date(request.createdAt).toLocaleDateString(i18n.language, {
                    day: 'numeric',
                    month: 'short',
                  }),
                })}
              </span>
            </div>
          </div>

          <div className="space-y-5 p-5">
            {request.note ? (
              <blockquote className="border-l-2 border-amber pl-3.5 text-sm italic leading-relaxed text-ink-soft">
                {request.note}
              </blockquote>
            ) : null}

            <CoverageBar request={request} />

            {cancelled ? (
              <p
                className="rounded-control bg-surface-sunk px-3.5 py-3 text-sm font-semibold text-ink-soft ring-1 ring-inset ring-line"
                role="status"
              >
                {t('requests.cancelledNote')}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setNewNeed(String(request.qtyNeeded));
                    setEditing((v) => !v);
                  }}
                  aria-expanded={editing}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  {t('requests.editNeed')}
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    setConfirmingCancel(true);
                  }}
                >
                  <Ban className="h-4 w-4" aria-hidden="true" />
                  {t('requests.cancelRequestShort')}
                </Button>
              </div>
            )}

            {editing && !cancelled ? (
              <div className="wr-expand rounded-control border border-line bg-frost p-4">
                <Field
                  label={t('requests.howManyNow')}
                  hint={
                    request.confirmedQty > 0
                      ? t('requests.atLeastHint', { count: request.confirmedQty })
                      : t('requests.loweringHint')
                  }
                >
                  {({ id: inputId }) => (
                    <input
                      id={inputId}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={newNeed}
                      onChange={(e) => {
                        setNewNeed(e.target.value);
                      }}
                      className={inputClass}
                    />
                  )}
                </Field>

                {edit.isError ? <ErrorText className="mt-3" error={edit.error} /> : null}

                <div className="mt-4 flex flex-wrap gap-3">
                  <Button
                    onClick={submitEdit}
                    busy={edit.isPending}
                    busyLabel={t('requests.saving')}
                  >
                    {t('requests.saveNewNeed')}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(false);
                      edit.reset();
                    }}
                  >
                    {t('requests.neverMind')}
                  </Button>
                </div>
              </div>
            ) : null}

            {cancel.isError ? <ErrorText error={cancel.error} /> : null}
          </div>
        </header>

        {/* ------------------------------------------- deliveries for it */}
        <section aria-labelledby="req-deliveries" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2
              id="req-deliveries"
              className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-ink"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ice text-accent-blue">
                <Warehouse className="h-4 w-4" aria-hidden="true" />
              </span>
              {t('requests.deliveriesTitle')}
              <span className="rounded-full bg-surface-sunk px-2 py-0.5 text-xs font-bold tabular-nums text-ink-soft ring-1 ring-inset ring-line">
                {active.length}
              </span>
            </h2>
            {waiting > 0 ? (
              <p className="rounded-full bg-amber-soft px-3 py-1 text-xs font-bold text-amber-deep">
                {t('requests.waitingConfirm', { count: waiting })}
              </p>
            ) : null}
          </div>
          {claims.isPending ? (
            <SkeletonCard />
          ) : active.length === 0 ? (
            <EmptyState
              art="sled"
              icon={FileSearch}
              title={cancelled ? t('requests.emptyClosed') : t('requests.emptyOpen')}
            >
              {cancelled ? t('requests.emptyClosedBody') : t('requests.emptyOpenBody')}
            </EmptyState>
          ) : (
            <ul className="space-y-4">
              {active.map((claim, index) => (
                <Reveal as="li" key={claim.claimId} index={index} className="min-w-0">
                  <ClaimRow claim={claim} orgs={orgs} />
                </Reveal>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmingCancel}
        title={t('requests.cancelDialogTitle')}
        confirmLabel={t('requests.cancelDialogConfirm')}
        busy={cancel.isPending}
        onCancel={() => {
          setConfirmingCancel(false);
        }}
        onConfirm={() => {
          cancel.mutate(request.reqId, {
            onSuccess: (result) => {
              setConfirmingCancel(false);
              const returned = result.trims.reduce((sum, t) => sum + t.returnedToAvailable, 0);
              push(
                returned > 0
                  ? t('requests.cancelledWithReturn', {
                      what: countOf(returned, catalog.lower(request.itemId), i18n.language),
                    })
                  : t('requests.cancelledToast'),
                'warning',
              );
            },
          });
        }}
      >
        {active.length > 0
          ? t('requests.cancelDialogWithClaims', { count: active.length })
          : t('requests.cancelDialogEmpty')}
      </ConfirmDialog>
    </div>
  );
}
