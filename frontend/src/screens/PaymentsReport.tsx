/*  Daily payments: every way money came in, and went back, over business
    dates - folio payments by mode, outlet takings, each online payment
    matched to its folio posting, and mobile money / transfers still
    waiting for verification. Read by kamra.reports.payments_report from
    the posted rows, so it cannot drift from the folios. Finance's daily
    close; exports to CSV for the accountant. */

import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Download, Printer } from "lucide-react"
import { call, getCurrentProperty } from "../lib/api"
import { cur, moneyLocale } from "../lib/money"
import { serverError } from "../lib/resource"
import { useT } from "../lib/i18n"
import { Badge } from "../components/ui/badge"
import { Button } from "../components/ui/button"

interface ModeRow { mode: string; count: number; received: number; refunded: number; net: number }
interface OnlineRow {
  tx_ref: string; gateway: string; folio: string | null; guest_name: string | null
  purpose: string | null; status: string; amount: number; refunded: number; posted: number
  gateway_reference: string | null; at: string; matched: boolean
}
interface Report {
  from_date: string; to_date: string; currency: string
  folio: ModeRow[]; outlet: ModeRow[]; online: OnlineRow[]; unmatched_online: number
  claims: Record<"waiting" | "approved" | "rejected", { count: number; total: number }>
  totals: { folio: number; outlet: number; net: number }
}

const money = (n: number) =>
  Number(n || 0).toLocaleString(moneyLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const iso = (d: Date) => d.toISOString().slice(0, 10)
const th = "px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500"
const td = "px-2 py-1.5"

function csv(r: Report): string {
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
  const lines = [["Section", "Mode / reference", "Count", "Received", "Refunded", "Net", "Status", "Folio", "Matched"]]
  for (const m of r.folio) lines.push(["Folio", m.mode, String(m.count), String(m.received), String(m.refunded), String(m.net), "", "", ""])
  for (const m of r.outlet) lines.push(["Outlet", m.mode, String(m.count), String(m.received), String(m.refunded), String(m.net), "", "", ""])
  for (const o of r.online)
    lines.push(["Online", `${o.gateway} ${o.tx_ref}`, "1", String(o.amount), String(o.refunded), String(o.posted), o.status, o.folio ?? "", o.matched ? "yes" : "NO"])
  return lines.map((l) => l.map(q).join(",")).join("\n")
}

function ModeTable({ title, rows, total }: { title: string; rows: ModeRow[]; total: number }) {
  const { t } = useT()
  return (
    <section>
      <h2 className="mb-1 text-sm font-semibold text-zinc-800">{t(title)}</h2>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-zinc-200">
          <th className={th}>{t("Mode")}</th><th className={th}>{t("Count")}</th>
          <th className={`${th} text-right`}>{t("Received")}</th><th className={`${th} text-right`}>{t("Refunded")}</th>
          <th className={`${th} text-right`}>{t("Net")}</th>
        </tr></thead>
        <tbody className="divide-y divide-zinc-100 tabular-nums">
          {rows.map((m) => (
            <tr key={m.mode}>
              <td className={td}>{t(m.mode)}</td><td className={td}>{m.count}</td>
              <td className={`${td} text-right`}>{money(m.received)}</td>
              <td className={`${td} text-right text-rose-600`}>{m.refunded ? `−${money(m.refunded)}` : ""}</td>
              <td className={`${td} text-right font-medium`}>{money(m.net)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td className={`${td} text-zinc-400`} colSpan={5}>{t("Nothing in this period.")}</td></tr>}
        </tbody>
        <tfoot><tr className="border-t border-zinc-300 font-semibold">
          <td className={td} colSpan={4}>{t("Total")}</td>
          <td className={`${td} text-right tabular-nums`}>{cur()}{money(total)}</td>
        </tr></tfoot>
      </table>
    </section>
  )
}

export default function PaymentsReport() {
  const { t } = useT()
  const [from, setFrom] = useState(iso(new Date()))
  const [to, setTo] = useState(iso(new Date()))
  const [r, setR] = useState<Report | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setErr(null)
    try {
      setR(await call<Report>("kamra.reports.payments_report",
        { property: getCurrentProperty(), from_date: from, to_date: to }))
    } catch (e) {
      setErr(serverError(e))
    }
  }, [from, to])
  useEffect(() => { void load() }, [load])

  const download = () => {
    if (!r) return
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv(r)], { type: "text/csv" }))
    a.download = `payments-${r.from_date}-${r.to_date}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{t("Daily payments")}</h1>
          <p className="text-sm text-zinc-500">{t("Every way money came in and went back, by business date.")}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          <label className="text-xs text-zinc-500">{t("From")}<br />
            <input type="date" className="rounded-lg border border-zinc-300 px-2 py-1 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-xs text-zinc-500">{t("To")}<br />
            <input type="date" className="rounded-lg border border-zinc-300 px-2 py-1 text-sm" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <Button variant="outline" onClick={download} disabled={!r}><Download className="mr-1 h-4 w-4" />CSV</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-1 h-4 w-4" />{t("Print")}</Button>
        </div>
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {r && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-200 p-3">
              <p className="text-xs text-zinc-500">{t("Net collected")}</p>
              <p className="text-xl font-semibold tabular-nums">{cur()}{money(r.totals.net)}</p>
            </div>
            <div className="rounded-xl border border-zinc-200 p-3">
              <p className="text-xs text-zinc-500">{t("Waiting for verification")}</p>
              <p className="text-xl font-semibold tabular-nums">{cur()}{money(r.claims.waiting.total)}</p>
              <Link to="/cashier/verify" className="text-xs text-brand-700 hover:underline">
                {t("{n} payment(s) to verify", { n: r.claims.waiting.count })}
              </Link>
            </div>
            <div className="rounded-xl border border-zinc-200 p-3">
              <p className="text-xs text-zinc-500">{t("Online payments not matched")}</p>
              <p className={"text-xl font-semibold " + (r.unmatched_online ? "text-rose-600" : "text-emerald-700")}>
                {r.unmatched_online}
              </p>
              <p className="text-xs text-zinc-500">{t("Paid at the gateway but not on a folio, or the other way round")}</p>
            </div>
          </div>
          <ModeTable title="Guest folios" rows={r.folio} total={r.totals.folio} />
          <ModeTable title="Restaurant and bar (paid at the outlet)" rows={r.outlet} total={r.totals.outlet} />
          <section>
            <h2 className="mb-1 text-sm font-semibold text-zinc-800">{t("Online payments")}</h2>
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-200">
                <th className={th}>{t("When")}</th><th className={th}>{t("Guest")}</th><th className={th}>{t("Reference")}</th>
                <th className={th}>{t("Status")}</th><th className={`${th} text-right`}>{t("Amount")}</th>
                <th className={`${th} text-right`}>{t("On folio")}</th><th className={th}>{t("Check")}</th>
              </tr></thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {r.online.map((o) => (
                  <tr key={o.tx_ref}>
                    <td className={td}>{o.at.slice(0, 16)}</td>
                    <td className={td}>{o.folio
                      ? <Link className="text-brand-700 hover:underline" to={`/billing/${o.folio}`}>{o.guest_name || o.folio}</Link>
                      : "—"}</td>
                    <td className={`${td} text-xs text-zinc-500`}>{o.gateway} {o.tx_ref}{o.gateway_reference ? ` · ${o.gateway_reference}` : ""}</td>
                    <td className={td}>{t(o.status)}</td>
                    <td className={`${td} text-right`}>{money(o.amount)}</td>
                    <td className={`${td} text-right`}>{money(o.posted)}</td>
                    <td className={td}>{o.matched ? <Badge tone="green">{t("OK")}</Badge> : <Badge tone="rose">{t("Check")}</Badge>}</td>
                  </tr>
                ))}
                {!r.online.length && <tr><td className={`${td} text-zinc-400`} colSpan={7}>{t("No online payments in this period.")}</td></tr>}
              </tbody>
            </table>
          </section>
          <p className="text-xs text-zinc-500">
            {t("Mobile money and transfers in this period: {a} approved ({ta}), {b} rejected ({tb}).", {
              a: r.claims.approved.count, ta: `${cur()}${money(r.claims.approved.total)}`,
              b: r.claims.rejected.count, tb: `${cur()}${money(r.claims.rejected.total)}`,
            })}
          </p>
        </>
      )}
    </div>
  )
}
