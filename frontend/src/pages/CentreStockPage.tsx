/**
 * The centre's stock table. Desktop-first.
 *
 * available + reserved is what the centre physically holds (AGENTS.md rule 7):
 * reserved units are spoken for by a volunteer but still on the shelf, so both
 * columns are shown rather than one misleading total.
 *
 * Adjustments go through POST /centre/stock, which writes a ledger row in the
 * same transaction. Nothing here reads a balance and writes it back.
 */

import { useState } from 'react';
import { Boxes, Minus, Plus } from 'lucide-react';
import { useStock, useUpdateStock } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { useCatalogNames } from '../hooks/useCatalogNames.js';
import { countOf } from '../lib/text.js';
import { useToast } from '../components/ToastProvider.jsx';

function AddStock() {
  const catalog = useCatalogNames();
  const update = useUpdateStock();
  const { push } = useToast();
  const [itemId, setItemId] = useState('BLANKET');
  const [amount, setAmount] = useState('10');

  const parsed = Number.parseInt(amount, 10);
  const valid = !Number.isNaN(parsed) && parsed !== 0;

  const apply = (sign: 1 | -1) => {
    if (!valid) return;
    update.mutate(
      { itemId, delta: sign * Math.abs(parsed) },
      {
        onSuccess: () => {
          push(
            sign === 1
              ? `${countOf(Math.abs(parsed), catalog.lower(itemId))} added to stock.`
              : `${countOf(Math.abs(parsed), catalog.lower(itemId))} removed from stock.`,
            'success',
          );
        },
      },
    );
  };

  return (
    <div className="rounded-xl border border-navy/10 bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-navy">Record a donation or a correction</h2>
      <p className="mt-1 text-sm text-navy/60">
        Every change writes a ledger row, so the trail is complete.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="Item">
          {({ id }) => (
            <select
              id={id}
              value={itemId}
              onChange={(e) => {
                setItemId(e.target.value);
              }}
              className={inputClass}
            >
              {catalog.items.map((item) => (
                <option key={item.itemId} value={item.itemId}>
                  {catalog.name(item.itemId)}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="How many">
          {({ id }) => (
            <input
              id={id}
              type="number"
              inputMode="numeric"
              min={1}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
              }}
              className={inputClass}
            />
          )}
        </Field>
      </div>

      {update.isError ? <ErrorText className="mt-4" error={update.error} /> : null}

      <div className="mt-4 flex gap-3">
        <Button
          onClick={() => apply(1)}
          busy={update.isPending}
          busyLabel="Saving…"
          disabled={!valid}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add to stock
        </Button>
        <Button variant="secondary" onClick={() => apply(-1)} disabled={!valid || update.isPending}>
          <Minus className="h-4 w-4" aria-hidden="true" />
          Remove
        </Button>
      </div>
    </div>
  );
}

export default function CentreStockPage() {
  const catalog = useCatalogNames();
  const { data, isPending, isError, error, refetch } = useStock();
  const stock = [...(data?.stock ?? [])].sort((a, b) => a.itemId.localeCompare(b.itemId));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy">Stock on hand</h1>
        <p className="mt-1 text-sm text-navy/60">
          Reserved units are claimed by a volunteer but still on your shelf until they collect.
        </p>
      </div>

      {isPending ? (
        <SkeletonRows rows={4} label="Loading stock" />
      ) : isError ? (
        <ErrorText error={error} onRetry={() => void refetch()} />
      ) : stock.length === 0 ? (
        <EmptyState icon={Boxes} title="No stock recorded yet">
          Add a donation below and it becomes claimable immediately.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border border-navy/10 bg-white shadow-sm">
          <table className="w-full text-sm">
            <caption className="sr-only">Stock at this donation centre</caption>
            <thead className="bg-ice text-left text-xs uppercase tracking-wide text-navy/60">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Item
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  Available
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  Reserved
                </th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  On the shelf
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy/5">
              {stock.map((row) => (
                <tr key={row.itemId}>
                  <th scope="row" className="px-4 py-3 text-left font-medium text-navy">
                    {catalog.name(row.itemId)}
                  </th>
                  <td className="px-4 py-3 text-right tabular-nums text-navy">{row.available}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-navy/60">{row.reserved}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy">
                    {row.available + row.reserved}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AddStock />
    </div>
  );
}
