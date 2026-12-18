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
import { Boxes, Minus, PackagePlus, Plus } from 'lucide-react';
import { useStock, useUpdateStock } from '../hooks/useApi.js';
import { Button } from '../components/Button.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorText } from '../components/ErrorText.jsx';
import { Field, inputClass } from '../components/Field.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import { Card } from '../components/ui/Card.jsx';
import { DataBlock } from '../components/ui/DataBlock.jsx';
import { IconBadge } from '../components/ui/IconBadge.jsx';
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
    <Card as="section" flush>
      <div className="flex items-start gap-3 border-b border-line bg-surface-sunk px-5 py-4">
        <IconBadge icon={PackagePlus} tone="green" size="sm" />
        <div>
          <h2 className="font-bold text-ink">Record a donation or a correction</h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            Every change writes a ledger row, so the trail is complete.
          </p>
        </div>
      </div>

      <div className="p-5">
        <div className="grid max-w-xl gap-4 sm:grid-cols-[2fr_1fr]">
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
          <Button
            variant="secondary"
            onClick={() => apply(-1)}
            disabled={!valid || update.isPending}
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
            Remove
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function CentreStockPage() {
  const catalog = useCatalogNames();
  const query = useStock();
  const stock = [...(query.data?.stock ?? [])].sort((a, b) => a.itemId.localeCompare(b.itemId));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock on hand"
        lead="Reserved units are claimed by a volunteer but still on your shelf until they collect."
      />

      <DataBlock
        state={query}
        skeleton={<SkeletonRows rows={4} label="Loading stock" />}
        isEmpty={stock.length === 0}
        empty={
          <EmptyState icon={Boxes} title="No stock recorded yet">
            Add a donation below and it becomes claimable immediately.
          </EmptyState>
        }
      >
        <Card flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm">
              <caption className="sr-only">Stock at this donation centre</caption>
              <thead className="bg-surface-sunk text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th scope="col" className="px-5 py-3.5 font-bold">
                    Item
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right font-bold">
                    Available
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right font-bold">
                    Reserved
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right font-bold">
                    On the shelf
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stock.map((row) => (
                  <tr key={row.itemId} className="transition hover:bg-app-to">
                    <th scope="row" className="px-5 py-3.5 text-left font-bold text-ink">
                      {catalog.name(row.itemId)}
                    </th>
                    <td className="px-5 py-3.5 text-right text-base font-bold tabular-nums text-accent-green">
                      {row.available}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-ink-soft">
                      {row.reserved}
                    </td>
                    <td className="px-5 py-3.5 text-right text-base font-extrabold tabular-nums text-ink">
                      {row.available + row.reserved}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </DataBlock>

      <AddStock />
    </div>
  );
}
