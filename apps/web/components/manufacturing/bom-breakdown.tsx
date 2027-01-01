'use client';

import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { Badge, Skeleton } from '@/components/ui/card';
import { Field } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { formatDecimal } from '@/lib/utils';
import { formatMoney, type BomBreakdown } from './types';

/** What each production unit has to make, and the total raw materials, for a quantity of the BOM's output. */
export function BomBreakdownPanel({ bomId }: { bomId: string }) {
  const [qty, setQty] = React.useState('1');
  const requestQty = React.useDeferredValue(qty.trim());
  const valid = /^\d{1,15}(\.\d{1,4})?$/.test(requestQty) && Number(requestQty) > 0;

  const breakdown = useQuery({
    queryKey: ['manufacturing', 'boms', 'breakdown', bomId, requestQty],
    enabled: valid,
    queryFn: async () => (await api.get<BomBreakdown>(`/manufacturing/boms/${bomId}/breakdown`, { qty: requestQty })).data,
    placeholderData: (prev) => prev,
  });
  const data = breakdown.data;
  const missing = data?.rawMaterials.filter((m) => m.missingBom) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Production Breakdown by Unit</h3>
          <p className="text-xs text-muted-foreground">Items each unit must make, in production order, if nothing is taken from stock.</p>
        </div>
        <div className="w-36">
          <Field label="Quantity to make" htmlFor="bom-breakdown-qty">
            <Input id="bom-breakdown-qty" type="number" step="any" min="0.0001" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
        </div>
      </div>

      {!valid ? (
        <p className="text-sm text-muted-foreground">Enter a quantity greater than 0 (up to 4 decimals).</p>
      ) : breakdown.isError ? (
        <ErrorState error={breakdown.error} onRetry={() => void breakdown.refetch()} />
      ) : !data ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <>
          {missing.length > 0 ? (
            <p className="rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs">
              No active BOM for {missing.map((m) => m.productName ?? m.sku).join(', ')}. Create one in its production unit to see its raw materials.
            </p>
          ) : null}
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Production Unit</th>
                  <th className="px-3 py-2 font-medium">Item &amp; Components</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-3 py-2 text-right font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.variantId} className="border-b border-border align-top last:border-0">
                    <td className="px-3 py-2">
                      {item.department ? <Badge tone="info">{item.department.name}</Badge> : <span className="text-muted-foreground">Not assigned</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-medium">{item.productName ?? item.sku}</span>
                      <span className="ml-1.5 font-mono text-xs text-muted-foreground">{item.bomCode}</span>
                      <p className="text-xs text-muted-foreground">
                        {item.components.map((c) => `${c.productName ?? c.sku} × ${formatDecimal(c.qty)} ${c.unitCode ?? ''}`.trim()).join(', ')}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {formatDecimal(item.qty)} {item.unitCode}
                    </td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(item.totalCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 className="text-sm font-semibold">Total Raw Materials</h4>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <tbody>
                {data.rawMaterials.map((m) => (
                  <tr key={m.variantId} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">
                      {m.productName ?? m.sku}
                      {m.missingBom ? (
                        <span className="ml-1.5">
                          <Badge tone="warning">No BOM</Badge>
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {formatDecimal(m.qty)} {m.unitCode}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.totalCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-right text-sm">
            Total production cost: <span className="font-semibold tabular-nums">{formatMoney(data.totalCost)}</span>{' '}
            <span className="text-muted-foreground">({formatMoney(data.unitCost)} each)</span>
          </p>
        </>
      )}
    </div>
  );
}
