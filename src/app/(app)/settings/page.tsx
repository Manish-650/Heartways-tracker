import { Card, CardBody, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { getSettings } from "@/lib/data/settings";
import { financialYear, formatInvoiceNumber } from "@/lib/finance/invoice-number";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/utils";
import { SeriesForm, SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireOwner();
  const supabase = await createClient();
  const [s, { data: series }] = await Promise.all([
    getSettings(supabase),
    supabase.from("invoice_series").select("*").order("fy", { ascending: false }).order("series"),
    // only the counters in use for the chosen numbering mode are shown below
  ]);
  const fy = financialYear(todayISO(), s.fy_start_month);
  const counters = (series ?? []).filter((r) => (s.invoice_number_reset_yearly ? r.fy !== "ALL" : r.fy === "ALL"));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" description="Company, bank and invoicing details. Only the owner can change these." />
      <SettingsForm s={s} />
      <Card className="mt-5">
        <CardHeader title="Invoice numbering" description="One running number per client series and financial year. Use this to continue from invoices made outside the app." />
        {counters.length > 0 && (
          <Table>
            <thead><tr><Th>Series</Th><Th>Financial year</Th><Th className="text-right">Last used</Th><Th>Next invoice</Th></tr></thead>
            <tbody>
              {counters.map((r) => (
                <tr key={`${r.series}-${r.fy}`}>
                  <Td>{r.series}</Td><Td>{r.fy === "ALL" ? "All years (running)" : r.fy}</Td><Td className="text-right tabular-nums">{r.last_number}</Td>
                  <Td className="font-mono text-xs">{formatInvoiceNumber(r.fy === "ALL" ? fy : r.fy, r.series, r.last_number + 1, s.invoice_number_pattern, s.invoice_seq_padding)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <CardBody><SeriesForm defaultFy={s.invoice_number_reset_yearly ? fy : "ALL"} /></CardBody>
      </Card>
    </div>
  );
}
