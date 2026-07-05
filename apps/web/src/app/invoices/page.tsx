import { redirect } from 'next/navigation';
import type { InvoiceView } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { DataTable, type Column } from '@/components/data-table';
import { Denied, LoadError, NotConfigured } from '@/components/states';

/** Cents -> a plain 2-decimal amount. No currency symbol: none is established anywhere in the system yet. */
function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

const columns: Column<InvoiceView>[] = [
  { header: 'Due', cell: (i) => new Date(i.dueDate).toLocaleDateString() },
  {
    header: 'Items',
    cell: (i) => i.lineItems.map((l) => l.description).join(', '),
  },
  { header: 'Total', cell: (i) => money(i.totalAmountCents) },
  { header: 'Paid', cell: (i) => money(i.amountPaidCents) },
  {
    header: 'Outstanding',
    cell: (i) => money(i.totalAmountCents - i.amountPaidCents),
  },
  { header: 'Status', cell: (i) => i.status.replace('_', ' ') },
];

export default async function InvoicesPage() {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'invoice.read')) {
    return (
      <AppShell me={ctx.me} title="My Invoices">
        <Denied message="You do not have access to invoices." />
      </AppShell>
    );
  }

  const res = await apiGet<InvoiceView[]>('/billing/invoices/me', ctx.token);
  return (
    <AppShell me={ctx.me} title="My Invoices">
      {!res.ok || !res.data ? (
        <LoadError error={res.error} />
      ) : (
        <DataTable columns={columns} rows={res.data} empty="No invoices yet." />
      )}
    </AppShell>
  );
}
