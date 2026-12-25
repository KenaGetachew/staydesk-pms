/*  The guest register: everyone who slept in the hotel on a night - the
    booked guest and every occupant - with nationality and ID, foreign
    nationals flagged with passport, visa and date of entry. The list the
    police and immigration may inspect (kamra.reports.guest_register).
    Prints, and exports to CSV. */

import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Download, Printer } from "lucide-react"
import { call, getCurrentProperty } from "../lib/api"
import { serverError } from "../lib/resource"
import { useT } from "../lib/i18n"
import { Badge } from "../components/ui/badge"
import { Button } from "../components/ui/button"

interface Row {
  reservation: string; room: string | null; arrival: string; departure: string
  role: "Guest" | "Occupant"; name: string; age?: number | null
  nationality: string | null; foreign: boolean | null
  id_type: string | null; id_number: string | null; phone: string | null
  visa_type?: string | null; visa_number?: string | null
  visa_expiry_date?: string | null; entry_date?: string | null
}
interface Register {
  date: string; home_nationality: string | null; rows: Row[]
  stays: number; people: number; foreign: number; missing_nationality: number
}

const th = "px-2 py-1.5 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500"
const td = "px-2 py-1.5 align-top"
const COLS: [keyof Row, string][] = [
  ["room", "Room"], ["name", "Name"], ["role", "Role"], ["nationality", "Nationality"],
  ["id_type", "ID type"], ["id_number", "ID number"], ["visa_type", "Visa type"],
  ["visa_number", "Visa number"], ["visa_expiry_date", "Visa valid until"],
  ["entry_date", "Date of entry"], ["arrival", "Arrival"], ["departure", "Departure"],
  ["phone", "Phone"], ["reservation", "Reservation"],
]

export default function GuestRegister() {
  const { t } = useT()
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [onlyForeign, setOnlyForeign] = useState(false)
  const [r, setR] = useState<Register | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setErr(null)
    try {
      setR(await call<Register>("kamra.reports.guest_register", { property: getCurrentProperty(), date }))
    } catch (e) {
      setErr(serverError(e))
    }
  }, [date])
  useEffect(() => { void load() }, [load])

  const rows = (r?.rows ?? []).filter((x) => !onlyForeign || x.foreign)
  const download = () => {
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
    const body = [COLS.map(([, l]) => l).concat("Foreign"),
      ...rows.map((x) => COLS.map(([k]) => x[k]).concat(x.foreign ? "yes" : x.foreign === false ? "no" : "unknown"))]
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([body.map((l) => l.map(q).join(",")).join("\n")], { type: "text/csv" }))
    a.download = `guest-register-${date}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{t("Guest register")}</h1>
          <p className="text-sm text-zinc-500">
            {t("Everyone in house on the night of the date, for police and immigration inspection.")}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          <label className="text-xs text-zinc-500">{t("Night of")}<br />
            <input type="date" className="rounded-lg border border-zinc-300 px-2 py-1 text-sm" value={date}
              onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="flex items-center gap-1 text-sm text-zinc-600">
            <input type="checkbox" checked={onlyForeign} onChange={(e) => setOnlyForeign(e.target.checked)} />
            {t("Foreign nationals only")}
          </label>
          <Button variant="outline" onClick={download} disabled={!r}><Download className="mr-1 h-4 w-4" />CSV</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-1 h-4 w-4" />{t("Print")}</Button>
        </div>
      </div>
      {err && <p className="text-sm text-rose-600">{err}</p>}
      {r && (
        <p className="text-sm text-zinc-600">
          {t("{p} people in {s} rooms · {f} foreign nationals", { p: r.people, s: r.stays, f: r.foreign })}
          {r.missing_nationality > 0 && (
            <span className="ml-2 text-amber-700">
              {t("{n} without a nationality - complete them on the guest profile.", { n: r.missing_nationality })}
            </span>
          )}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-zinc-200">
            {COLS.slice(0, 12).map(([k, l]) => <th key={k} className={th}>{t(l)}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((x, i) => (
              <tr key={`${x.reservation}-${i}`} className={x.foreign ? "bg-sky-50/50" : undefined}>
                <td className={td}>{x.room ?? "—"}</td>
                <td className={td}>
                  <Link className="text-brand-700 hover:underline" to={`/reservations?q=${encodeURIComponent(x.reservation)}`}>{x.name}</Link>
                  {x.age ? <span className="text-zinc-400"> · {x.age}</span> : null}
                </td>
                <td className={td}>{t(x.role)}</td>
                <td className={td}>
                  {x.nationality ?? <Badge tone="amber">{t("Missing")}</Badge>}
                  {x.foreign && <Badge tone="sky" className="ml-1">{t("Foreign")}</Badge>}
                </td>
                <td className={td}>{x.id_type}</td>
                <td className={td}>{x.id_number}</td>
                <td className={td}>{x.visa_type}</td>
                <td className={td}>{x.visa_number}</td>
                <td className={td}>{x.visa_expiry_date}</td>
                <td className={td}>{x.entry_date}</td>
                <td className={td}>{x.arrival}</td>
                <td className={td}>{x.departure}</td>
              </tr>
            ))}
            {r && !rows.length && (
              <tr><td className={`${td} text-zinc-400`} colSpan={12}>{t("Nobody in house on this night.")}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
