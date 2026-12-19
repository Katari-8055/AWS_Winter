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
import { Card } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { MetaChip } from '../components/ui/MetaChip.jsx';
import { useToast } from '../components/ToastProvider.jsx';

const ROLE_ICON: Record<RegistrationRole, LucideIcon> = {
  volunteer: Truck,
  shelter: HeartHandshake,
  centre: Building2,
};

const TABS: RegistrationStatus[] = ['PENDING', 'APPROVED', 'REJECTED'];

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
    <Card as="li" className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <MetaChip icon={Icon}>{t(`signup.roles.${reg.role}.label`)}</MetaChip>
          <h2 className="mt-2 text-lg font-bold text-ink">{reg.orgName ?? reg.name}</h2>
          {reg.orgName ? <p className="text-sm text-ink-soft">{reg.name}</p> : null}
        </div>
        <p className="text-xs text-ink-soft">{t('registrations.submitted', { when: when(reg.createdAt) })}</p>
      </div>

      <ul className="mt-3 grid gap-1.5 text-sm text-ink sm:grid-cols-2">
        <li className="inline-flex min-w-0 items-center gap-2">
          <Mail className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
          <span className="truncate">{reg.email}</span>
        </li>
        <li className="inline-flex items-center gap-2">
          <Phone className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
          <a href={`tel:${reg.phone.replace(/\s/g, '')}`} className="hover:underline">
            {reg.phone}
          </a>
        </li>
        <li className="inline-flex min-w-0 items-start gap-2 sm:col-span-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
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
        </li>
      </ul>

      {reg.status === 'REJECTED' && reg.rejectReason ? (
        <p className="mt-3 rounded-control bg-accent-red/5 px-3 py-2 text-sm">
          <span className="font-semibold">{t('pending.rejected.reason')}</span> {reg.rejectReason}
        </p>
      ) : null}
      {reg.decidedAt && reg.status !== 'PENDING' ? (
        <p className="mt-3 text-xs text-ink-soft">
          {t(reg.status === 'APPROVED' ? 'registrations.approvedAt' : 'registrations.rejectedAt', {
            when: when(reg.decidedAt),
          })}
        </p>
      ) : null}

      {approve.error ? <ErrorText className="mt-3" error={approve.error} /> : null}

      {reg.status === 'PENDING' ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            busy={approve.isPending}
            busyLabel={t('registrations.approving')}
            onClick={() =>
              approve.mutate(reg.userId, {
                onSuccess: () => push(t('registrations.approvedToast', { name: reg.orgName ?? reg.name }), 'success'),
              })
            }
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {t('registrations.approve')}
          </Button>
          <Button variant="danger" disabled={approve.isPending} onClick={() => onReject(reg)}>
            <X className="h-4 w-4" aria-hidden="true" />
            {t('registrations.reject')}
          </Button>
        </div>
      ) : null}
    </Card>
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
      <PageHeader title={t('registrations.title')} lead={t('registrations.lead')} />

      <div role="tablist" aria-label={t('registrations.title')} className="flex flex-wrap gap-2">
        {TABS.map((s) => (
          <button
            key={s}
            role="tab"
            type="button"
            aria-selected={tab === s}
            onClick={() => setTab(s)}
            className={`min-h-[44px] rounded-full px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue ${
              tab === s ? 'bg-navy text-white' : 'border border-line bg-surface text-ink hover:bg-app-to'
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
          <EmptyState icon={UserPlus} title={t(`registrations.empty.${tab}`)}>
            {tab === 'PENDING' ? t('registrations.emptyPendingBody') : null}
          </EmptyState>
        }
      >
        <ul className="grid max-w-4xl gap-4">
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
        title={t('registrations.rejectTitle', { name: rejecting?.orgName ?? rejecting?.name ?? '' })}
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
