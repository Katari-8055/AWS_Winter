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
import { ArrowLeft, Ban, Check, FileSearch, Pencil } from 'lucide-react';
import type { Claim } from '../api/types.js';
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
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { countOf } from '../lib/text.js';
import { useToast } from '../components/ToastProvider.jsx';

/** Claims that still count against the need (AGENTS.md rule 8). */
const ACTIVE: Claim['status'][] = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CONFIRMED'];

function ClaimRow({ claim, orgs }: { claim: Claim; orgs: OrgIndex }) {
  const { t, i18n } = useTranslation();
  const catalog = useCatalogNames();
  const advance = useAdvanceClaim();
  const { push } = useToast();

  return (
    <li className="rounded-lg border border-navy/10 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-1.5 font-medium text-navy">
            {t('requests.fromCentre', {
              what: countOf(claim.qty, catalog.lower(claim.itemId), i18n.language),
            })}{' '}
            <OrgName
              name={orgs.nameOf(claim.centreId, claim.centreId)}
              verified={orgs.isVerified(claim.centreId)}
            />
          </p>
          <p className="text-xs text-navy/50">
            {t('requests.claimRef', { ref: claim.claimId.slice(0, 8) })}
          </p>
        </div>
      </div>

      <div className="mt-3">
        <StepTracker status={claim.status} />
      </div>

      {claim.status === 'DELIVERED' || claim.status === 'CONFIRMED' ? (
        <div className="mt-3">
          <ProofPhoto claimId={claim.claimId} />
        </div>
      ) : null}

      {advance.isError ? <ErrorText className="mt-3" error={advance.error} /> : null}

      {claim.status === 'DELIVERED' ? (
        <Button
          className="mt-3 w-full"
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
    </li>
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

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link
        to="/shelter"
        className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-navy/70 transition hover:text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t('requests.back')}
      </Link>

      <header className="rounded-xl border border-navy/10 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-navy">
              {request.qtyNeeded} × {catalog.name(request.itemId)}
            </h1>
            <p className="text-sm text-navy/60">
              {t('requests.forPeopleShort', { count: request.peopleCount })}
            </p>
          </div>
          <UrgencyChip urgency={request.urgency} />
        </div>

        {request.note ? (
          <p className="mt-3 rounded-lg bg-ice px-3 py-2 text-sm text-navy/70">{request.note}</p>
        ) : null}

        <div className="mt-4">
          <CoverageBar request={request} />
        </div>

        {cancelled ? (
          <p className="mt-4 rounded-lg bg-navy/5 px-3 py-2 text-sm text-navy/70" role="status">
            {t('requests.cancelledNote')}
          </p>
        ) : (
          <div className="mt-5 flex flex-wrap gap-3">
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
          <div className="mt-4 rounded-lg border border-navy/10 bg-ice/40 p-4">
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

            <div className="mt-4 flex gap-3">
              <Button onClick={submitEdit} busy={edit.isPending} busyLabel={t('requests.saving')}>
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

        {cancel.isError ? <ErrorText className="mt-4" error={cancel.error} /> : null}
      </header>

      <section>
        <h2 className="text-base font-semibold text-navy">{t('requests.deliveriesTitle')}</h2>
        {claims.isPending ? (
          <div className="mt-3">
            <SkeletonCard />
          </div>
        ) : active.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={FileSearch}
              title={cancelled ? t('requests.emptyClosed') : t('requests.emptyOpen')}
            >
              {cancelled ? t('requests.emptyClosedBody') : t('requests.emptyOpenBody')}
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {active.map((claim) => (
              <ClaimRow key={claim.claimId} claim={claim} orgs={orgs} />
            ))}
          </ul>
        )}
      </section>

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
