/**
 * A shelter asks for what it needs. One main action, desktop-first.
 *
 * The shelterId is never sent: the server takes it from the verified token
 * (AGENTS.md rule 11), so this form cannot raise a request on behalf of another
 * shelter even if someone edits the payload.
 */

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Eye, Send, Users } from 'lucide-react';
import type { Urgency } from '../api/types.js';
import { useCreateRequest } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { URGENCY_STYLE, UrgencyChip, useUrgencyLabel } from '../components/UrgencyChip.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { useToast } from '../components/ToastProvider.jsx';

const URGENCIES: Urgency[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];

/** The selected tile takes its urgency's own colour; the icon and label carry it too. */
const TILE_ON: Record<Urgency, string> = {
  CRITICAL:
    'border-urgency-critical bg-urgency-critical/[0.07] text-urgency-critical ring-4 ring-urgency-critical/10',
  HIGH: 'border-urgency-high bg-urgency-high/[0.07] text-urgency-high ring-4 ring-urgency-high/10',
  NORMAL:
    'border-urgency-normal bg-urgency-normal/[0.07] text-urgency-normal ring-4 ring-urgency-normal/10',
  LOW: 'border-urgency-low bg-urgency-low/[0.07] text-urgency-low ring-4 ring-urgency-low/10',
};

/** The preview card's left rail, as on the volunteer's board. */
const RAIL: Record<Urgency, string> = {
  CRITICAL: 'bg-urgency-critical',
  HIGH: 'bg-urgency-high',
  NORMAL: 'bg-urgency-normal',
  LOW: 'bg-urgency-low',
};

export default function NewRequestPage() {
  const { t, i18n } = useTranslation();
  const catalog = useCatalogNames();
  const urgencyLabel = useUrgencyLabel();
  const create = useCreateRequest();
  const navigate = useNavigate();
  const { push } = useToast();

  const [itemId, setItemId] = useState('BLANKET');
  const [qtyNeeded, setQtyNeeded] = useState('20');
  const [peopleCount, setPeopleCount] = useState('20');
  const [urgency, setUrgency] = useState<Urgency>('HIGH');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  const qty = Number.parseInt(qtyNeeded, 10);
  const people = Number.parseInt(peopleCount, 10);
  const qtyError = touched && (Number.isNaN(qty) || qty < 1) ? t('newRequest.errorQty') : undefined;
  const peopleError =
    touched && (Number.isNaN(people) || people < 0) ? t('newRequest.errorPeople') : undefined;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (Number.isNaN(qty) || qty < 1 || Number.isNaN(people) || people < 0) return;

    create.mutate(
      {
        itemId,
        qtyNeeded: qty,
        peopleCount: people,
        urgency,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: (result) => {
          push(t('newRequest.raisedToast'), 'success');
          navigate(`/shelter/requests/${encodeURIComponent(result.request.reqId)}`);
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('requests.eyebrow')}
        title={t('newRequest.title')}
        lead={t('newRequest.lead')}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <form
          onSubmit={onSubmit}
          className="space-y-6 rounded-card border border-line bg-surface p-5 shadow-card sm:p-7"
        >
          <Field label={t('newRequest.whatDoYouNeed')} hint={t('newRequest.sizeHint')}>
            {({ id }) => (
              <select
                id={id}
                value={itemId}
                onChange={(e) => {
                  setItemId(e.target.value);
                }}
                className={inputClass}
              >
                {/*
                English plus the language on screen, so the list helps either
                reader. On an English screen the second name is Hindi, as
                before. A language with no catalogue name shows English only,
                never another language's name.
              */}
                {catalog.items.map((item) => {
                  const local = catalog.name(item.itemId);
                  const second = i18n.language.startsWith('en')
                    ? item.nameHi
                    : local !== item.nameEn
                      ? local
                      : null;
                  return (
                    <option key={item.itemId} value={item.itemId}>
                      {second ? `${item.nameEn} · ${second}` : item.nameEn}
                    </option>
                  );
                })}
              </select>
            )}
          </Field>

          <div className="grid gap-5 sm:grid-cols-2 sm:items-end">
            <Field label={t('newRequest.howMany')} error={qtyError}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={qtyNeeded}
                  onChange={(e) => {
                    setQtyNeeded(e.target.value);
                  }}
                  className={inputClass}
                />
              )}
            </Field>

            <Field
              label={t('newRequest.peopleCovered')}
              hint={t('newRequest.peopleHint')}
              error={peopleError}
            >
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={peopleCount}
                  onChange={(e) => {
                    setPeopleCount(e.target.value);
                  }}
                  className={inputClass}
                />
              )}
            </Field>
          </div>

          <fieldset>
            <legend className="text-sm font-bold text-ink">{t('newRequest.howUrgent')}</legend>
            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {URGENCIES.map((level) => {
                const style = URGENCY_STYLE[level];
                const Icon = style.icon;
                const selected = urgency === level;
                return (
                  <label
                    key={level}
                    className={`flex min-h-[88px] cursor-pointer flex-col items-start justify-between gap-2 rounded-control border-2 p-3.5 text-sm font-bold transition duration-200 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-blue ${
                      selected
                        ? TILE_ON[level]
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:bg-frost hover:text-ink'
                    }`}
                  >
                    <input
                      type="radio"
                      name="urgency"
                      value={level}
                      checked={selected}
                      onChange={() => {
                        setUrgency(level);
                      }}
                      className="sr-only"
                    />
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>
                      {urgencyLabel(level)}
                      <span className="mt-0.5 block text-[11px] font-medium leading-snug text-ink-soft">
                        {t(`newRequest.urgencyHint.${level}`)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <Field label={t('newRequest.anythingElse')} hint={t('newRequest.noteHint')}>
            {({ id }) => (
              <textarea
                id={id}
                value={note}
                maxLength={500}
                rows={3}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
                className={inputClass}
                placeholder={t('newRequest.notePlaceholderLong')}
              />
            )}
          </Field>

          {create.isError ? <ErrorText error={create.error} /> : null}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            busy={create.isPending}
            busyLabel={t('newRequest.submitting')}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {t('newRequest.raiseRequest')}
          </Button>
        </form>

        {/* What a volunteer will see: built from the fields above, nothing else. */}
        <aside aria-labelledby="preview-title" className="space-y-3 lg:sticky lg:top-24">
          <h2
            id="preview-title"
            className="wr-eyebrow inline-flex items-center gap-1.5 text-ink-faint"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {t('newRequest.previewTitle')}
          </h2>
          <div className="relative overflow-hidden rounded-card border border-line bg-surface shadow-lift">
            <span
              aria-hidden="true"
              className={`absolute inset-y-0 left-0 w-1.5 ${RAIL[urgency]}`}
            />
            <div className="space-y-3 p-5 pl-6">
              <UrgencyChip urgency={urgency} />
              <p className="wr-display text-2xl leading-snug text-ink">
                {t('newRequest.previewNeeded', {
                  qty: Number.isNaN(qty) || qty < 1 ? '?' : qty,
                  item: catalog.name(itemId),
                })}
              </p>
              <p className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
                <Users className="h-4 w-4" aria-hidden="true" />
                {t('requests.forPeopleShort', {
                  count: Number.isNaN(people) || people < 0 ? 0 : people,
                })}
              </p>
              {note.trim() ? (
                <p className="border-l-2 border-amber pl-3 text-sm italic text-ink-soft">
                  {note.trim()}
                </p>
              ) : null}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-ink-faint">{t('newRequest.previewNote')}</p>
        </aside>
      </div>
    </div>
  );
}
