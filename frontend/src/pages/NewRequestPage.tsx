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
import { Send } from 'lucide-react';
import type { Urgency } from '../api/types.js';
import { useCreateRequest } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { URGENCY_STYLE, useUrgencyLabel } from '../components/UrgencyChip.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { useToast } from '../components/ToastProvider.jsx';

const URGENCIES: Urgency[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];

export default function NewRequestPage() {
  const { t } = useTranslation();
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
    <div className="mx-auto max-w-xl">
      <h1 className="text-xl font-bold text-navy">{t('newRequest.title')}</h1>
      <p className="mt-1 text-sm text-navy/60">{t('newRequest.lead')}</p>

      <form onSubmit={onSubmit} className="mt-6 space-y-5">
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
              {/* Both names, always: a bilingual list is useful in either language. */}
              {catalog.items.map((item) => (
                <option key={item.itemId} value={item.itemId}>
                  {item.nameEn} · {item.nameHi}
                </option>
              ))}
            </select>
          )}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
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
          <legend className="text-sm font-medium text-navy">{t('newRequest.howUrgent')}</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {URGENCIES.map((level) => {
              const style = URGENCY_STYLE[level];
              const Icon = style.icon;
              const selected = urgency === level;
              return (
                <label
                  key={level}
                  className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-sm font-semibold transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber ${
                    selected
                      ? 'border-amber bg-amber/10 text-navy'
                      : 'border-navy/20 bg-white text-navy/60'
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
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {urgencyLabel(level)}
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
          className="w-full"
          busy={create.isPending}
          busyLabel={t('newRequest.submitting')}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {t('newRequest.raiseRequest')}
        </Button>
      </form>
    </div>
  );
}
