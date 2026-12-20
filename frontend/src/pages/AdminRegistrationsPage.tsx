/**
 * Admin: who signed up, and the decision. Pending first; approved and rejected
 * are kept for the record.
 *
 * Approving grants the role and, for a centre or shelter, creates the verified
 * organisation; the person's next sign-in (or their waiting screen) picks it
 * up. Rejecting can say why, and the person may correct and apply again.
 * If another admin decided first, the server's 409 is shown as it is.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Building2,
  Check,
  HeartHandshake,
  Mail,
  MapPin,
  Phone,
  Truck,
  UserPlus,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Registration, RegistrationRole, RegistrationStatus } from '../api/types.js';
import {
  useApproveRegistration,
  useRegistrations,
  useRejectRegistration,
} from '../hooks/useApi.js';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Button } from '../components/Button.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { initialsOf } from '../components/TopBar.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { useToast } from '../components/ToastProvider.jsx';

const ROLE_ICON: Record<RegistrationRole, LucideIcon> = {
  volunteer: Truck,
  shelter: HeartHandshake,
  centre: Building2,
};

const TABS: RegistrationStatus[] = ['PENDING', 'APPROVED', 'REJECTED'];

/** Each role's colour pair: the avatar and the role label share it. */
const ROLE_TONE: Record<RegistrationRole, string> = {
  volunteer: 'bg-amber-soft text-amber-deep',
  shelter: 'bg-pine-soft text-pine',
  centre: 'bg-ice text-accent-blue',
};

/** The decision band along the card's top edge. */
const STATUS_BAND: Record<RegistrationStatus, string> = {
  PENDING: 'bg-amber',
  APPROVED: 'bg-pine',
  REJECTED: 'bg-accent-red',
};

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function RegistrationCard({
  reg,
  onReject,
}: {
  reg: Registration;
  onReject: (reg: Registration) => void;
}) {
  const { t } = useTranslation();
  const approve = useApproveRegistration();
  const { push } = useToast();
  const Icon = ROLE_ICON[reg.role];
  const mapUrl = `https://www.openstreetmap.org/?mlat=${reg.lat}&mlon=${reg.lng}#map=16/${reg.lat}/${reg.lng}`;

  return (
    <li className="relative overflow-hidden rounded-card border border-line bg-surface shadow-card transition duration-200 hover:shadow-lift">
      <span
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 h-1 ${STATUS_BAND[reg.status]}`}
      />
      <div className="grid gap-5 p-5 pt-6 md:grid-cols-[220px_minmax(0,1fr)]">
        {/* Who */}
        <div className="flex items-start gap-3 md:flex-col md:border-r md:border-line md:pr-5">
          <span
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-bold ${ROLE_TONE[reg.role]}`}
            aria-hidden="true"
          >
            {initialsOf(reg.orgName ?? reg.name)}
          </span>
          <div className="min-w-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${ROLE_TONE[reg.role]}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {t(`signup.roles.${reg.role}.label`)}
            </span>
            <h2 className="wr-display mt-1.5 text-xl leading-snug text-ink">
              {reg.orgName ?? reg.name}
            </h2>
            {reg.orgName ? <p className="text-sm text-ink-soft">{reg.name}</p> : null}
            <p className="mt-1.5 text-xs text-ink-faint">
              {t('registrations.submitted', { when: when(reg.createdAt) })}
            </p>
          </div>
        </div>

        {/* Details and the decision */}
        <div className="flex min-w-0 flex-col">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="min-w-0 rounded-control bg-frost px-3 py-2.5 ring-1 ring-inset ring-line">
              <dt className="sr-only">Email</dt>
              <dd className="flex min-w-0 items-center gap-2 text-ink">
                <Mail className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
                <span className="truncate">{reg.email}</span>
              </dd>
            </div>
            <div className="rounded-control bg-frost px-3 py-2.5 ring-1 ring-inset ring-line">
              <dt className="sr-only">Phone</dt>
              <dd className="flex items-center gap-2 text-ink">
                <Phone className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
                <a href={`tel:${reg.phone.replace(/\s/g, '')}`} className="hover:underline">
                  {reg.phone}
                </a>
              </dd>
            </div>
            <div className="rounded-control bg-frost px-3 py-2.5 ring-1 ring-inset ring-line sm:col-span-2">
              <dt className="sr-only">Address</dt>
              <dd className="flex items-start gap-2 text-ink">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
                <span>
                  {[reg.address, reg.area].filter(Boolean).join(', ')}{' '}
                  <a
                    href={mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-accent-blue hover:underline"
                  >
                    {t('registrations.openMap')}
                  </a>
                </span>
              </dd>
            </div>
          </dl>

          {reg.status === 'REJECTED' && reg.rejectReason ? (
            <p className="mt-3 rounded-control border-l-2 border-accent-red bg-accent-red/5 px-3 py-2 text-sm">
              <span className="font-semibold">{t('pending.rejected.reason')}</span>{' '}
              {reg.rejectReason}
            </p>
          ) : null}
          {reg.decidedAt && reg.status !== 'PENDING' ? (
            <p className="mt-3 text-xs text-ink-soft">
              {t(
                reg.status === 'APPROVED' ? 'registrations.approvedAt' : 'registrations.rejectedAt',
                {
                  when: when(reg.decidedAt),
                },
              )}
            </p>
          ) : null}

          {approve.error ? <ErrorText className="mt-3" error={approve.error} /> : null}

          {reg.status === 'PENDING' ? (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4 sm:justify-end">
              <Button variant="danger" disabled={approve.isPending} onClick={() => onReject(reg)}>
                <X className="h-4 w-4" aria-hidden="true" />
                {t('registrations.reject')}
              </Button>
              <Button
                busy={approve.isPending}
                busyLabel={t('registrations.approving')}
                onClick={() =>
                  approve.mutate(reg.userId, {
                    onSuccess: () =>
                      push(
                        t('registrations.approvedToast', { name: reg.orgName ?? reg.name }),
                        'success',
                      ),
                  })
                }
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {t('registrations.approve')}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export default function AdminRegistrationsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<RegistrationStatus>('PENDING');
  const query = useRegistrations(tab);
  const reject = useRejectRegistration();
  const { push } = useToast();
  const [rejecting, setRejecting] = useState<Registration | null>(null);
  const [reason, setReason] = useState('');

  const list = query.data?.registrations ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('registrations.eyebrow')}
        title={t('registrations.title')}
        lead={t('registrations.lead')}
      />

      <div
        role="tablist"
        aria-label={t('registrations.title')}
        className="flex w-full gap-1 rounded-control bg-navy p-1 sm:w-auto sm:self-start sm:inline-flex"
      >
        {TABS.map((s) => (
          <button
            key={s}
            role="tab"
            type="button"
            aria-selected={tab === s}
            onClick={() => setTab(s)}
            className={`min-h-[44px] flex-1 cursor-pointer rounded-[8px] px-4 text-sm font-bold transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber sm:flex-none ${
              tab === s
                ? 'bg-amber text-navy shadow-card'
                : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`}
          >
            {t(`registrations.tabs.${s}`)}
          </button>
        ))}
      </div>

      <DataBlock
        state={query}
        skeleton={<SkeletonRows rows={4} label={t('registrations.loading')} />}
        isEmpty={list.length === 0}
        empty={
          <EmptyState art="cabin" icon={UserPlus} title={t(`registrations.empty.${tab}`)}>
            {tab === 'PENDING' ? t('registrations.emptyPendingBody') : null}
          </EmptyState>
        }
      >
        <ul className="grid max-w-5xl gap-4">
          {list.map((reg) => (
            <RegistrationCard
              key={reg.userId}
              reg={reg}
              onReject={(r) => {
                reject.reset();
                setReason('');
                setRejecting(r);
              }}
            />
          ))}
        </ul>
      </DataBlock>

      <ConfirmDialog
        open={rejecting !== null}
        title={t('registrations.rejectTitle', {
          name: rejecting?.orgName ?? rejecting?.name ?? '',
        })}
        confirmLabel={t('registrations.reject')}
        busy={reject.isPending}
        onCancel={() => setRejecting(null)}
        onConfirm={() => {
          if (!rejecting) return;
          const name = rejecting.orgName ?? rejecting.name;
          reject.mutate(
            { userId: rejecting.userId, ...(reason.trim() ? { reason: reason.trim() } : {}) },
            {
              onSuccess: () => {
                setRejecting(null);
                push(t('registrations.rejectedToast', { name }), 'info');
              },
            },
          );
        }}
      >
        <p>{t('registrations.rejectBody')}</p>
        <div className="mt-3">
          <Field label={t('registrations.reasonLabel')} hint={t('registrations.reasonHint')}>
            {({ id, describedBy }) => (
              <textarea
                id={id}
                aria-describedby={describedBy}
                className={`${inputClass} min-h-[88px]`}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
        {reject.error ? <ErrorText className="mt-3" error={reject.error} /> : null}
      </ConfirmDialog>
    </div>
  );
}
